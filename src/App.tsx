import React, { useState, useEffect, useRef } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  Droplets,
  Utensils,
  Dumbbell,
  TrendingUp,
  Settings,
  Trash2,
  BookmarkPlus,
  Edit3,
  Check,
  ArrowRightLeft,
  Calendar as CalendarIcon,
  RotateCcw
} from 'lucide-react';
import { UserProfile, FoodLogEntry, LiquidLogEntry, WorkoutEntry, MealType } from './types';
import { dbService, DEFAULT_PROFILE } from './services/db';
import { calculateTdeeStats } from './services/apiClient';
import { FoodLogger, BasketItem, buildBasketItemFromRaw, computeBasketItem } from './components/FoodLogger';
import { WorkoutLogger } from './components/WorkoutLogger';
import { ProgressView } from './components/ProgressView';
import { SettingsView } from './components/SettingsView';

function formatDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function addDays(dateStr: string, delta: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + delta);
  return formatDate(dt);
}

function addMonths(dateStr: string, delta: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1 + delta, d);
  return formatDate(dt);
}

function calculateBaseTdee(p: UserProfile): number {
  const w = p.weightKg || 0;
  const h = p.heightCm || 0;
  const a = p.age || 0;
  if (!w || !h || !a) return 0;
  const bmr = p.gender === 'male' ? 10 * w + 6.25 * h - 5 * a + 5 : 10 * w + 6.25 * h - 5 * a - 161;
  const mult: Record<UserProfile['activityLevel'], number> = { sedentary: 1.2, light: 1.375, moderate: 1.55, active: 1.725, very_active: 1.9 };
  return Math.round(bmr * (mult[p.activityLevel] || 1.55));
}

function getMealEmoji(mealName: string): string {
  const m = mealName.toLowerCase();
  if (m.includes('kahvalt')) return '🍳';
  if (m.includes('öğle') || m.includes('ogle')) return '🥗';
  if (m.includes('akşam') || m.includes('aksam')) return '🍽️';
  if (m.includes('ara')) return '🍎';
  return '🥣';
}

function mealKeyFromName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, '_');
}

const CalorieHeroRing: React.FC<{
  consumedKcal: number;
  burnedKcal: number;
  remainingKcal: number;
  targetKcal: number;
  proteinG: number;
  proteinTargetG: number;
  carbsG: number;
  carbsTargetG: number;
  fatG: number;
  fatTargetG: number;
  waterPct: number;
  reduceMotion: boolean;
}> = ({ consumedKcal, burnedKcal, remainingKcal, targetKcal, proteinG, proteinTargetG, carbsG, carbsTargetG, fatG, fatTargetG, waterPct, reduceMotion }) => {
  const r = 56;
  const c = 2 * Math.PI * r;
  const pct = Math.min(1, Math.max(0, consumedKcal / Math.max(1, targetKcal)));
  const over = consumedKcal > targetKcal;
  const tr = reduceMotion ? '' : 'transition-all duration-700 ease-out';

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="text-center min-w-[68px]">
          <div className="text-base font-extrabold text-emerald-400">{consumedKcal}</div>
          <div className="text-[10px] text-zinc-400">Alınan</div>
        </div>
        <div className="relative w-36 h-36 flex items-center justify-center shrink-0">
          <svg width="144" height="144" viewBox="0 0 144 144" className="-rotate-90">
            <circle cx="72" cy="72" r={r} fill="none" stroke="#18181b" strokeWidth="11" />
            <circle cx="72" cy="72" r={r} fill="none" stroke={over ? '#f43f5e' : '#34d399'} strokeWidth="11" strokeDasharray={c} strokeDashoffset={c * (1 - pct)} strokeLinecap="round" className={tr} />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-2">
            <div className={`text-2xl font-black ${remainingKcal >= 0 ? 'text-white' : 'text-rose-400'}`}>{remainingKcal}</div>
            <div className="text-[10px] text-zinc-400">Kalan {over ? '• Aşıldı' : ''}</div>
            <div className="text-[10px] text-sky-400 font-semibold mt-0.5">Su %{waterPct}</div>
          </div>
        </div>
        <div className="text-center min-w-[68px]">
          <div className="text-base font-extrabold text-amber-400">{burnedKcal}</div>
          <div className="text-[10px] text-zinc-400">Yakılan</div>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 text-[11px]">
        <div className="bg-zinc-950/80 border border-zinc-800 rounded-2xl p-2 text-center">
          <div className="text-blue-400 font-bold">Protein</div>
          <div className="text-white font-semibold">{proteinG} / {proteinTargetG}g</div>
        </div>
        <div className="bg-zinc-950/80 border border-zinc-800 rounded-2xl p-2 text-center">
          <div className="text-amber-400 font-bold">Karb</div>
          <div className="text-white font-semibold">{carbsG} / {carbsTargetG}g</div>
        </div>
        <div className="bg-zinc-950/80 border border-zinc-800 rounded-2xl p-2 text-center">
          <div className="text-rose-400 font-bold">Yağ</div>
          <div className="text-white font-semibold">{fatG} / {fatTargetG}g</div>
        </div>
      </div>
    </div>
  );
};

