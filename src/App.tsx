import React, { useState, useEffect, useRef } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Plus,
  Droplets,
  Utensils,
  Dumbbell,
  TrendingUp,
  Settings,
  Trash2,
  BookmarkPlus,
  Check,
  ArrowRightLeft,
  Calendar as CalendarIcon,
  RotateCcw,
  Sparkles,
  Search,
  Cookie,
  X
} from 'lucide-react';
import { UserProfile, FoodLogEntry, LiquidLogEntry, WorkoutEntry, MealType } from './types';
import { dbService, DEFAULT_PROFILE } from './services/db';
import { calculateTdeeStats } from './services/apiClient';
import {
  FoodLogger,
  BasketItem,
  buildBasketItemFromRaw,
  computeBasketItem,
  EntryKind
} from './components/FoodLogger';
import { WorkoutLogger } from './components/WorkoutLogger';
import { ProgressView } from './components/ProgressView';
import { SettingsView } from './components/SettingsView';

function formatDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function addDays(dateStr: string, delta: number, maxDate?: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + delta);
  const res = formatDate(dt);
  if (maxDate && res > maxDate) return maxDate;
  return res;
}

function getWeekDays(dateStr: string): { date: string; label: string; dayNum: string }[] {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const mondayOffset = (dt.getDay() + 6) % 7;
  const monday = new Date(y, m - 1, d - mondayOffset);
  const labels = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
  return Array.from({ length: 7 }, (_, i) => {
    const cur = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
    return { date: formatDate(cur), label: labels[i], dayNum: String(cur.getDate()) };
  });
}

function calculateBaseTdee(p: UserProfile): number {
  const w = p.weightKg || 0;
  const h = p.heightCm || 0;
  const a = p.age || 0;
  if (!w || !h || !a) return 0;
  const bmr = p.gender === 'male' ? 10 * w + 6.25 * h - 5 * a + 5 : 10 * w + 6.25 * h - 5 * a - 161;
  const mult: Record<UserProfile['activityLevel'], number> = {
    sedentary: 1.2,
    light: 1.375,
    moderate: 1.55,
    active: 1.725,
    very_active: 1.9
  };
  return Math.round(bmr * (mult[p.activityLevel] || 1.55));
}

function isSnackMeal(mealName: string): boolean {
  const m = (mealName || '').trim().toLowerCase();
  return m === 'snack' || m === 'atıştırmalık' || m === 'atistirmalik' || m === 'ara öğün / atıştırmalık';
}

function mealKeyFromName(name: string): string {
  return (name || '').trim().toLowerCase().replace(/\s+/g, '_');
}