export default function App() {
  const todayStr = formatDate(new Date());
  const [selectedDate, setSelectedDate] = useState<string>(todayStr);
  const [tab, setTab] = useState<'diary' | 'workout' | 'progress' | 'settings'>('diary');

  const [profile, setProfile] = useState<UserProfile>(DEFAULT_PROFILE);
  const [foodLogs, setFoodLogs] = useState<FoodLogEntry[]>([]);
  const [liquidLogs, setLiquidLogs] = useState<LiquidLogEntry[]>([]);
  const [workouts, setWorkouts] = useState<WorkoutEntry[]>([]);
  const [monthFoodDays, setMonthFoodDays] = useState<Set<string>>(new Set());
  const [monthWorkoutDays, setMonthWorkoutDays] = useState<Set<string>>(new Set());
  const [calendarOpen, setCalendarOpen] = useState(false);

  const [mealAliases, setMealAliases] = useState<Record<string, MealType>>({});
  const [openMealId, setOpenMealId] = useState<string | null>(null);

  const [loggerTarget, setLoggerTarget] = useState<{ mealId: string; mealName: MealType } | null>(null);
  const [editingEntry, setEditingEntry] = useState<{ entry: FoodLogEntry; draft: BasketItem; manual: boolean } | null>(null);
  const [deletedUndo, setDeletedUndo] = useState<FoodLogEntry | null>(null);
  const [movingEntry, setMovingEntry] = useState<FoodLogEntry | null>(null);
  const [targetMealId, setTargetMealId] = useState('');
  const [targetMealName, setTargetMealName] = useState<MealType>('Öğün 1');

  const [customWaterOpen, setCustomWaterOpen] = useState(false);
  const [customWaterMl, setCustomWaterMl] = useState('300');
  const [waterWave, setWaterWave] = useState(false);
  const [celebrationMsg, setCelebrationMsg] = useState('');
  const [reduceMotion, setReduceMotion] = useState<boolean>(() => localStorage.getItem('makrotakip_reduce_motion') === '1');

  const prevGoalsRef = useRef({ water: false, protein: false });

  useEffect(() => { localStorage.setItem('makrotakip_reduce_motion', reduceMotion ? '1' : '0'); }, [reduceMotion]);
  useEffect(() => { void refreshAll(); }, [selectedDate]);

  async function refreshAll() {
    const [prof, foods, liquids, wouts, allFoods] = await Promise.all([
      dbService.getProfile(),
      dbService.getFoodLogsByDate(selectedDate),
      dbService.getLiquidLogsByDate(selectedDate),
      dbService.getWorkoutsByDate(selectedDate),
      dbService.getAllFoodLogs()
    ]);
    setProfile(prof);
    setFoodLogs(foods || []);
    setLiquidLogs(liquids || []);
    setWorkouts(wouts || []);

    const prefix = selectedDate.slice(0, 7);
    setMonthFoodDays(new Set((allFoods || []).filter((x: any) => String(x.date || '').startsWith(prefix)).map((x: any) => x.date)));
    const wDays = new Set<string>();
    if ((wouts || []).length > 0) wDays.add(selectedDate);
    setMonthWorkoutDays(wDays);
  }

  const consumedKcal = Math.round(foodLogs.reduce((s, x) => s + x.kcal, 0));
  const consumedProtein = Math.round(foodLogs.reduce((s, x) => s + x.protein, 0) * 10) / 10;
  const consumedCarbs = Math.round(foodLogs.reduce((s, x) => s + x.carbs, 0) * 10) / 10;
  const consumedFat = Math.round(foodLogs.reduce((s, x) => s + x.fat, 0) * 10) / 10;

  const baseTdee = calculateBaseTdee(profile);
  const workoutKcal = Math.round(workouts.reduce((s, w) => s + w.estimatedCalories, 0));
  const totalBurnedKcal = baseTdee + workoutKcal;
  const stats = calculateTdeeStats(profile);
  const targetKcal = profile.customCalorieTarget || totalBurnedKcal;
  const remainingKcal = targetKcal - consumedKcal;

  const waterMl = liquidLogs.filter((l) => l.type === 'water').reduce((s, x) => s + x.volumeMl, 0);
  const panelOtherMl = liquidLogs.filter((l) => l.type === 'other').reduce((s, x) => s + x.volumeMl, 0);
  const mealLiquidMl = foodLogs.filter((f) => f.isLiquid).reduce((s, x) => s + (x.volumeMl || x.grams || 0), 0);
  const otherLiquidMl = panelOtherMl + mealLiquidMl;
  const totalLiquidMl = waterMl + otherLiquidMl;

  const waterGoalMl = Math.max(500, (profile.waterGoalLiters || 3) * 1000);
  const bucketFillPct = Math.min(100, Math.round((waterMl / waterGoalMl) * 100));
  const isOverflowing = waterMl > waterGoalMl;

  useEffect(() => {
    if (selectedDate !== todayStr) return;
    const celebKey = `makrotakip_celeb_${todayStr}`;
    let seen: { water?: boolean; protein?: boolean } = {};
    try { seen = JSON.parse(localStorage.getItem(celebKey) || '{}'); } catch {}
    const waterHit = waterMl >= waterGoalMl && waterGoalMl > 0;
    const proteinHit = consumedProtein >= (stats.proteinGrams || 0) && (stats.proteinGrams || 0) > 0;
    if (waterHit && !prevGoalsRef.current.water && !seen.water) {
      seen.water = true;
      localStorage.setItem(celebKey, JSON.stringify(seen));
      setCelebrationMsg('Günlük su hedefin tamamlandı.');
      window.setTimeout(() => setCelebrationMsg(''), 2800);
    } else if (proteinHit && !prevGoalsRef.current.protein && !seen.protein) {
      seen.protein = true;
      localStorage.setItem(celebKey, JSON.stringify(seen));
      setCelebrationMsg('Günlük protein hedefin tamamlandı.');
      window.setTimeout(() => setCelebrationMsg(''), 2800);
    }
    prevGoalsRef.current = { water: waterHit, protein: proteinHit };
  }, [waterMl, waterGoalMl, consumedProtein, stats.proteinGrams, selectedDate, todayStr]);

  const mealGroups = Array.from(
    foodLogs.reduce((map, item) => {
      const id = `meal_${mealKeyFromName(item.meal)}`;
      const displayName = mealAliases[id] || item.meal;
      const cur = map.get(id);
      if (cur) cur.items.push(item);
      else map.set(id, { mealId: id, mealName: displayName, rawMeal: item.meal, items: [item] });
      return map;
    }, new Map<string, { mealId: string; mealName: MealType; rawMeal: MealType; items: FoodLogEntry[] }>()).values()
  );

  function openNextMealLogger() {
    const existingIds = new Set(mealGroups.map((g) => g.mealId));
    const idx = ['Öğün 1', 'Öğün 2', 'Öğün 3', 'Öğün 4', 'Öğün 5'].findIndex((m) => !existingIds.has(`meal_${mealKeyFromName(m)}`));
    const name: MealType = idx >= 0 ? `Öğün ${idx + 1}` : `Öğün ${existingIds.size + 1}`;
    setLoggerTarget({ mealId: `meal_${mealKeyFromName(name)}`, mealName: name });
  }

  async function addWater(ml: number) {
    if (!ml) return;
    await dbService.addLiquidLog({ id: crypto.randomUUID(), date: selectedDate, type: 'water', name: 'Su', volumeMl: ml, kcal: 0, protein: 0, carbs: 0, fat: 0, timestamp: Date.now() });
    if (!reduceMotion) { setWaterWave(true); window.setTimeout(() => setWaterWave(false), 900); }
    await refreshAll();
  }

  async function undoLastWater() {
    const latest = liquidLogs.filter((l) => l.type === 'water' && l.volumeMl > 0).sort((a, b) => b.timestamp - a.timestamp)[0];
    if (!latest) return;
    if (dbService.deleteLiquidLog) {
      await dbService.deleteLiquidLog(latest.id);
    } else {
      await dbService.adjustLiquidVolume(latest.id, -latest.volumeMl);
    }
    await refreshAll();
  }

  async function deleteFoodWithUndo(id: string) {
    const target = foodLogs.find((f) => f.id === id) || null;
    await dbService.deleteFoodLog(id);
    setDeletedUndo(target);
    await refreshAll();
  }

  function openEditorForLog(entry: FoodLogEntry) {
    const draft = buildBasketItemFromRaw({
      name: entry.name,
      brand: entry.brand,
      grams: entry.grams,
      kcal: entry.kcal,
      protein: entry.protein,
      carbs: entry.carbs,
      fat: entry.fat,
      source: entry.source,
      isLiquid: entry.isLiquid
    });
    setEditingEntry({ entry, draft, manual: false });
  }

  const [selYear, selMonth, selDay] = selectedDate.split('-');
  const daysInSelectedMonth = new Date(Number(selYear), Number(selMonth), 0).getDate();
  const firstWeekday = (new Date(Number(selYear), Number(selMonth) - 1, 1).getDay() + 6) % 7;

  return (
    <div className="min-h-screen bg-bg text-zinc-100 flex flex-col max-w-md mx-auto overflow-x-hidden">
      <header className="pt-safe px-4 pb-3 bg-card border-b border-border sticky top-0 z-20 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <button type="button" onClick={() => setSelectedDate(addDays(selectedDate, -1))} className="p-2 bg-zinc-900 rounded-xl text-zinc-300"><ChevronLeft className="w-5 h-5" /></button>
          <button type="button" onClick={() => setCalendarOpen((o) => !o)} className="px-3 py-1.5 bg-zinc-900 border border-zinc-700 rounded-xl text-xs font-bold text-white flex items-center gap-1.5">
            <CalendarIcon className="w-4 h-4 text-accent" /> {selDay}.{selMonth}.{selYear}
          </button>
          <button type="button" onClick={() => setSelectedDate(addDays(selectedDate, 1))} className="p-2 bg-zinc-900 rounded-xl text-zinc-300"><ChevronRight className="w-5 h-5" /></button>
        </div>

        <div className="flex items-center justify-between gap-1 text-[11px]">
          {[
            ['Bugün', todayStr],
            ['-1 gün', addDays(todayStr, -1)],
            ['-7 gün', addDays(todayStr, -7)],
            ['-1 ay', addMonths(todayStr, -1)]
          ].map(([lbl, d]) => (
            <button key={lbl} type="button" onClick={() => setSelectedDate(d)} className={`px-2 py-1 rounded-lg border ${selectedDate === d ? 'bg-accent text-black border-accent font-bold' : 'bg-zinc-900 text-zinc-300 border-zinc-800'}`}>{lbl}</button>
          ))}
          <button type="button" onClick={() => setSelectedDate(addDays(selectedDate, 1))} className="px-1.5 py-1 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-300">+1g</button>
          <button type="button" onClick={() => setSelectedDate(addMonths(selectedDate, 1))} className="px-1.5 py-1 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-300">+1a</button>
        </div>

        {calendarOpen && (
          <div className="bg-zinc-950 border border-zinc-800 rounded-2xl p-3 space-y-2">
            <div className="grid grid-cols-7 text-center text-[10px] text-zinc-500">
              {['Pt', 'Sa', 'Ça', 'Pe', 'Cu', 'Ct', 'Pa'].map((d) => <span key={d}>{d}</span>)}
            </div>
            <div className="grid grid-cols-7 gap-1 text-center text-xs">
              {Array.from({ length: firstWeekday }).map((_, i) => <span key={`e_${i}`} />)}
              {Array.from({ length: daysInSelectedMonth }, (_, i) => {
                const dStr = `${selYear}-${selMonth}-${String(i + 1).padStart(2, '0')}`;
                const hasFood = monthFoodDays.has(dStr);
                const hasWorkout = monthWorkoutDays.has(dStr);
                const active = dStr === selectedDate;
                return (
                  <button key={dStr} type="button" onClick={() => { setSelectedDate(dStr); setCalendarOpen(false); }} className={`py-1.5 rounded-xl flex flex-col items-center ${active ? 'bg-accent text-black font-bold' : 'bg-zinc-900 text-zinc-200'}`}>
                    <span>{i + 1}</span>
                    <span className="flex gap-0.5 h-1.5 items-center">
                      {hasFood && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />}
                      {hasWorkout && <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </header>

      {celebrationMsg && (
        <div className="fixed top-20 inset-x-0 z-40 flex justify-center pointer-events-none px-4">
          <div className="bg-emerald-950/95 border border-emerald-400 text-emerald-200 px-4 py-2 rounded-2xl text-xs font-bold shadow-lg">{celebrationMsg}</div>
        </div>
      )}

      {deletedUndo && (
        <div className="fixed bottom-24 inset-x-4 max-w-md mx-auto z-40 bg-zinc-900 border border-zinc-700 rounded-2xl px-4 py-2.5 flex items-center justify-between text-xs">
          <span className="text-zinc-200 truncate">&quot;{deletedUndo.name}&quot; silindi.</span>
          <button type="button" onClick={async () => { await dbService.addFoodLog(deletedUndo); setDeletedUndo(null); await refreshAll(); }} className="text-accent font-bold flex items-center gap-1 shrink-0 ml-2"><RotateCcw className="w-3.5 h-3.5" /> Geri al</button>
        </div>
      )}

      <main className="flex-1 p-4 pb-28 space-y-4 min-w-0">
        {tab === 'diary' && (
          <>
            <section className="bg-gradient-to-br from-card to-zinc-900 border border-border rounded-3xl p-4 shadow-lg">
              <CalorieHeroRing
                consumedKcal={consumedKcal}
                burnedKcal={totalBurnedKcal}
                remainingKcal={remainingKcal}
                targetKcal={targetKcal}
                proteinG={consumedProtein}
                proteinTargetG={stats.proteinGrams}
                carbsG={consumedCarbs}
                carbsTargetG={stats.carbsGrams}
                fatG={consumedFat}
                fatTargetG={stats.fatGrams}
                waterPct={bucketFillPct}
                reduceMotion={reduceMotion}
              />
            </section>

            <section className="bg-card border border-border rounded-3xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="relative w-12 h-14 shrink-0">
                  <div className="w-full h-full rounded-b-xl border-2 border-sky-400/70 bg-zinc-950 overflow-hidden relative flex items-end">
                    <div className={`w-full ${reduceMotion ? '' : 'transition-all duration-700'} ${isOverflowing ? 'bg-cyan-400/85' : 'bg-sky-500/75'} ${waterWave ? 'animate-pulse' : ''}`} style={{ height: `${bucketFillPct}%` }} />
                  </div>
                </div>
                <div className="flex-1 min-w-0 text-xs space-y-0.5">
                  <div className="flex items-center gap-1.5 font-bold text-white"><Droplets className="w-4 h-4 text-sky-400 shrink-0" /> Su: {(waterMl / 1000).toFixed(2)} / {profile.waterGoalLiters} L</div>
                  <div className="text-zinc-400">Diğer sıvılar: {(otherLiquidMl / 1000).toFixed(2)} L • Toplam: {(totalLiquidMl / 1000).toFixed(2)} L</div>
                </div>
              </div>
              <div className="grid grid-cols-4 gap-1.5 text-xs">
                <button type="button" onClick={() => void addWater(200)} className="py-2 bg-sky-500/20 border border-sky-500/60 text-sky-300 rounded-xl font-bold">Bardak 200 ml</button>
                <button type="button" onClick={() => void addWater(500)} className="py-2 bg-sky-500/20 border border-sky-500/60 text-sky-300 rounded-xl font-bold">Şişe 500 ml</button>
                <button type="button" onClick={() => setCustomWaterOpen((o) => !o)} className="py-2 bg-zinc-900 border border-zinc-700 text-zinc-200 rounded-xl font-bold">Özel</button>
                <button type="button" onClick={() => void undoLastWater()} className="py-2 bg-zinc-900 border border-zinc-700 text-amber-300 rounded-xl font-bold">Geri al</button>
              </div>
              {customWaterOpen && (
                <div className="flex gap-2">
                  <input type="number" value={customWaterMl} onChange={(e) => setCustomWaterMl(e.target.value)} className="flex-1 bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-xs text-white" placeholder="ml" />
                  <button type="button" onClick={() => { void addWater(Math.max(1, Number(customWaterMl) || 100)); setCustomWaterOpen(false); }} className="px-4 py-2 bg-sky-400 text-black font-bold rounded-xl text-xs">Ekle</button>
                </div>
              )}
            </section>

            {mealGroups.map((grp) => {
              const mealKcal = Math.round(grp.items.reduce((s, x) => s + x.kcal, 0));
              const summaryNames = grp.items.map((x) => x.name.split(' — ')[0]).join(', ');
              const isOpen = openMealId === grp.mealId;
              return (
                <section key={grp.mealId} className="bg-card border border-border rounded-2xl overflow-hidden">
                  <div className="px-3.5 py-3 flex items-center justify-between gap-2">
                    <button type="button" onClick={() => setOpenMealId(isOpen ? null : grp.mealId)} className="flex-1 min-w-0 flex items-center gap-2.5 text-left">
                      <span className="text-xl shrink-0">{getMealEmoji(grp.mealName)}</span>
                      <div className="min-w-0">
                        <div className="font-bold text-sm text-white truncate">{grp.mealName} • <span className="text-emerald-400">{mealKcal} kcal</span></div>
                        <div className="text-[11px] text-zinc-400 line-clamp-2">{summaryNames}</div>
                      </div>
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      <button type="button" onClick={() => { const next = prompt('Öğün adını değiştir:', grp.mealName)?.trim(); if (next && next !== grp.mealName) setMealAliases((p) => ({ ...p, [grp.mealId]: next })); }} className="p-2 bg-zinc-900 text-zinc-300 rounded-xl"><Edit3 className="w-3.5 h-3.5" /></button>
                      <button type="button" onClick={async () => { const title = prompt('Şablon adı:', grp.mealName); if (!title) return; await dbService.saveMealTemplate({ id: crypto.randomUUID(), name: title, items: grp.items.map(({ id, date, meal, timestamp, ...rest }) => rest) }); }} className="p-2 bg-zinc-900 text-zinc-300 rounded-xl"><BookmarkPlus className="w-3.5 h-3.5" /></button>
                      <button type="button" onClick={() => setLoggerTarget({ mealId: grp.mealId, mealName: grp.mealName })} className="p-2 bg-accent text-black font-bold rounded-xl"><Plus className="w-4 h-4" /></button>
                    </div>
                  </div>
                  {isOpen && (
                    <div className="divide-y divide-zinc-800/70 border-t border-zinc-800 bg-zinc-950/40">
                      {grp.items.map((item) => (
                        <div key={item.id} className="p-3 flex justify-between items-center gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="font-medium text-xs text-white truncate">{item.name}</div>
                            <div className="text-[11px] text-zinc-400">{item.grams}{item.isLiquid ? 'ml' : 'g'} • <strong className="text-emerald-400">{item.kcal} kcal</strong></div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0 text-[11px]">
                            <button type="button" onClick={() => openEditorForLog(item)} className="px-2 py-1 bg-zinc-900 text-zinc-200 rounded-lg">Değiştir</button>
                            <button type="button" onClick={() => { setMovingEntry(item); setTargetMealId(grp.mealId); setTargetMealName(grp.rawMeal); }} className="px-2 py-1 bg-zinc-900 text-sky-300 rounded-lg flex items-center gap-0.5"><ArrowRightLeft className="w-3 h-3" /> Taşı</button>
                            <button type="button" onClick={() => void deleteFoodWithUndo(item.id)} className="px-2 py-1 bg-rose-950/60 text-rose-300 rounded-lg flex items-center gap-0.5"><Trash2 className="w-3 h-3" /> Sil</button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              );
            })}
          </>
        )}

        {tab === 'workout' && <WorkoutLogger date={selectedDate} userWeightKg={profile.weightKg} workouts={workouts} onChanged={() => void refreshAll()} />}
        {tab === 'progress' && <ProgressView date={selectedDate} onProfileWeightUpdated={() => void refreshAll()} />}
        {tab === 'settings' && (
          <div className="space-y-3">
            <label className="flex items-center justify-between bg-card border border-border rounded-2xl p-4 text-sm">
              <span>Hareketi azalt (animasyonları kapat)</span>
              <input type="checkbox" checked={reduceMotion} onChange={(e) => setReduceMotion(e.target.checked)} className="accent-emerald-400 w-4 h-4" />
            </label>
            <SettingsView profile={profile} tdee={baseTdee} onUpdated={() => void refreshAll()} />
          </div>
        )}
      </main>

      {editingEntry && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-3xl p-4 w-full max-w-sm space-y-3 text-xs">
            <h3 className="font-bold text-sm text-white truncate">{editingEntry.entry.name}</h3>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-zinc-400 block mb-1">Miktar</label>
                <input type="number" step="0.5" value={editingEntry.draft.quantity} onChange={(e) => setEditingEntry({ ...editingEntry, draft: computeBasketItem({ ...editingEntry.draft, quantity: Math.max(0, Number(e.target.value) || 0) }) })} className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-2.5 py-2 text-white font-bold" />
                <div className="flex gap-1.5 mt-1.5">
                  <button type="button" onClick={() => setEditingEntry({ ...editingEntry, draft: computeBasketItem({ ...editingEntry.draft, quantity: Number((editingEntry.draft.quantity * 0.5).toFixed(2)) }) })} className="flex-1 py-1.5 rounded-xl bg-zinc-950 border border-zinc-700 font-bold">½ katı</button>
                  <button type="button" onClick={() => setEditingEntry({ ...editingEntry, draft: computeBasketItem({ ...editingEntry.draft, quantity: Number((editingEntry.draft.quantity * 2).toFixed(2)) }) })} className="flex-1 py-1.5 rounded-xl bg-zinc-950 border border-zinc-700 font-bold">2 katı</button>
                </div>
              </div>
              <div>
                <label className="text-zinc-400 block mb-1">Ölçü</label>
                <select value={editingEntry.draft.unitName} onChange={(e) => setEditingEntry({ ...editingEntry, draft: computeBasketItem({ ...editingEntry.draft, unitName: e.target.value }) })} className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-2.5 py-2 text-white font-bold">
                  {editingEntry.draft.units.map((u) => <option key={u.name} value={u.name}>{u.name} ({u.gramsOrMl}{editingEntry.draft.isLiquid ? 'ml' : 'g'})</option>)}
                </select>
              </div>
            </div>
            <div className="bg-zinc-950 rounded-xl p-2.5 flex justify-between text-emerald-400 font-bold">
              <span>{editingEntry.draft.kcal} kcal</span>
              <span>P:{editingEntry.draft.protein}g K:{editingEntry.draft.carbs}g Y:{editingEntry.draft.fat}g</span>
            </div>
            <button type="button" onClick={() => setEditingEntry({ ...editingEntry, manual: !editingEntry.manual })} className="w-full py-2 rounded-xl bg-zinc-900 border border-zinc-700 text-zinc-200 font-semibold">Değerleri elle düzelt</button>
            {editingEntry.manual && (
              <div className="grid grid-cols-4 gap-1.5">
                {(['kcal', 'protein', 'carbs', 'fat'] as const).map((k) => (
                  <input key={k} type="number" value={editingEntry.draft[k]} onChange={(e) => setEditingEntry({ ...editingEntry, draft: { ...editingEntry.draft, [k]: Number(e.target.value) || 0 } })} className="bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1.5 text-white text-center" />
                ))}
              </div>
            )}
            <div className="flex gap-2">
              <button type="button" onClick={() => setEditingEntry(null)} className="flex-1 py-2.5 bg-zinc-800 rounded-xl">Vazgeç</button>
              <button type="button" onClick={async () => { const d = editingEntry.draft; await dbService.addFoodLog({ ...editingEntry.entry, grams: d.grams, volumeMl: d.isLiquid ? d.grams : editingEntry.entry.volumeMl, kcal: d.kcal, protein: d.protein, carbs: d.carbs, fat: d.fat }); setEditingEntry(null); await refreshAll(); }} className="flex-1 py-2.5 bg-accent text-black font-bold rounded-xl flex items-center justify-center gap-1"><Check className="w-4 h-4" /> Kaydet</button>
            </div>
          </div>
        </div>
      )}

      {movingEntry && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-3xl p-4 w-full max-w-sm space-y-3 text-xs">
            <h3 className="font-bold text-sm text-white">Ürünü Başka Öğüne Taşı</h3>
            <select value={targetMealId} onChange={(e) => { const g = mealGroups.find((x) => x.mealId === e.target.value); setTargetMealId(e.target.value); if (g) setTargetMealName(g.rawMeal); }} className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-3 py-2 text-white">
              {mealGroups.map((g) => <option key={g.mealId} value={g.mealId}>{g.mealName}</option>)}
            </select>
            <div className="flex gap-2">
              <button type="button" onClick={() => setMovingEntry(null)} className="flex-1 py-2.5 bg-zinc-800 rounded-xl">Vazgeç</button>
              <button type="button" onClick={async () => { await dbService.addFoodLog({ ...movingEntry, meal: targetMealName }); setMovingEntry(null); await refreshAll(); }} className="flex-1 py-2.5 bg-accent text-black font-bold rounded-xl">Taşı</button>
            </div>
          </div>
        </div>
      )}

      <nav className="fixed bottom-0 inset-x-0 max-w-md mx-auto bg-card/95 backdrop-blur border-t border-border pb-safe pt-2 px-3 z-30">
        <div className="grid grid-cols-5 items-center gap-1">
          <button type="button" onClick={() => setTab('diary')} className={`flex flex-col items-center py-1 rounded-xl ${tab === 'diary' ? 'text-accent' : 'text-zinc-500'}`}><Utensils className="w-5 h-5" /><span className="text-[11px] font-semibold mt-1">Bugün</span></button>
          <button type="button" onClick={() => setTab('workout')} className={`flex flex-col items-center py-1 rounded-xl ${tab === 'workout' ? 'text-accent' : 'text-zinc-500'}`}><Dumbbell className="w-5 h-5" /><span className="text-[11px] font-semibold mt-1">Antrenman</span></button>
          <div className="flex justify-center"><button type="button" onClick={openNextMealLogger} aria-label="Öğün Ekle" className="-mt-6 w-14 h-14 rounded-full bg-gradient-to-r from-emerald-400 to-teal-300 text-black flex items-center justify-center shadow-lg"><Plus className="w-7 h-7 stroke-[2.6]" /></button></div>
          <button type="button" onClick={() => setTab('progress')} className={`flex flex-col items-center py-1 rounded-xl ${tab === 'progress' ? 'text-accent' : 'text-zinc-500'}`}><TrendingUp className="w-5 h-5" /><span className="text-[11px] font-semibold mt-1">İlerleme</span></button>
          <button type="button" onClick={() => setTab('settings')} className={`flex flex-col items-center py-1 rounded-xl ${tab === 'settings' ? 'text-accent' : 'text-zinc-500'}`}><Settings className="w-5 h-5" /><span className="text-[11px] font-semibold mt-1">Profil</span></button>
        </div>
      </nav>

      {loggerTarget && (
        <FoodLogger
          date={selectedDate}
          mealId={loggerTarget.mealId}
          initialMeal={loggerTarget.mealName}
          existingMealLogs={foodLogs.filter((f) => mealKeyFromName(f.meal) === mealKeyFromName(loggerTarget.mealName))}
          onClose={() => setLoggerTarget(null)}
          onSaved={() => void refreshAll()}
          onEditExistingLog={openEditorForLog}
          onDeleteExistingLog={deleteFoodWithUndo}
        />
      )}
    </div>
  );
}