function formatClock(ts: number): string {
  const dt = new Date(ts || Date.now());
  return `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
}

interface SevenDayReviewItem {
  title: string;
  good: string;
  advice: string;
}

interface AggregatedDrinkRow {
  key: string;
  name: string;
  isWater: boolean;
  totalVolumeMl: number;
  totalKcal: number;
  totalProtein: number;
  totalCarbs: number;
  totalFat: number;
  lastTimestamp: number;
  sourceIds: string[];
  sample: LiquidLogEntry;
}

const DRINK_EDIT_UNITS = [
  { name: 'shot', ml: 30 },
  { name: 'fincan', ml: 70 },
  { name: 'çay bardağı', ml: 100 },
  { name: 'su bardağı', ml: 200 },
  { name: 'kutu', ml: 330 },
  { name: 'küçük şişe', ml: 500 },
  { name: 'büyük şişe', ml: 1000 },
  { name: 'ml', ml: 1 }
];

const TripleCalorieRings: React.FC<{
  consumedKcal: number;
  burnedKcal: number;
  targetKcal: number;
  proteinG: number;
  proteinTargetG: number;
  carbsG: number;
  carbsTargetG: number;
  fatG: number;
  fatTargetG: number;
  waterPct: number;
  reduceMotion: boolean;
}> = ({
  consumedKcal,
  burnedKcal,
  targetKcal,
  proteinG,
  proteinTargetG,
  carbsG,
  carbsTargetG,
  fatG,
  fatTargetG,
  waterPct,
  reduceMotion
}) => {
  const safeTarget = Math.max(1, targetKcal);
  const consumedRatio = Math.min(1, Math.max(0, consumedKcal / safeTarget));
  const burnedRatio = Math.min(1, Math.max(0, burnedKcal / Math.max(1, safeTarget * 0.35)));
  const diff = targetKcal - consumedKcal;
  const over = consumedKcal > targetKcal;
  const tr = reduceMotion ? '' : 'transition-all duration-500 ease-out';

  const bigR = 50;
  const bigC = 2 * Math.PI * bigR;
  const smallR = 26;
  const smallC = 2 * Math.PI * smallR;

  const pRatio = Math.min(100, Math.round((proteinG / Math.max(1, proteinTargetG)) * 100));
  const cRatio = Math.min(100, Math.round((carbsG / Math.max(1, carbsTargetG)) * 100));
  const fRatio = Math.min(100, Math.round((fatG / Math.max(1, fatTargetG)) * 100));

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex flex-col items-center w-20 shrink-0">
          <div className="relative w-16 h-16 flex items-center justify-center">
            <svg width="64" height="64" viewBox="0 0 64 64" className="-rotate-90">
              <circle cx="32" cy="32" r={smallR} fill="none" stroke="#18181b" strokeWidth="5" />
              <circle
                cx="32"
                cy="32"
                r={smallR}
                fill="none"
                stroke="#10b981"
                strokeWidth="5"
                strokeDasharray={smallC}
                strokeDashoffset={smallC * (1 - consumedRatio)}
                strokeLinecap="round"
                className={tr}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
              <span className="text-xs font-extrabold text-emerald-400 tabular-nums">{consumedKcal}</span>
              <span className="text-[9px] text-zinc-400 mt-0.5">Alınan</span>
            </div>
          </div>
        </div>

        <div className="relative w-32 h-32 flex items-center justify-center shrink-0">
          <svg width="128" height="128" viewBox="0 0 128 128" className="-rotate-90">
            <circle cx="64" cy="64" r={bigR} fill="none" stroke="#18181b" strokeWidth="10" />
            <circle
              cx="64"
              cy="64"
              r={bigR}
              fill="none"
              stroke={over ? '#f43f5e' : '#10b981'}
              strokeWidth="10"
              strokeDasharray={bigC}
              strokeDashoffset={bigC * (1 - consumedRatio)}
              strokeLinecap="round"
              className={tr}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-2">
            <div className={`text-xl font-black leading-tight tabular-nums ${over ? 'text-rose-400' : 'text-white'}`}>
              {over ? `+${Math.abs(diff)}` : diff}
            </div>
            <div className="text-[10px] font-semibold text-zinc-400">{over ? 'aşıldı' : 'kalan'}</div>
            <div className="text-[10px] text-sky-400 font-semibold mt-0.5">Su %{waterPct}</div>
          </div>
        </div>

        <div className="flex flex-col items-center w-20 shrink-0">
          <div className="relative w-16 h-16 flex items-center justify-center">
            <svg width="64" height="64" viewBox="0 0 64 64" className="-rotate-90">
              <circle cx="32" cy="32" r={smallR} fill="none" stroke="#18181b" strokeWidth="5" />
              <circle
                cx="32"
                cy="32"
                r={smallR}
                fill="none"
                stroke="#f97316"
                strokeWidth="5"
                strokeDasharray={smallC}
                strokeDashoffset={smallC * (1 - burnedRatio)}
                strokeLinecap="round"
                className={tr}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
              <span className="text-xs font-extrabold text-orange-400 tabular-nums">{burnedKcal}</span>
              <span className="text-[9px] text-zinc-400 mt-0.5">Yakılan</span>
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 text-[11px]">
        <div className="bg-zinc-950/90 border border-purple-500/30 rounded-2xl p-2 space-y-1">
          <div className="flex justify-between font-bold text-purple-400">
            <span>Protein</span>
            <span className="tabular-nums">{proteinG}g</span>
          </div>
          <div className="h-1.5 bg-zinc-900 rounded-full overflow-hidden">
            <div className={`h-full bg-purple-500 ${tr}`} style={{ width: `${pRatio}%` }} />
          </div>
          <div className="text-[10px] text-zinc-400 tabular-nums">Hedef {proteinTargetG}g</div>
        </div>

        <div className="bg-zinc-950/90 border border-yellow-500/30 rounded-2xl p-2 space-y-1">
          <div className="flex justify-between font-bold text-yellow-400">
            <span>Karb</span>
            <span className="tabular-nums">{carbsG}g</span>
          </div>
          <div className="h-1.5 bg-zinc-900 rounded-full overflow-hidden">
            <div className={`h-full bg-yellow-400 ${tr}`} style={{ width: `${cRatio}%` }} />
          </div>
          <div className="text-[10px] text-zinc-400 tabular-nums">Hedef {carbsTargetG}g</div>
        </div>

        <div className="bg-zinc-950/90 border border-pink-500/30 rounded-2xl p-2 space-y-1">
          <div className="flex justify-between font-bold text-pink-400">
            <span>Yağ</span>
            <span className="tabular-nums">{fatG}g</span>
          </div>
          <div className="h-1.5 bg-zinc-900 rounded-full overflow-hidden">
            <div className={`h-full bg-pink-500 ${tr}`} style={{ width: `${fRatio}%` }} />
          </div>
          <div className="text-[10px] text-zinc-400 tabular-nums">Hedef {fatTargetG}g</div>
        </div>
      </div>
    </div>
  );
};

const SwipeableFoodRow: React.FC<{
  item: FoodLogEntry;
  onEdit: () => void;
  onMove: () => void;
  onDelete: () => void;
}> = ({ item, onEdit, onMove, onDelete }) => {
  const [offsetX, setOffsetX] = useState(0);
  const startXRef = useRef<number | null>(null);

  function handleTouchStart(e: React.TouchEvent) {
    startXRef.current = e.touches[0].clientX;
  }
  function handleTouchMove(e: React.TouchEvent) {
    if (startXRef.current === null) return;
    const dx = e.touches[0].clientX - startXRef.current;
    setOffsetX(Math.max(-96, Math.min(96, dx)));
  }
  function handleTouchEnd() {
    if (offsetX <= -56) onDelete();
    else if (offsetX >= 56) onEdit();
    setOffsetX(0);
    startXRef.current = null;
  }

  return (
    <div className="relative overflow-hidden bg-zinc-950/60">
      <div
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        style={{ transform: `translateX(${offsetX}px)` }}
        className="relative p-3 bg-zinc-950 flex justify-between items-center gap-2 transition-transform duration-150"
      >
        <div className="min-w-0 flex-1">
          <div className="font-medium text-xs text-white truncate">{item.name}</div>
          <div className="text-[11px] text-zinc-400">
            {item.grams}g • <strong className="text-emerald-400">{item.kcal} kcal</strong>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0 text-[11px]">
          <button type="button" onClick={onEdit} className="px-2 py-1.5 bg-zinc-800 text-emerald-300 font-semibold rounded-xl">
            Düzenle
          </button>
          <button
            type="button"
            onClick={onMove}
            className="px-2 py-1.5 bg-zinc-900 text-zinc-200 rounded-xl flex items-center gap-0.5"
          >
            <ArrowRightLeft className="w-3 h-3" /> Taşı
          </button>
          <button
            type="button"
            onClick={onDelete}
            className="px-2 py-1.5 bg-rose-950/60 text-rose-300 rounded-xl flex items-center gap-0.5"
          >
            <Trash2 className="w-3 h-3" /> Sil
          </button>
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
  const [allFoodLogs, setAllFoodLogs] = useState<FoodLogEntry[]>([]);
  const [allWorkouts, setAllWorkouts] = useState<WorkoutEntry[]>([]);
  const [bodyMetrics, setBodyMetrics] = useState<any[]>([]);
  const [monthFoodDays, setMonthFoodDays] = useState<Set<string>>(new Set());
  const [monthWorkoutDays, setMonthWorkoutDays] = useState<Set<string>>(new Set());
  const [calendarOpen, setCalendarOpen] = useState(false);

  const [openMealId, setOpenMealId] = useState<string | null>(null);
  const [snacksOpen, setSnacksOpen] = useState(true);
  const [drinksListOpen, setDrinksListOpen] = useState(false);
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);

  const [loggerTarget, setLoggerTarget] = useState<{
    mealId: string;
    mealName: MealType;
    initialMode?: 'search' | 'drinks' | 'quick';
    entryKind?: EntryKind;
  } | null>(null);
  const [editingEntry, setEditingEntry] = useState<{ entry: FoodLogEntry; draft: BasketItem; manual: boolean } | null>(null);
  const [editingDrinkModal, setEditingDrinkModal] = useState<{
    row: AggregatedDrinkRow;
    name: string;
    unitName: string;
    count: number;
    customMl: string;
    per100ml: { kcal: number; protein: number; carbs: number; fat: number };
  } | null>(null);

  const [deletedUndo, setDeletedUndo] = useState<
    | { kind: 'food'; item: FoodLogEntry }
    | { kind: 'liquid'; item: LiquidLogEntry }
    | null
  >(null);
  const [movingEntry, setMovingEntry] = useState<FoodLogEntry | null>(null);
  const [targetMealId, setTargetMealId] = useState('');
  const [targetMealName, setTargetMealName] = useState<MealType>('Öğün 1');

  const [customWaterOpen, setCustomWaterOpen] = useState(false);
  const [removeWaterOpen, setRemoveWaterOpen] = useState(false);
  const [waterAmountInput, setWaterAmountInput] = useState('250');
  const [waterWave, setWaterWave] = useState(false);
  const [celebrationMsg, setCelebrationMsg] = useState('');
  const [reduceMotion, setReduceMotion] = useState<boolean>(
    () => localStorage.getItem('makrotakip_reduce_motion') === '1'
  );

  // Su butonu etkilenmiş olabilecek diğer içeceklerin listesi (kullanıcı düzeltir)
  const [suspiciousOtherDrinks, setSuspiciousOtherDrinks] = useState<LiquidLogEntry[]>([]);
  const [suspiciousDrinksModalOpen, setSuspiciousDrinksModalOpen] = useState(false);

  const [aiReviewOpen, setAiReviewOpen] = useState(false);
  const [aiReviewLoading, setAiReviewLoading] = useState(false);
  const [aiReviewItems, setAiReviewItems] = useState<SevenDayReviewItem[]>([]);
  const [aiReviewError, setAiReviewError] = useState('');

  const prevGoalsRef = useRef({ water: false, protein: false });
  const undoTimerRef = useRef<number | null>(null);

  useEffect(() => {
    localStorage.setItem('makrotakip_reduce_motion', reduceMotion ? '1' : '0');
  }, [reduceMotion]);
  useEffect(() => {
    if (selectedDate > todayStr) setSelectedDate(todayStr);
    void refreshAll();
  }, [selectedDate]);
  useEffect(
    () => () => {
      if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    },
    []
  );

  // TEK KAYIT FONKSİYONU: entryKind'a göre yalnızca ilgili tabloya yazar
  async function commitEntryToDiary(
    item: BasketItem,
    targetDate: string,
    targetMeal: string,
    entryKind: EntryKind
  ): Promise<{ kind: 'food' | 'liquid'; id: string }> {
    const id = crypto.randomUUID();
    if (entryKind === 'drink') {
      const vol = Math.max(1, Math.round(item.volumeMl || item.grams || 200));
      await dbService.addLiquidLog({
        id,
        date: targetDate,
        type: 'other',
        name: item.name,
        volumeMl: vol,
        kcal: Math.round(item.kcal || 0),
        protein: Number((item.protein || 0).toFixed(1)),
        carbs: Number((item.carbs || 0).toFixed(1)),
        fat: Number((item.fat || 0).toFixed(1)),
        timestamp: Date.now()
      });
      return { kind: 'liquid', id };
    }

    const mealLabel = entryKind === 'snack' ? 'Atıştırmalık' : targetMeal || 'Öğün 1';
    await dbService.addFoodLog({
      id,
      date: targetDate,
      meal: mealLabel,
      name: item.name,
      brand: item.brand,
      grams: Number(item.grams || 100),
      kcal: Math.round(item.kcal || 0),
      protein: Number((item.protein || 0).toFixed(1)),
      carbs: Number((item.carbs || 0).toFixed(1)),
      fat: Number((item.fat || 0).toFixed(1)),
      source: item.source,
      isLiquid: false,
      timestamp: Date.now()
    });
    return { kind: 'food', id };
  }

  async function refreshAll() {
    const dbAny = dbService as any;
    const [prof, foods, liquids, wouts, allFoods, allWouts, metrics] = await Promise.all([
      dbService.getProfile(),
      dbService.getFoodLogsByDate(selectedDate),
      dbService.getLiquidLogsByDate(selectedDate),
      dbService.getWorkoutsByDate(selectedDate),
      dbAny.getAllFoodLogs ? dbAny.getAllFoodLogs() : dbService.getFoodLogsByDate(selectedDate),
      dbAny.getAllWorkouts ? dbAny.getAllWorkouts() : dbService.getWorkoutsByDate(selectedDate),
      dbAny.getBodyMetrics ? dbAny.getBodyMetrics() : Promise.resolve([])
    ]);

    const rawFoods: FoodLogEntry[] = foods || [];
    const rawLiquids: LiquidLogEntry[] = liquids || [];

    // Eski içecek kayıtlarını Atıştırmalık/Öğün listesinden çıkarıp liquidLogs'a taşı (silmeden)
    const legacyDrinks = rawFoods.filter((f) => Boolean(f.isLiquid));
    let migrated = false;
    for (const df of legacyDrinks) {
      migrated = true;
      const migId = `liq_${df.id}`;
      if (!rawLiquids.some((l) => l.id === migId)) {
        await dbService.addLiquidLog({
          id: migId,
          date: df.date,
          type: 'other',
          name: df.name,
          volumeMl: df.volumeMl || df.grams || 200,
          kcal: df.kcal || 0,
          protein: df.protein || 0,
          carbs: df.carbs || 0,
          fat: df.fat || 0,
          timestamp: df.timestamp || Date.now()
        });
      }
      await dbService.deleteFoodLog(df.id);
    }

    const [finalFoods, finalLiquids] = await Promise.all([
      migrated ? dbService.getFoodLogsByDate(selectedDate) : Promise.resolve(rawFoods),
      migrated ? dbService.getLiquidLogsByDate(selectedDate) : Promise.resolve(rawLiquids)
    ]);

    // Yalnızca foodLogs'taki yemek/atıştırmalık kayıtları tut
    const pureFoods = (finalFoods || []).filter((f) => !f.isLiquid);
    const pureLiquids = finalLiquids || [];

    // Su butonlarından etkilenmiş olabilecek diğer içecekler (ör. 1000 ml üzeri veya tekrarlı)
    const otherDrinks = pureLiquids.filter((l) => l.type !== 'water' && (l.volumeMl || 0) >= 1000);
    setSuspiciousOtherDrinks(otherDrinks);

    setFoodLogs(pureFoods);
    setLiquidLogs(pureLiquids);
    setProfile(prof);
    setWorkouts(wouts || []);
    setAllFoodLogs((allFoods || []).filter((f: FoodLogEntry) => !f.isLiquid));
    setAllWorkouts(allWouts || []);
    setBodyMetrics(metrics || []);

    const prefix = selectedDate.slice(0, 7);
    setMonthFoodDays(
      new Set((allFoods || []).filter((x: FoodLogEntry) => !x.isLiquid && String(x.date || '').startsWith(prefix)).map((x: FoodLogEntry) => x.date))
    );
    setMonthWorkoutDays(
      new Set(
        (allWouts || [])
          .filter((x: WorkoutEntry) => String(x.date || '').startsWith(prefix))
          .map((x: WorkoutEntry) => x.date)
      )
    );
  }

  const waterMl = liquidLogs.filter((l) => l.type === 'water').reduce((s, x) => s + x.volumeMl, 0);
  const otherLiquidMl = liquidLogs.filter((l) => l.type !== 'water').reduce((s, x) => s + x.volumeMl, 0);
  const totalLiquidMl = waterMl + otherLiquidMl;

  const liquidKcal = liquidLogs.reduce((s, x) => s + (x.kcal || 0), 0);
  const liquidProtein = liquidLogs.reduce((s, x) => s + (x.protein || 0), 0);
  const liquidCarbs = liquidLogs.reduce((s, x) => s + (x.carbs || 0), 0);
  const liquidFat = liquidLogs.reduce((s, x) => s + (x.fat || 0), 0);

  const consumedKcal = Math.round(foodLogs.reduce((s, x) => s + x.kcal, 0) + liquidKcal);
  const consumedProtein = Math.round((foodLogs.reduce((s, x) => s + x.protein, 0) + liquidProtein) * 10) / 10;
  const consumedCarbs = Math.round((foodLogs.reduce((s, x) => s + x.carbs, 0) + liquidCarbs) * 10) / 10;
  const consumedFat = Math.round((foodLogs.reduce((s, x) => s + x.fat, 0) + liquidFat) * 10) / 10;

  const baseTdee = calculateBaseTdee(profile);
  const workoutKcal = Math.round(workouts.reduce((s, w) => s + w.estimatedCalories, 0));
  const stats = calculateTdeeStats(profile);
  const targetKcal = profile.customCalorieTarget || stats.targetKcal || 2000;

  const waterGoalMl = Math.max(500, (profile.waterGoalLiters || 3) * 1000);
  const bucketFillPct = Math.min(100, Math.round((waterMl / waterGoalMl) * 100));

  useEffect(() => {
    if (selectedDate !== todayStr) return;
    const celebKey = `makrotakip_celeb_${todayStr}`;
    let seen: { water?: boolean; protein?: boolean } = {};
    try {
      seen = JSON.parse(localStorage.getItem(celebKey) || '{}');
    } catch {}
    const waterHit = waterMl >= waterGoalMl && waterGoalMl > 0;
    const proteinHit = consumedProtein >= (stats.proteinGrams || 0) && (stats.proteinGrams || 0) > 0;
    if (waterHit && !prevGoalsRef.current.water && !seen.water) {
      seen.water = true;
      localStorage.setItem(celebKey, JSON.stringify(seen));
      setCelebrationMsg('✓ Günlük su hedefin tamamlandı.');
      window.setTimeout(() => setCelebrationMsg(''), 2200);
    } else if (proteinHit && !prevGoalsRef.current.protein && !seen.protein) {
      seen.protein = true;
      localStorage.setItem(celebKey, JSON.stringify(seen));
      setCelebrationMsg('✓ Günlük protein hedefin tamamlandı.');
      window.setTimeout(() => setCelebrationMsg(''), 2200);
    }
    prevGoalsRef.current = { water: waterHit, protein: proteinHit };
  }, [waterMl, waterGoalMl, consumedProtein, stats.proteinGrams, selectedDate, todayStr]);

  const snackLogs = foodLogs.filter((f) => isSnackMeal(f.meal));
  const mainMealLogs = foodLogs.filter((f) => !isSnackMeal(f.meal));

  const mealGroups = Array.from(
    mainMealLogs
      .reduce((map, item) => {
        const key = mealKeyFromName(item.meal) || 'ogun';
        const cur = map.get(key);
        if (cur) cur.items.push(item);
        else map.set(key, { rawMeal: item.meal, items: [item] });
        return map;
      }, new Map<string, { rawMeal: MealType; items: FoodLogEntry[] }>())
      .values()
  ).map((grp, idx) => ({
    mealId: `meal_${idx + 1}`,
    mealName: `Öğün ${idx + 1}` as MealType,
    rawMeal: grp.rawMeal,
    items: grp.items
  }));

  function openNextMealLogger() {
    const nextNum = mealGroups.length + 1;
    setLoggerTarget({ mealId: `meal_${nextNum}`, mealName: `Öğün ${nextNum}` as MealType, initialMode: 'search', entryKind: 'food' });
  }

  function openSnackLogger() {
    setLoggerTarget({ mealId: 'meal_snack', mealName: 'Atıştırmalık', initialMode: 'search', entryKind: 'snack' });
  }

  // YALNIZCA su kaydını ekler
  async function addWater(ml: number) {
    if (!ml) return;
    const newEntry: LiquidLogEntry = {
      id: crypto.randomUUID(),
      date: selectedDate,
      type: 'water',
      name: 'Su',
      volumeMl: ml,
      kcal: 0,
      protein: 0,
      carbs: 0,
      fat: 0,
      timestamp: Date.now()
    };
    await dbService.addLiquidLog(newEntry);
    setDeletedUndo({ kind: 'liquid', item: newEntry });
    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    undoTimerRef.current = window.setTimeout(() => setDeletedUndo(null), 5000);
    if (!reduceMotion) {
      setWaterWave(true);
      window.setTimeout(() => setWaterWave(false), 600);
    }
    setCelebrationMsg(`✓ +${ml} ml su`);
    window.setTimeout(() => setCelebrationMsg(''), 1200);
    await refreshAll();
  }

  // YALNIZCA type === 'water' kayıtlarından çıkarır
  async function removeWaterAmount(mlToRemove: number) {
    let remaining = Math.max(0, Math.min(waterMl, mlToRemove));
    if (remaining <= 0) return;
    const waterEntries = liquidLogs
      .filter((l) => l.type === 'water' && l.volumeMl > 0)
      .sort((a, b) => b.timestamp - a.timestamp);
    for (const entry of waterEntries) {
      if (remaining <= 0) break;
      if (entry.volumeMl <= remaining) {
        remaining -= entry.volumeMl;
        await dbService.deleteLiquidLog(entry.id);
      } else {
        await dbService.adjustLiquidVolume(entry.id, -remaining);
        remaining = 0;
      }
    }
    await refreshAll();
  }

  async function deleteFoodWithUndo(id: string) {
    const target = foodLogs.find((f) => f.id === id) || null;
    await dbService.deleteFoodLog(id);
    if (target) {
      setDeletedUndo({ kind: 'food', item: target });
      if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = window.setTimeout(() => setDeletedUndo(null), 5000);
    }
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
      isLiquid: false
    });
    setEditingEntry({ entry, draft, manual: false });
  }

  const aggregatedDrinks: AggregatedDrinkRow[] = (() => {
    const map = new Map<string, AggregatedDrinkRow>();
    const sorted = [...liquidLogs].sort((a, b) => b.timestamp - a.timestamp);
    for (const l of sorted) {
      const isWater = l.type === 'water';
      const key = isWater ? '__water__' : (l.name || 'İçecek').trim().toLowerCase();
      const existing = map.get(key);
      if (existing) {
        existing.totalVolumeMl += l.volumeMl || 0;
        existing.totalKcal += l.kcal || 0;
        existing.totalProtein = Number((existing.totalProtein + (l.protein || 0)).toFixed(1));
        existing.totalCarbs = Number((existing.totalCarbs + (l.carbs || 0)).toFixed(1));
        existing.totalFat = Number((existing.totalFat + (l.fat || 0)).toFixed(1));
        existing.lastTimestamp = Math.max(existing.lastTimestamp, l.timestamp);
        existing.sourceIds.push(l.id);
      } else {
        map.set(key, {
          key,
          name: isWater ? 'Su' : l.name || 'İçecek',
          isWater,
          totalVolumeMl: l.volumeMl || 0,
          totalKcal: Math.round(l.kcal || 0),
          totalProtein: Number((l.protein || 0).toFixed(1)),
          totalCarbs: Number((l.carbs || 0).toFixed(1)),
          totalFat: Number((l.fat || 0).toFixed(1)),
          lastTimestamp: l.timestamp,
          sourceIds: [l.id],
          sample: l
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => (a.isWater ? -1 : b.isWater ? 1 : b.lastTimestamp - a.lastTimestamp));
  })();

  function openDrinkEditor(row: AggregatedDrinkRow) {
    const vol = Math.max(1, row.totalVolumeMl || 200);
    const per100ml = row.isWater
      ? { kcal: 0, protein: 0, carbs: 0, fat: 0 }
      : {
          kcal: (row.totalKcal / vol) * 100,
          protein: (row.totalProtein / vol) * 100,
          carbs: (row.totalCarbs / vol) * 100,
          fat: (row.totalFat / vol) * 100
        };

    setEditingDrinkModal({
      row,
      name: row.name,
      unitName: row.isWater ? 'ml' : 'su bardağı',
      count: row.isWater ? vol : Math.max(1, Math.round((vol / 200) * 10) / 10),
      customMl: String(vol),
      per100ml
    });
  }

  async function runSevenDayAiReview() {
    setAiReviewOpen(true);
    setAiReviewLoading(true);
    setAiReviewError('');

    const days = Array.from({ length: 7 }, (_, i) => addDays(selectedDate, -(6 - i)));
    const daySet = new Set(days);
    const foods7 = allFoodLogs.filter((f) => daySet.has(f.date));
    const wouts7 = allWorkouts.filter((w) => daySet.has(w.date));
    const metrics7 = bodyMetrics.filter((m) => daySet.has(m.date));

    const hasFood = foods7.length > 0;
    const avgKcal7 = hasFood ? Math.round(foods7.reduce((s, f) => s + f.kcal, 0) / 7) : null;
    const avgPro7 = hasFood ? Number((foods7.reduce((s, f) => s + f.protein, 0) / 7).toFixed(1)) : null;
    const avgCarb7 = hasFood ? Number((foods7.reduce((s, f) => s + f.carbs, 0) / 7).toFixed(1)) : null;
    const avgFat7 = hasFood ? Number((foods7.reduce((s, f) => s + f.fat, 0) / 7).toFixed(1)) : null;
    const hasLiquid = selectedDate === todayStr && totalLiquidMl > 0;
    const avgLiquidMl = hasLiquid ? Math.round(totalLiquidMl / 7) : null;
    const hasWorkout = wouts7.length > 0;
    const workoutCal7 = Math.round(wouts7.reduce((s, w) => s + w.estimatedCalories, 0));
    const weights = metrics7.map((m) => m.weightKg).filter((v): v is number => typeof v === 'number' && v > 0);
    const fats = metrics7.map((m) => m.bodyFatPct).filter((v): v is number => typeof v === 'number' && v > 0);
    const waists = metrics7.map((m) => m.waistCm).filter((v): v is number => typeof v === 'number' && v > 0);

    const fallbackItems: SevenDayReviewItem[] = [
      { title: 'Kalori ve Makrolar', good: hasFood ? `Ort. ${avgKcal7} kcal, P:${avgPro7}g K:${avgCarb7}g Y:${avgFat7}g.` : 'veri yok', advice: hasFood ? `Hedef ${targetKcal} kcal.` : 'Öğün kaydı gir.' },
      { title: 'Sıvı', good: hasLiquid ? `Ort. ${avgLiquidMl} ml sıvı.` : 'veri yok', advice: `Hedef ${waterGoalMl} ml.` },
      { title: 'Antrenman', good: hasWorkout ? `${wouts7.length} seans, ${workoutCal7} kcal.` : 'veri yok', advice: 'Kademeli yüklenme koru.' },
      { title: 'Yakılan Kalori', good: hasWorkout ? `7 günlük yakım ${workoutCal7} kcal.` : 'veri yok', advice: 'Antrenmanları düzenli gir.' },
      { title: 'Kilo', good: weights.length > 0 ? `${weights[0]} -> ${weights[weights.length - 1]} kg.` : 'veri yok', advice: 'Sabah aç karnına ölç.' },
      { title: 'Yağ Oranı', good: fats.length > 0 ? `%${fats[fats.length - 1]} son ölçüm.` : 'veri yok', advice: 'Tek yöntemle kıyasla.' },
      { title: 'Vücut Ölçüleri', good: waists.length > 0 ? `Bel: ${waists[waists.length - 1]} cm.` : 'veri yok', advice: 'Haftada 1 kez ölç.' }
    ];

    try {
      const apiKey = (import.meta as any).env?.VITE_GEMINI_API_KEY || '';
      if (!apiKey) {
        setAiReviewItems(fallbackItems);
        return;
      }
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  {
                    text: `Son 7 gün için 7 maddelik JSON dizisi döndür (title, good, advice). Eksik alanlarda "veri yok" yaz. Veri: ${JSON.stringify({
                      avgKcal7,
                      avgLiquidMl,
                      workoutCal7,
                      weights,
                      fats,
                      waists
                    })}`
                  }
                ]
              }
            ],
            generationConfig: { responseMimeType: 'application/json' }
          })
        }
      );
      const data = await res.json();
      const parsed = JSON.parse(data?.candidates?.[0]?.content?.parts?.[0]?.text || '[]');
      setAiReviewItems(Array.isArray(parsed) && parsed.length === 7 ? parsed : fallbackItems);
    } catch {
      setAiReviewItems(fallbackItems);
      setAiReviewError('Yerel 7 günlük özet gösteriliyor.');
    } finally {
      setAiReviewLoading(false);
    }
  }

  const [selYear, selMonth, selDay] = selectedDate.split('-');
  const daysInSelectedMonth = new Date(Number(selYear), Number(selMonth), 0).getDate();
  const firstWeekday = (new Date(Number(selYear), Number(selMonth) - 1, 1).getDay() + 6) % 7;
  const isAtToday = selectedDate >= todayStr;
  const weekDays = getWeekDays(selectedDate);

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col w-full max-w-[393px] mx-auto overflow-x-hidden">
      <header className="pt-safe px-3 pb-2.5 bg-zinc-900/95 border-b border-zinc-800 sticky top-0 z-20 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setSelectedDate(addDays(selectedDate, -7, todayStr))}
            className="p-2 bg-zinc-950 rounded-xl text-zinc-300"
            aria-label="Önceki hafta"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setCalendarOpen((o) => !o)}
            className="px-3 py-1.5 bg-zinc-950 border border-zinc-800 rounded-xl text-xs font-bold text-white flex items-center gap-1.5"
          >
            <CalendarIcon className="w-3.5 h-3.5 text-emerald-400" /> {selDay}.{selMonth}.{selYear}
          </button>
          <button
            type="button"
            disabled={isAtToday}
            onClick={() => setSelectedDate(addDays(selectedDate, 7, todayStr))}
            className="p-2 bg-zinc-950 rounded-xl text-zinc-300 disabled:opacity-30"
            aria-label="Sonraki hafta"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-7 gap-1 text-center">
          {weekDays.map((wd) => {
            const disabled = wd.date > todayStr;
            const active = wd.date === selectedDate;
            return (
              <button
                key={wd.date}
                type="button"
                disabled={disabled}
                onClick={() => setSelectedDate(wd.date)}
                className={`py-1.5 rounded-xl flex flex-col items-center disabled:opacity-25 transition ${
                  active ? 'bg-emerald-400 text-black font-bold' : 'bg-zinc-950 text-zinc-300 border border-zinc-800/70'
                }`}
              >
                <span className="text-[10px] opacity-80">{wd.label}</span>
                <span className="text-xs font-bold tabular-nums">{wd.dayNum}</span>
              </button>
            );
          })}
        </div>

        {calendarOpen && (
          <div className="bg-zinc-950 border border-zinc-800 rounded-2xl p-2.5 space-y-2">
            <div className="grid grid-cols-7 text-center text-[10px] text-zinc-500">
              {['Pt', 'Sa', 'Ça', 'Pe', 'Cu', 'Ct', 'Pa'].map((d) => (
                <span key={d}>{d}</span>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-1 text-center text-xs">
              {Array.from({ length: firstWeekday }).map((_, i) => (
                <span key={`e_${i}`} />
              ))}
              {Array.from({ length: daysInSelectedMonth }, (_, i) => {
                const dStr = `${selYear}-${selMonth}-${String(i + 1).padStart(2, '0')}`;
                const future = dStr > todayStr;
                const hasFood = monthFoodDays.has(dStr);
                const hasWorkout = monthWorkoutDays.has(dStr);
                const active = dStr === selectedDate;
                return (
                  <button
                    key={dStr}
                    type="button"
                    disabled={future}
                    onClick={() => {
                      setSelectedDate(dStr);
                      setCalendarOpen(false);
                    }}
                    className={`py-1.5 rounded-xl flex flex-col items-center disabled:opacity-25 ${
                      active ? 'bg-emerald-400 text-black font-bold' : 'bg-zinc-900 text-zinc-200'
                    }`}
                  >
                    <span>{i + 1}</span>
                    <span className="flex gap-0.5 h-1.5 items-center">
                      {hasFood && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />}
                      {hasWorkout && <span className="w-1.5 h-1.5 rounded-full bg-orange-400" />}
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
          <div className="bg-zinc-900 border border-emerald-400 text-emerald-300 px-4 py-1.5 rounded-full text-xs font-bold shadow-lg">
            {celebrationMsg}
          </div>
        </div>
      )}

      {deletedUndo && (
        <div className="fixed bottom-24 inset-x-3 max-w-[393px] mx-auto z-40 bg-zinc-900 border border-zinc-700 rounded-2xl px-3.5 py-2.5 flex items-center justify-between text-xs shadow-lg">
          <span className="text-zinc-200 truncate">
            {deletedUndo.kind === 'liquid'
              ? `"${deletedUndo.item.name}" (${deletedUndo.item.volumeMl}ml) eklendi.`
              : `"${deletedUndo.item.name}" silindi.`}
          </span>
          <button
            type="button"
            onClick={async () => {
              if (deletedUndo.kind === 'food') await dbService.addFoodLog(deletedUndo.item);
              else await dbService.deleteLiquidLog(deletedUndo.item.id);
              setDeletedUndo(null);
              if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
              await refreshAll();
            }}
            className="text-sky-400 font-bold flex items-center gap-1 shrink-0 ml-2"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Geri al
          </button>
        </div>
      )}

      <main className="flex-1 p-3 pb-28 space-y-3 min-w-0">
        {tab === 'diary' && (
          <>
            {suspiciousOtherDrinks.length > 0 && (
              <div className="bg-sky-950/60 border border-sky-500/50 rounded-2xl px-3 py-2 flex items-center justify-between gap-2 text-xs">
                <span className="text-sky-200 truncate">
                  <strong>{suspiciousOtherDrinks.length}</strong> diğer içecekte yüksek ml görünüyor.
                </span>
                <button
                  type="button"
                  onClick={() => setSuspiciousDrinksModalOpen(true)}
                  className="px-3 py-1.5 bg-sky-400 text-slate-950 font-bold rounded-xl shrink-0"
                >
                  Listele
                </button>
              </div>
            )}

            <section className="bg-zinc-900 border border-zinc-800 rounded-3xl p-3.5 space-y-2.5">
              <TripleCalorieRings
                consumedKcal={consumedKcal}
                burnedKcal={workoutKcal}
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
              <button
                type="button"
                onClick={() => void runSevenDayAiReview()}
                className="w-full py-2.5 px-3 bg-emerald-400/15 border border-emerald-400/50 text-emerald-300 rounded-2xl text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <Sparkles className="w-4 h-4" /> AI Yorumu
              </button>
            </section>

            {/* TEK İKONLU İÇECEK KARTI */}
            <section className="bg-zinc-900 border border-zinc-800 rounded-3xl p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="relative w-10 h-11 shrink-0 rounded-xl border-2 border-sky-400/80 bg-zinc-950 overflow-hidden flex items-end">
                    <div
                      className={`w-full ${reduceMotion ? '' : 'transition-all duration-500'} bg-sky-400/80 ${
                        waterWave ? 'opacity-100' : 'opacity-85'
                      }`}
                      style={{ height: `${bucketFillPct}%` }}
                    />
                  </div>
                  <div className="min-w-0 text-xs">
                    <div className="flex items-center gap-1 font-bold text-white truncate">
                      <Droplets className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                      {(waterMl / 1000).toFixed(2)} / {profile.waterGoalLiters} L
                    </div>
                    <div className="text-[11px] text-zinc-400 truncate">
                      Diğer: {(otherLiquidMl / 1000).toFixed(2)} L • {Math.round(liquidKcal)} kcal
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setLoggerTarget({ mealId: 'meal_drink', mealName: 'Öğün 1', initialMode: 'drinks', entryKind: 'drink' })}
                  className="px-3 py-2 bg-sky-400 text-slate-950 rounded-2xl text-xs font-bold flex items-center gap-1 shrink-0"
                >
                  <Search className="w-3.5 h-3.5" /> İçecek
                </button>
              </div>

              <div className="grid grid-cols-4 gap-1.5 text-xs">
                <button type="button" onClick={() => void addWater(200)} className="py-2 bg-zinc-950 border border-sky-500/30 text-sky-300 rounded-xl font-bold">
                  +200 ml
                </button>
                <button type="button" onClick={() => void addWater(500)} className="py-2 bg-zinc-950 border border-sky-500/30 text-sky-300 rounded-xl font-bold">
                  +500 ml
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCustomWaterOpen((o) => !o);
                    setRemoveWaterOpen(false);
                  }}
                  className={`py-2 rounded-xl font-bold border ${
                    customWaterOpen ? 'bg-sky-400 text-slate-950 border-sky-400' : 'bg-zinc-950 border-zinc-800 text-zinc-200'
                  }`}
                >
                  Özel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRemoveWaterOpen((o) => !o);
                    setCustomWaterOpen(false);
                  }}
                  className={`py-2 rounded-xl font-bold border ${
                    removeWaterOpen ? 'bg-sky-400 text-slate-950 border-sky-400' : 'bg-zinc-950 border-zinc-800 text-zinc-300'
                  }`}
                >
                  Çıkar
                </button>
              </div>

              {customWaterOpen && (
                <div className="flex gap-2">
                  <input
                    type="number"
                    value={waterAmountInput}
                    onChange={(e) => setWaterAmountInput(e.target.value)}
                    className="flex-1 bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      void addWater(Math.max(1, Number(waterAmountInput) || 100));
                      setCustomWaterOpen(false);
                    }}
                    className="px-4 py-2 bg-sky-400 text-slate-950 font-bold rounded-xl text-xs"
                  >
                    Ekle
                  </button>
                </div>
              )}

              {removeWaterOpen && (
                <div className="flex gap-2">
                  <input
                    type="number"
                    value={waterAmountInput}
                    onChange={(e) => setWaterAmountInput(e.target.value)}
                    className="flex-1 bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      void removeWaterAmount(Math.max(1, Number(waterAmountInput) || 100));
                      setRemoveWaterOpen(false);
                    }}
                    className="px-4 py-2 bg-zinc-800 text-sky-300 font-bold rounded-xl text-xs"
                  >
                    Çıkar
                  </button>
                </div>
              )}

              <div className="border-t border-zinc-800/80 pt-2 space-y-1.5">
                <button
                  type="button"
                  onClick={() => setDrinksListOpen((o) => !o)}
                  className="w-full flex items-center justify-between text-xs font-bold text-zinc-300"
                >
                  <span>İçtiklerim ({aggregatedDrinks.length})</span>
                  {drinksListOpen ? <ChevronDown className="w-4 h-4 text-sky-400" /> : <ChevronRight className="w-4 h-4 text-sky-400" />}
                </button>
                {drinksListOpen && aggregatedDrinks.length > 0 && (
                  <div className="space-y-1.5">
                    {aggregatedDrinks.map((liq) => (
                      <div
                        key={liq.key}
                        className="bg-zinc-950 border border-zinc-800/80 rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="font-semibold text-white truncate">{liq.name}</div>
                          <div className="text-[11px] text-zinc-400">
                            {liq.totalVolumeMl} ml • {formatClock(liq.lastTimestamp)} • {liq.totalKcal} kcal
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => openDrinkEditor(liq)}
                            className="px-2 py-1 bg-zinc-800 text-sky-300 font-semibold rounded-lg text-[11px]"
                          >
                            Düzenle
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              for (const sid of liq.sourceIds) await dbService.deleteLiquidLog(sid);
                              await refreshAll();
                            }}
                            className="p-1 text-rose-400"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>

            {/* SADE ÖĞÜN KARTLARI */}
            {mealGroups.map((grp) => {
              const mealKcal = Math.round(grp.items.reduce((s, x) => s + x.kcal, 0));
              const summaryNames = grp.items.map((x) => x.name.split(' — ')[0]).join(', ');
              const isOpen = openMealId === grp.mealId;
              return (
                <section key={grp.mealId} className="bg-zinc-900 border border-zinc-800 rounded-2xl overflow-hidden">
                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                    <button type="button" onClick={() => setOpenMealId(isOpen ? null : grp.mealId)} className="flex-1 min-w-0 text-left">
                      <div className="font-bold text-sm text-white truncate">
                        {grp.mealName} • <span className="text-emerald-400">{mealKcal} kcal</span>
                      </div>
                      <div className="text-[11px] text-zinc-400 truncate">{summaryNames}</div>
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={async () => {
                          const title = prompt('Şablon adı:', grp.mealName);
                          if (!title) return;
                          await dbService.saveMealTemplate({
                            id: crypto.randomUUID(),
                            name: title,
                            items: grp.items.map(({ id, date, meal, timestamp, ...rest }) => rest)
                          });
                        }}
                        className="p-2 bg-zinc-950 text-zinc-300 rounded-xl"
                      >
                        <BookmarkPlus className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setLoggerTarget({ mealId: grp.mealId, mealName: grp.rawMeal, initialMode: 'search', entryKind: 'food' })}
                        className="p-2 bg-emerald-400 text-black font-bold rounded-xl"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  {isOpen && (
                    <div className="divide-y divide-zinc-800/70 border-t border-zinc-800">
                      {grp.items.map((item) => (
                        <SwipeableFoodRow
                          key={item.id}
                          item={item}
                          onEdit={() => openEditorForLog(item)}
                          onMove={() => {
                            setMovingEntry(item);
                            setTargetMealId(mealGroups[0]?.mealId || '');
                            setTargetMealName(mealGroups[0]?.rawMeal || 'Öğün 1');
                          }}
                          onDelete={() => void deleteFoodWithUndo(item.id)}
                        />
                      ))}
                    </div>
                  )}
                </section>
              );
            })}

            {/* ATIŞTIRMALIK KARTI (YALNIZCA entryKind='snack' kayıtları) */}
            <section className="bg-zinc-900 border border-zinc-800 rounded-2xl overflow-hidden">
              <div className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                <button type="button" onClick={() => setSnacksOpen((o) => !o)} className="flex-1 min-w-0 text-left">
                  <div className="font-bold text-sm text-white truncate">
                    Atıştırmalık • <span className="text-emerald-400">{Math.round(snackLogs.reduce((s, x) => s + x.kcal, 0))} kcal</span>
                  </div>
                  <div className="text-[11px] text-zinc-400 truncate">
                    {snackLogs.length > 0 ? snackLogs.map((x) => x.name.split(' — ')[0]).join(', ') : 'Henüz eklenmedi'}
                  </div>
                </button>
                <button type="button" onClick={openSnackLogger} className="p-2 bg-emerald-400 text-black font-bold rounded-xl">
                  <Plus className="w-4 h-4" />
                </button>
              </div>
              {snacksOpen && snackLogs.length > 0 && (
                <div className="divide-y divide-zinc-800/70 border-t border-zinc-800">
                  {snackLogs.map((item) => (
                    <SwipeableFoodRow
                      key={item.id}
                      item={item}
                      onEdit={() => openEditorForLog(item)}
                      onMove={() => {
                        setMovingEntry(item);
                        setTargetMealId(mealGroups[0]?.mealId || '');
                        setTargetMealName(mealGroups[0]?.rawMeal || 'Öğün 1');
                      }}
                      onDelete={() => void deleteFoodWithUndo(item.id)}
                    />
                  ))}
                </div>
              )}
            </section>
          </>
        )}

        {tab === 'workout' && (
          <WorkoutLogger date={selectedDate} userWeightKg={profile.weightKg} workouts={workouts} onChanged={() => void refreshAll()} />
        )}
        {tab === 'progress' && <ProgressView date={selectedDate} onProfileWeightUpdated={() => void refreshAll()} />}
        {tab === 'settings' && (
          <div className="space-y-3">
            <label className="flex items-center justify-between bg-zinc-900 border border-zinc-800 rounded-2xl p-4 text-sm">
              <span>Hareketi azalt</span>
              <input
                type="checkbox"
                checked={reduceMotion}
                onChange={(e) => setReduceMotion(e.target.checked)}
                className="accent-emerald-400 w-4 h-4"
              />
            </label>
            <SettingsView profile={profile} tdee={baseTdee} onUpdated={() => void refreshAll()} />
          </div>
        )}
      </main>

      {/* ŞÜPHELİ DİĞER İÇECEKLER LİSTESİ (KULLANICI DÜZELTİR) */}
      {suspiciousDrinksModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-zinc-900 border border-zinc-800 rounded-3xl p-4 w-full max-w-sm max-h-[80vh] overflow-y-auto space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-sm text-sky-300">Kontrol Edilecek Diğer İçecekler</h3>
              <button type="button" onClick={() => setSuspiciousDrinksModalOpen(false)} className="p-1 bg-zinc-800 rounded-full">
                <X className="w-4 h-4" />
              </button>
            </div>
            {suspiciousOtherDrinks.map((d) => (
              <div key={d.id} className="bg-zinc-950 border border-zinc-800 rounded-2xl p-3 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-semibold text-white truncate">{d.name}</div>
                  <div className="text-zinc-400">{d.volumeMl} ml • {d.kcal} kcal</div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSuspiciousDrinksModalOpen(false);
                    openDrinkEditor({
                      key: d.id,
                      name: d.name,
                      isWater: false,
                      totalVolumeMl: d.volumeMl,
                      totalKcal: d.kcal,
                      totalProtein: d.protein,
                      totalCarbs: d.carbs,
                      totalFat: d.fat,
                      lastTimestamp: d.timestamp,
                      sourceIds: [d.id],
                      sample: d
                    });
                  }}
                  className="px-3 py-1.5 bg-sky-400 text-slate-950 font-bold rounded-xl shrink-0"
                >
                  Düzenle
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {aiReviewOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-end justify-center">
          <div className="bg-zinc-900 border-t border-zinc-800 rounded-t-3xl p-4 w-full max-w-[393px] max-h-[82vh] overflow-y-auto space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-sm text-white flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-emerald-400" /> Son 7 Gün AI Yorumu
              </h3>
              <button type="button" onClick={() => setAiReviewOpen(false)} className="p-1.5 bg-zinc-800 rounded-full">
                <X className="w-4 h-4" />
              </button>
            </div>
            {aiReviewError && <div className="text-xs text-zinc-400">{aiReviewError}</div>}
            {aiReviewLoading ? (
              <div className="py-8 text-center text-xs text-emerald-400">Analiz ediliyor...</div>
            ) : (
              <div className="space-y-2">
                {aiReviewItems.map((it) => (
                  <div key={it.title} className="bg-zinc-950 border border-zinc-800 rounded-2xl p-3 space-y-1 text-xs">
                    <div className="font-bold text-emerald-400">{it.title}</div>
                    <div className="text-white"><span className="text-zinc-400">İyi giden:</span> {it.good}</div>
                    <div className="text-zinc-300"><span className="text-zinc-400">Öneri:</span> {it.advice}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {editingDrinkModal && (() => {
        const unitObj = DRINK_EDIT_UNITS.find((u) => u.name === editingDrinkModal.unitName) || DRINK_EDIT_UNITS[3];
        const totalMl =
          editingDrinkModal.unitName === 'ml'
            ? Math.max(1, Number(editingDrinkModal.customMl) || 1)
            : Math.max(1, Math.round(editingDrinkModal.count * unitObj.ml));
        const ratio = totalMl / 100;
        const calcKcal = Math.round(editingDrinkModal.per100ml.kcal * ratio);
        const calcPro = Number((editingDrinkModal.per100ml.protein * ratio).toFixed(1));
        const calcCarb = Number((editingDrinkModal.per100ml.carbs * ratio).toFixed(1));
        const calcFat = Number((editingDrinkModal.per100ml.fat * ratio).toFixed(1));
        return (
          <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
            <div className="bg-zinc-900 border border-zinc-800 rounded-3xl p-4 w-full max-w-sm space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <button type="button" onClick={() => setEditingDrinkModal(null)} className="p-1.5 bg-zinc-800 rounded-xl text-zinc-200 flex items-center gap-1">
                  <ChevronLeft className="w-4 h-4" /> Geri
                </button>
                <h3 className="font-bold text-sm text-white">İçecek Düzenle</h3>
                <div className="w-12" />
              </div>
              <div className="font-semibold text-sky-300">{editingDrinkModal.name}</div>
              <div className="flex flex-wrap gap-1.5">
                {DRINK_EDIT_UNITS.map((u) => {
                  const sel = editingDrinkModal.unitName === u.name;
                  return (
                    <button
                      key={u.name}
                      type="button"
                      onClick={() => setEditingDrinkModal({ ...editingDrinkModal, unitName: u.name, customMl: String(totalMl) })}
                      className={`px-2.5 py-1.5 rounded-full font-semibold flex items-center gap-1 ${
                        sel ? 'bg-sky-400 text-slate-950 font-bold' : 'bg-zinc-950 text-zinc-300 border border-zinc-800'
                      }`}
                    >
                      {sel && <Check className="w-3 h-3" />} {u.name}
                    </button>
                  );
                })}
              </div>
              {editingDrinkModal.unitName === 'ml' ? (
                <input
                  type="number"
                  min="1"
                  value={editingDrinkModal.customMl}
                  onChange={(e) => setEditingDrinkModal({ ...editingDrinkModal, customMl: e.target.value })}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-white font-bold"
                />
              ) : (
                <input
                  type="number"
                  min="0.5"
                  step="0.5"
                  value={editingDrinkModal.count}
                  onChange={(e) => setEditingDrinkModal({ ...editingDrinkModal, count: Math.max(0.5, Number(e.target.value) || 1) })}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-white font-bold"
                />
              )}
              <div className="bg-zinc-950 rounded-xl p-2.5 flex justify-between text-sky-300 font-bold">
                <span>{totalMl} ml • {calcKcal} kcal</span>
                <span>P:{calcPro}g K:{calcCarb}g Y:{calcFat}g</span>
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={() => setEditingDrinkModal(null)} className="flex-1 py-2.5 bg-zinc-800 rounded-xl">Vazgeç</button>
                <button
                  type="button"
                  onClick={async () => {
                    for (const sid of editingDrinkModal.row.sourceIds) await dbService.deleteLiquidLog(sid);
                    await dbService.addLiquidLog({
                      id: crypto.randomUUID(),
                      date: selectedDate,
                      type: editingDrinkModal.row.isWater ? 'water' : 'other',
                      name: editingDrinkModal.name,
                      volumeMl: totalMl,
                      kcal: calcKcal,
                      protein: calcPro,
                      carbs: calcCarb,
                      fat: calcFat,
                      timestamp: Date.now()
                    });
                    setEditingDrinkModal(null);
                    await refreshAll();
                  }}
                  className="flex-1 py-2.5 bg-sky-400 text-slate-950 font-bold rounded-xl"
                >
                  Kaydet
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {editingEntry && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-zinc-900 border border-zinc-800 rounded-3xl p-4 w-full max-w-sm space-y-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <button type="button" onClick={() => setEditingEntry(null)} className="p-1.5 bg-zinc-800 rounded-xl text-zinc-200 flex items-center gap-1">
                <ChevronLeft className="w-4 h-4" /> Geri
              </button>
              <h3 className="font-bold text-sm text-white truncate flex-1">{editingEntry.entry.name}</h3>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                step="0.5"
                value={editingEntry.draft.quantity}
                onChange={(e) =>
                  setEditingEntry({
                    ...editingEntry,
                    draft: computeBasketItem({ ...editingEntry.draft, quantity: Math.max(0.5, Number(e.target.value) || 1) })
                  })
                }
                className="bg-zinc-950 border border-zinc-800 rounded-xl px-2.5 py-2 text-white font-bold"
              />
              <select
                value={editingEntry.draft.unitName}
                onChange={(e) => setEditingEntry({ ...editingEntry, draft: computeBasketItem({ ...editingEntry.draft, unitName: e.target.value }) })}
                className="bg-zinc-950 border border-zinc-800 rounded-xl px-2.5 py-2 text-white font-bold"
              >
                {editingEntry.draft.units.map((u) => (
                  <option key={u.name} value={u.name}>{u.name} ({u.gramsOrMl}g)</option>
                ))}
              </select>
            </div>
            <div className="bg-zinc-950 rounded-xl p-2.5 flex justify-between text-emerald-400 font-bold">
              <span>{editingEntry.draft.kcal} kcal</span>
              <span>P:{editingEntry.draft.protein}g K:{editingEntry.draft.carbs}g Y:{editingEntry.draft.fat}g</span>
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={() => setEditingEntry(null)} className="flex-1 py-2.5 bg-zinc-800 rounded-xl">Vazgeç</button>
              <button
                type="button"
                onClick={async () => {
                  const d = editingEntry.draft;
                  await dbService.addFoodLog({ ...editingEntry.entry, grams: d.grams, kcal: d.kcal, protein: d.protein, carbs: d.carbs, fat: d.fat });
                  setEditingEntry(null);
                  await refreshAll();
                }}
                className="flex-1 py-2.5 bg-emerald-400 text-black font-bold rounded-xl"
              >
                Kaydet
              </button>
            </div>
          </div>
        </div>
      )}

      {movingEntry && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-zinc-900 border border-zinc-800 rounded-3xl p-4 w-full max-w-sm space-y-3 text-xs">
            <h3 className="font-bold text-sm text-white">Başka Öğüne Taşı</h3>
            <select
              value={targetMealId}
              onChange={(e) => {
                const g = mealGroups.find((x) => x.mealId === e.target.value);
                setTargetMealId(e.target.value);
                if (g) setTargetMealName(g.rawMeal);
              }}
              className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-white"
            >
              {mealGroups.map((g) => <option key={g.mealId} value={g.mealId}>{g.mealName}</option>)}
              <option value="meal_snack">Atıştırmalık</option>
            </select>
            <div className="flex gap-2">
              <button type="button" onClick={() => setMovingEntry(null)} className="flex-1 py-2.5 bg-zinc-800 rounded-xl">Vazgeç</button>
              <button
                type="button"
                onClick={async () => {
                  const nextMeal = targetMealId === 'meal_snack' ? 'Atıştırmalık' : targetMealName;
                  await dbService.addFoodLog({ ...movingEntry, meal: nextMeal });
                  setMovingEntry(null);
                  await refreshAll();
                }}
                className="flex-1 py-2.5 bg-emerald-400 text-black font-bold rounded-xl"
              >
                Taşı
              </button>
            </div>
          </div>
        </div>
      )}

      {plusMenuOpen && (
        <div className="fixed inset-0 z-40 bg-black/50 flex items-end justify-center pb-24" onClick={() => setPlusMenuOpen(false)}>
          <div className="bg-zinc-900 border border-zinc-800 rounded-3xl p-3 w-full max-w-[340px] grid grid-cols-3 gap-2 text-xs" onClick={(e) => e.stopPropagation()}>
            <button type="button" onClick={() => { setPlusMenuOpen(false); openNextMealLogger(); }} className="py-3 bg-zinc-950 border border-zinc-800 rounded-2xl flex flex-col items-center gap-1 font-bold text-emerald-400">
              <Utensils className="w-4 h-4" /> Yemek
            </button>
            <button type="button" onClick={() => { setPlusMenuOpen(false); setLoggerTarget({ mealId: 'meal_drink', mealName: 'Öğün 1', initialMode: 'drinks', entryKind: 'drink' }); }} className="py-3 bg-zinc-950 border border-zinc-800 rounded-2xl flex flex-col items-center gap-1 font-bold text-sky-400">
              <Droplets className="w-4 h-4" /> İçecek
            </button>
            <button type="button" onClick={() => { setPlusMenuOpen(false); openSnackLogger(); }} className="py-3 bg-zinc-950 border border-zinc-800 rounded-2xl flex flex-col items-center gap-1 font-bold text-amber-400">
              <Cookie className="w-4 h-4" /> Atıştırmalık
            </button>
          </div>
        </div>
      )}

      <nav className="fixed bottom-0 inset-x-0 max-w-[393px] mx-auto bg-zinc-900/95 backdrop-blur border-t border-zinc-800 pb-safe pt-2 px-3 z-30">
        <div className="grid grid-cols-5 items-center gap-1">
          <button type="button" onClick={() => setTab('diary')} className={`flex flex-col items-center py-1 rounded-xl ${tab === 'diary' ? 'text-emerald-400' : 'text-zinc-500'}`}>
            <Utensils className="w-5 h-5" />
            <span className="text-[11px] font-semibold mt-1">Bugün</span>
          </button>
          <button type="button" onClick={() => setTab('workout')} className={`flex flex-col items-center py-1 rounded-xl ${tab === 'workout' ? 'text-orange-400' : 'text-zinc-500'}`}>
            <Dumbbell className="w-5 h-5" />
            <span className="text-[11px] font-semibold mt-1">Antrenman</span>
          </button>
          <div className="flex justify-center">
            <button type="button" onClick={() => setPlusMenuOpen((o) => !o)} aria-label="Ekle" className="-mt-6 w-14 h-14 rounded-full bg-emerald-400 text-black flex items-center justify-center shadow-lg">
              <Plus className="w-7 h-7 stroke-[2.6]" />
            </button>
          </div>
          <button type="button" onClick={() => setTab('progress')} className={`flex flex-col items-center py-1 rounded-xl ${tab === 'progress' ? 'text-emerald-400' : 'text-zinc-500'}`}>
            <TrendingUp className="w-5 h-5" />
            <span className="text-[11px] font-semibold mt-1">İlerleme</span>
          </button>
          <button type="button" onClick={() => setTab('settings')} className={`flex flex-col items-center py-1 rounded-xl ${tab === 'settings' ? 'text-emerald-400' : 'text-zinc-500'}`}>
            <Settings className="w-5 h-5" />
            <span className="text-[11px] font-semibold mt-1">Profil</span>
          </button>
        </div>
      </nav>

      {loggerTarget && (
        <FoodLogger
          date={selectedDate}
          mealId={loggerTarget.mealId}
          initialMeal={loggerTarget.mealName}
          initialMode={loggerTarget.initialMode}
          entryKind={loggerTarget.entryKind || 'food'}
          existingMealLogs={foodLogs.filter((f) => mealKeyFromName(f.meal) === mealKeyFromName(loggerTarget.mealName))}
          onClose={() => setLoggerTarget(null)}
          onSaved={() => void refreshAll()}
          onCommitEntry={commitEntryToDiary}
          onEditExistingLog={openEditorForLog}
          onDeleteExistingLog={deleteFoodWithUndo}
        />
      )}
    </div>
  );
}