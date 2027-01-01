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
  lookupDrinkPer100Ml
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

function addMonths(dateStr: string, delta: number, maxDate?: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1 + delta, d);
  const res = formatDate(dt);
  if (maxDate && res > maxDate) return maxDate;
  return res;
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
  const m = (mealName || '').toLowerCase();
  return (
    m.includes('ara öğün') ||
    m.includes('ara ogun') ||
    m.includes('atıştırmalık') ||
    m.includes('atistirmalik') ||
    m.includes('ara')
  );
}

function isMisplacedFoodInLiquid(liq: LiquidLogEntry): boolean {
  const n = (liq.name || '').toLowerCase();
  const isPowder =
    n.includes('protein tozu') ||
    n.includes('whey') ||
    n.includes('high pro') ||
    n.includes('shake') ||
    n.includes('toz içecek') ||
    n.includes('cream of rice') ||
    n.includes('rice of cream');
  if (isPowder) return true;
  return (
    n.includes('sütlaç') ||
    n.includes('sutlac') ||
    n.includes('pilav') ||
    n.includes('tavuk') ||
    n.includes('köfte') ||
    n.includes('omlet') ||
    n.includes('kek') ||
    n.includes('pasta') ||
    n.includes('çikolata') ||
    n.includes('bisküvi')
  );
}

function isStandaloneDrinkLog(item: FoodLogEntry): boolean {
  const n = (item.name || '').toLowerCase();
  if (
    n.includes('protein tozu') ||
    n.includes('whey') ||
    n.includes('high pro') ||
    n.includes('shake') ||
    n.includes('toz içecek') ||
    n.includes('cream of rice') ||
    n.includes('rice of cream') ||
    n.includes('yulaf')
  ) {
    return false;
  }
  if (item.isLiquid) return true;
  return (
    n.startsWith('su —') ||
    n.startsWith('su ') ||
    n.includes('limonata') ||
    n.includes('kola') ||
    n.includes('ayran') ||
    n.includes('kefir') ||
    n.includes('türk kahvesi') ||
    n.includes('turk kahvesi') ||
    n.includes('filtre kahve') ||
    n.includes('americano') ||
    n.includes('latte') ||
    n.includes('siyah çay') ||
    n.includes('siyah cay') ||
    n.includes('yeşil çay') ||
    n.includes('yesil cay') ||
    n.includes('maden suyu') ||
    n.includes('şalgam') ||
    n.includes('salgam') ||
    n.includes('portakal suyu') ||
    n.includes('meyve suyu') ||
    n.startsWith('süt —') ||
    n.startsWith('sut —')
  );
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

const CalorieHeroRing: React.FC<{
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
  const r = 56;
  const c = 2 * Math.PI * r;
  const safeTarget = Math.max(1, targetKcal);
  const ratio = Math.min(1, Math.max(0, consumedKcal / safeTarget));
  const diff = targetKcal - consumedKcal;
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
            <circle
              cx="72"
              cy="72"
              r={r}
              fill="none"
              stroke={over ? '#f43f5e' : '#10b981'}
              strokeWidth="11"
              strokeDasharray={c}
              strokeDashoffset={c * (1 - ratio)}
              strokeLinecap="round"
              className={tr}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-2">
            <div className={`text-xl font-black leading-tight ${over ? 'text-rose-400' : 'text-emerald-400'}`}>
              {over ? `+${Math.abs(diff)}` : `-${diff}`}
            </div>
            <div className="text-[10px] font-semibold text-zinc-300 mt-0.5">{over ? 'aşıldı' : 'kalan'}</div>
            <div className="text-[10px] text-sky-400 font-semibold mt-0.5">
              Su %{waterPct} • {Math.round(ratio * 100)}%
            </div>
          </div>
        </div>
        <div className="text-center min-w-[68px]">
          <div className="text-base font-extrabold text-zinc-100">{burnedKcal}</div>
          <div className="text-[10px] text-zinc-400">Yakılan</div>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 text-[11px]">
        <div className="bg-zinc-950/90 border border-purple-500/30 rounded-2xl p-2 text-center">
          <div className="text-purple-400 font-bold">Protein</div>
          <div className="text-white font-semibold">
            {proteinG} / {proteinTargetG}g
          </div>
        </div>
        <div className="bg-zinc-950/90 border border-amber-500/30 rounded-2xl p-2 text-center">
          <div className="text-amber-400 font-bold">Karb</div>
          <div className="text-white font-semibold">
            {carbsG} / {carbsTargetG}g
          </div>
        </div>
        <div className="bg-zinc-950/90 border border-pink-500/30 rounded-2xl p-2 text-center">
          <div className="text-pink-400 font-bold">Yağ</div>
          <div className="text-white font-semibold">
            {fatG} / {fatTargetG}g
          </div>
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
      <div className="absolute inset-y-0 left-0 w-24 bg-emerald-500/20 text-emerald-300 flex items-center pl-3 text-[11px] font-bold">
        Düzenle
      </div>
      <div className="absolute inset-y-0 right-0 w-24 bg-rose-500/20 text-rose-300 flex items-center justify-end pr-3 text-[11px] font-bold">
        Sil
      </div>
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
          <button type="button" onClick={onEdit} className="px-2 py-1 bg-zinc-800 text-emerald-300 font-semibold rounded-xl">
            Düzenle
          </button>
          <button
            type="button"
            onClick={onMove}
            className="px-2 py-1 bg-zinc-900 text-zinc-200 rounded-xl flex items-center gap-0.5"
          >
            <ArrowRightLeft className="w-3 h-3" /> Taşı
          </button>
          <button
            type="button"
            onClick={onDelete}
            className="px-2 py-1 bg-rose-950/60 text-rose-300 rounded-xl flex items-center gap-0.5"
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
    isSnackFlow?: boolean;
  } | null>(null);
  const [editingEntry, setEditingEntry] = useState<{ entry: FoodLogEntry; draft: BasketItem; manual: boolean } | null>(
    null
  );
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

  // 2. Yanlışlıkla 100g alınan eski kayıtları listele, onayla düzelt
  const [suspect100gLogs, setSuspect100gLogs] = useState<FoodLogEntry[]>([]);
  const [suspectModalOpen, setSuspectModalOpen] = useState(false);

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

    // 1. Yinelenmiş migrasyonları ve içecek listesine yanlış düşen yemek/toz kayıtlarını temizle
    const currentLiquidsRaw: LiquidLogEntry[] = liquids || [];
    const seenMigIds = new Set<string>();
    const dedupedLiquids: LiquidLogEntry[] = [];
    let removedMisplaced = false;
    for (const l of currentLiquidsRaw) {
      if (l.id.startsWith('mig_')) {
        if (seenMigIds.has(l.id)) {
          await dbService.deleteLiquidLog(l.id);
          continue;
        }
        seenMigIds.add(l.id);
      }
      if (isMisplacedFoodInLiquid(l)) {
        await dbService.deleteLiquidLog(l.id);
        removedMisplaced = true;
        continue;
      }
      dedupedLiquids.push(l);
    }

    // 2. Yanlışlıkla yemek bölümüne düşen içecekleri sıvı listesine taşı
    const rawFoods: FoodLogEntry[] = foods || [];
    const migratedDrinks = rawFoods.filter((f) => isStandaloneDrinkLog(f));
    let didMigrate = removedMisplaced;
    for (const df of migratedDrinks) {
      didMigrate = true;
      const migId = `mig_${df.id}`;
      const alreadyExists = dedupedLiquids.some((l) => l.id === migId);
      if (!alreadyExists) {
        const cleanName = (df.name || 'İçecek').split(' — ')[0].trim() || 'İçecek';
        const isWater = cleanName.toLowerCase() === 'su';
        const vol = df.volumeMl || df.grams || 200;
        const p100 = lookupDrinkPer100Ml(cleanName);
        const calcKcal =
          df.kcal && df.kcal > 0 ? df.kcal : isWater ? 0 : Math.round(((p100?.kcal || 0) * vol) / 100);
        await dbService.addLiquidLog({
          id: migId,
          date: df.date,
          type: isWater ? 'water' : 'other',
          name: cleanName,
          volumeMl: vol,
          kcal: calcKcal,
          protein: df.protein || Number((((p100?.protein || 0) * vol) / 100).toFixed(1)),
          carbs: df.carbs || Number((((p100?.carbs || 0) * vol) / 100).toFixed(1)),
          fat: df.fat || Number((((p100?.fat || 0) * vol) / 100).toFixed(1)),
          timestamp: df.timestamp || Date.now()
        });
      }
      await dbService.deleteFoodLog(df.id);
    }

    const [finalFoods, finalLiquids] = await Promise.all([
      didMigrate ? dbService.getFoodLogsByDate(selectedDate) : Promise.resolve(rawFoods),
      didMigrate ? dbService.getLiquidLogsByDate(selectedDate) : Promise.resolve(dedupedLiquids)
    ]);

    // 2. Yanlışlıkla 100g alınan ölçekli eski kayıtları tespit et
    const allF: FoodLogEntry[] = allFoods || [];
    const suspects = allF.filter((f) => {
      const n = (f.name || '').toLowerCase();
      const isScalable =
        n.includes('protein tozu') ||
        n.includes('whey') ||
        n.includes('high pro') ||
        n.includes('cream of rice') ||
        n.includes('rice of cream');
      return isScalable && Math.round(f.grams || 0) === 100 && !n.includes('ölçek');
    });
    setSuspect100gLogs(suspects);

    setFoodLogs(finalFoods || []);
    setLiquidLogs(finalLiquids || []);
    setProfile(prof);
    setWorkouts(wouts || []);
    setAllFoodLogs(allF);
    setAllWorkouts(allWouts || []);
    setBodyMetrics(metrics || []);

    const prefix = selectedDate.slice(0, 7);
    setMonthFoodDays(
      new Set(
        allF.filter((x: FoodLogEntry) => String(x.date || '').startsWith(prefix)).map((x: FoodLogEntry) => x.date)
      )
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
  const otherLiquidMl = liquidLogs.filter((l) => l.type === 'other').reduce((s, x) => s + x.volumeMl, 0);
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
  ).map((grp, idx) => {
    const mealName: MealType = `Öğün ${idx + 1}`;
    return {
      mealId: `meal_${idx + 1}`,
      mealName,
      rawMeal: grp.rawMeal,
      items: grp.items
    };
  });

  function openNextMealLogger() {
    const nextNum = mealGroups.length + 1;
    const name: MealType = `Öğün ${nextNum}`;
    setLoggerTarget({ mealId: `meal_${nextNum}`, mealName: name, initialMode: 'search', isSnackFlow: false });
  }

  function openSnackLogger() {
    setLoggerTarget({
      mealId: 'meal_snack',
      mealName: 'Ara Öğün / Atıştırmalık',
      initialMode: 'search',
      isSnackFlow: true
    });
  }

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
      window.setTimeout(() => setWaterWave(false), 900);
    }
    await refreshAll();
  }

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
      isLiquid: entry.isLiquid
    });
    setEditingEntry({ entry, draft, manual: false });
  }

  const aggregatedDrinks: AggregatedDrinkRow[] = (() => {
    const map = new Map<string, AggregatedDrinkRow>();
    const sorted = [...liquidLogs].sort((a, b) => b.timestamp - a.timestamp);
    for (const l of sorted) {
      const isWater = l.type === 'water' || (l.name || '').trim().toLowerCase() === 'su';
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
    return Array.from(map.values()).sort((a, b) => {
      if (a.isWater) return -1;
      if (b.isWater) return 1;
      return b.lastTimestamp - a.lastTimestamp;
    });
  })();

  function openDrinkEditor(row: AggregatedDrinkRow) {
    const vol = Math.max(1, row.totalVolumeMl || 200);
    const catalog100 = row.isWater ? { kcal: 0, protein: 0, carbs: 0, fat: 0 } : lookupDrinkPer100Ml(row.name);
    const per100ml =
      row.totalKcal > 0
        ? {
            kcal: (row.totalKcal / vol) * 100,
            protein: (row.totalProtein / vol) * 100,
            carbs: (row.totalCarbs / vol) * 100,
            fat: (row.totalFat / vol) * 100
          }
        : catalog100 || { kcal: 0, protein: 0, carbs: 0, fat: 0 };

    setEditingDrinkModal({
      row,
      name: row.name,
      unitName: row.isWater ? 'ml' : 'su bardağı',
      count: row.isWater ? vol : Math.max(1, Math.round((vol / 200) * 10) / 10),
      customMl: String(vol),
      per100ml
    });
  }

  async function fixSuspect100gLog(entry: FoodLogEntry) {
    const n = (entry.name || '').toLowerCase();
    const isCor = n.includes('cream of rice') || n.includes('rice of cream');
    const targetGrams = isCor ? 50 : 30;
    const ratio = targetGrams / 100;
    await dbService.addFoodLog({
      ...entry,
      grams: targetGrams,
      kcal: Math.round((entry.kcal || 0) * ratio),
      protein: Number(((entry.protein || 0) * ratio).toFixed(1)),
      carbs: Number(((entry.carbs || 0) * ratio).toFixed(1)),
      fat: Number(((entry.fat || 0) * ratio).toFixed(1)),
      name: `${entry.name.split(' — ')[0]} — 1 ölçek (${targetGrams} g) [tahmini]`
    });
    await refreshAll();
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
    const totalKcal7 = Math.round(foods7.reduce((s, f) => s + f.kcal, 0));
    const avgKcal7 = hasFood ? Math.round(totalKcal7 / 7) : null;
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
      {
        title: 'Kalori ve Makrolar',
        good: hasFood
          ? `Son 7 günde ortalama ${avgKcal7} kcal, P:${avgPro7}g K:${avgCarb7}g Y:${avgFat7}g.`
          : 'veri yok',
        advice: hasFood
          ? `Hedef ${targetKcal} kcal ile günlük sapmayı 200 kcal içinde tut.`
          : 'Son 7 gün için öğün kaydı gir.'
      },
      {
        title: 'Sıvı',
        good: hasLiquid ? `Ortalama günlük ${avgLiquidMl} ml sıvı.` : 'veri yok',
        advice: hasLiquid ? `Hedef ${waterGoalMl} ml için gün içine 250 ml'lik aralar ekle.` : 'Su ve içecek girişlerini kaydet.'
      },
      {
        title: 'Antrenman',
        good: hasWorkout ? `${wouts7.length} antrenman, ${workoutCal7} kcal ek yakım.` : 'veri yok',
        advice: hasWorkout ? 'Haftada en az 3 gün kademeli yüklenme koru.' : 'Antrenman seanslarını logla.'
      },
      {
        title: 'Yakılan Kalori',
        good: hasWorkout ? `7 günlük antrenman yakımı ${workoutCal7} kcal.` : 'veri yok',
        advice: 'Antrenman süre ve yoğunluklarını düzenli gir.'
      },
      {
        title: 'Kilo',
        good: weights.length > 0 ? `${weights[0]} kg -> ${weights[weights.length - 1]} kg.` : 'veri yok',
        advice: weights.length > 1 ? 'Sabah aç karnına aynı tartıda devam et.' : 'Haftalık kilo ölçümü ekle.'
      },
      {
        title: 'Yağ Oranı',
        good: fats.length > 0 ? `%${fats[fats.length - 1]} son ölçüm.` : 'veri yok',
        advice: fats.length > 0 ? 'Tek yöntemle (aynı cihaz/kaliper) kıyasla.' : 'Yağ oranı ölçümü gir.'
      },
      {
        title: 'Vücut Ölçüleri',
        good: waists.length > 0 ? `Bel: ${waists[waists.length - 1]} cm.` : 'veri yok',
        advice: waists.length > 0 ? 'Bel çevresini haftada 1 kez aynı hizada ölç.' : 'Bel/ölçü kaydı ekle.'
      }
    ];

    try {
      const apiKey = (import.meta as any).env?.VITE_GEMINI_API_KEY || '';
      if (!apiKey) {
        setAiReviewItems(fallbackItems);
        return;
      }
      const summary = {
        period: `${days[0]}..${days[6]}`,
        calorieMacros: hasFood ? { avgKcal7, avgPro7, avgCarb7, avgFat7, targetKcal } : 'veri yok',
        liquid: hasLiquid ? { avgLiquidMl, waterGoalMl } : 'veri yok',
        workout: hasWorkout ? { count: wouts7.length, workoutCal7 } : 'veri yok',
        burnedCalories: hasWorkout ? { workoutCal7 } : 'veri yok',
        weight: weights.length > 0 ? weights : 'veri yok',
        bodyFat: fats.length > 0 ? fats : 'veri yok',
        measurements: waists.length > 0 ? waists : 'veri yok'
      };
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
                    text: `Son 7 gün için tam 7 maddelik JSON dizisi döndür. Alanlar: title, good, advice. Eksik alanlarda kesinlikle "veri yok" yaz, uydurma. Başlıklar: Kalori ve Makrolar, Sıvı, Antrenman, Yakılan Kalori, Kilo, Yağ Oranı, Vücut Ölçüleri. Veri: ${JSON.stringify(summary)}`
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
      if (Array.isArray(parsed) && parsed.length === 7) setAiReviewItems(parsed);
      else setAiReviewItems(fallbackItems);
    } catch {
      setAiReviewItems(fallbackItems);
      setAiReviewError('Canlı AI yanıtı alınamadı, yerel 7 günlük özet gösteriliyor.');
    } finally {
      setAiReviewLoading(false);
    }
  }

  const [selYear, selMonth, selDay] = selectedDate.split('-');
  const daysInSelectedMonth = new Date(Number(selYear), Number(selMonth), 0).getDate();
  const firstWeekday = (new Date(Number(selYear), Number(selMonth) - 1, 1).getDay() + 6) % 7;
  const isAtToday = selectedDate >= todayStr;

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col max-w-md mx-auto overflow-x-hidden">
      <header className="pt-safe px-4 pb-3 bg-zinc-900/95 border-b border-zinc-800 sticky top-0 z-20 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setSelectedDate(addDays(selectedDate, -1, todayStr))}
            className="p-2 bg-zinc-950 rounded-2xl text-zinc-300"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => setCalendarOpen((o) => !o)}
            className="px-3 py-1.5 bg-zinc-950 border border-zinc-800 rounded-2xl text-xs font-bold text-white flex items-center gap-1.5"
          >
            <CalendarIcon className="w-4 h-4 text-emerald-400" /> {selDay}.{selMonth}.{selYear}
          </button>
          <button
            type="button"
            disabled={isAtToday}
            onClick={() => setSelectedDate(addDays(selectedDate, 1, todayStr))}
            className="p-2 bg-zinc-950 rounded-2xl text-zinc-300 disabled:opacity-30"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>

        <div className="flex items-center justify-center gap-2 text-[11px]">
          {[
            ['Bugün', todayStr],
            ['-1 gün', addDays(todayStr, -1, todayStr)],
            ['-7 gün', addDays(todayStr, -7, todayStr)],
            ['-1 ay', addMonths(todayStr, -1, todayStr)]
          ].map(([lbl, d]) => (
            <button
              key={lbl}
              type="button"
              onClick={() => setSelectedDate(d)}
              className={`px-3 py-1 rounded-xl border ${
                selectedDate === d
                  ? 'bg-emerald-400 text-black border-emerald-400 font-bold'
                  : 'bg-zinc-950 text-zinc-300 border-zinc-800'
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>

        {calendarOpen && (
          <div className="bg-zinc-950 border border-zinc-800 rounded-2xl p-3 space-y-2">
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
                      {hasWorkout && <span className="w-1.5 h-1.5 rounded-full bg-sky-400" />}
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
          <div className="bg-sky-950/95 border border-sky-400 text-sky-200 px-4 py-2 rounded-2xl text-xs font-bold shadow-lg">
            {celebrationMsg}
          </div>
        </div>
      )}

      {deletedUndo && (
        <div className="fixed bottom-24 inset-x-4 max-w-md mx-auto z-40 bg-zinc-900 border border-zinc-700 rounded-2xl px-4 py-2.5 flex items-center justify-between text-xs shadow-lg">
          <span className="text-zinc-200 truncate">
            {deletedUndo.kind === 'liquid'
              ? `"${deletedUndo.item.name}" (${deletedUndo.item.volumeMl}ml) eklendi.`
              : `"${deletedUndo.item.name}" silindi.`}
          </span>
          <button
            type="button"
            onClick={async () => {
              if (deletedUndo.kind === 'food') {
                await dbService.addFoodLog(deletedUndo.item);
              } else {
                await dbService.deleteLiquidLog(deletedUndo.item.id);
              }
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

      <main className="flex-1 p-4 pb-28 space-y-4 min-w-0">
        {tab === 'diary' && (
          <>
            {suspect100gLogs.length > 0 && (
              <div className="bg-amber-950/50 border border-amber-600/60 rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                <span className="text-amber-200">
                  <strong>{suspect100gLogs.length}</strong> eski ölçekli kayıt 100g görünüyor.
                </span>
                <button
                  type="button"
                  onClick={() => setSuspectModalOpen(true)}
                  className="px-3 py-1.5 bg-amber-400 text-black font-bold rounded-xl shrink-0"
                >
                  İncele
                </button>
              </div>
            )}

            <section className="bg-zinc-900 border border-zinc-800 rounded-3xl p-4 space-y-3">
              <CalorieHeroRing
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
                className="w-full py-2.5 px-3 bg-emerald-400/15 border border-emerald-400/50 text-emerald-300 rounded-2xl text-xs font-bold flex items-center justify-center gap-1.5 transition"
              >
                <Sparkles className="w-4 h-4" /> AI Yorumu
              </button>
            </section>

            <section className="bg-zinc-900 border border-zinc-800 rounded-3xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="relative w-12 h-14 shrink-0">
                  <div className="w-full h-full rounded-b-2xl border-2 border-sky-400/80 bg-zinc-950 overflow-hidden relative flex items-end">
                    <div
                      className={`w-full ${reduceMotion ? '' : 'transition-all duration-700'} bg-sky-400/80 ${
                        waterWave ? 'animate-pulse' : ''
                      }`}
                      style={{ height: `${bucketFillPct}%` }}
                    />
                  </div>
                </div>
                <div className="flex-1 min-w-0 text-xs space-y-0.5">
                  <div className="flex items-center gap-1.5 font-bold text-white">
                    <Droplets className="w-4 h-4 text-sky-400 shrink-0" /> Su: {(waterMl / 1000).toFixed(2)} /{' '}
                    {profile.waterGoalLiters} L
                  </div>
                  <div className="text-zinc-400">
                    Diğer sıvılar: {(otherLiquidMl / 1000).toFixed(2)} L • Toplam: {(totalLiquidMl / 1000).toFixed(2)} L
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setLoggerTarget({ mealId: 'meal_drink', mealName: 'Öğün 1', initialMode: 'drinks' })}
                  className="px-3 py-2 bg-sky-400 text-slate-950 rounded-2xl text-xs font-bold flex items-center gap-1 shrink-0"
                >
                  <Search className="w-3.5 h-3.5" /> İçecek Ara
                </button>
              </div>

              <div className="grid grid-cols-4 gap-1.5 text-xs">
                <button
                  type="button"
                  onClick={() => void addWater(200)}
                  className="py-2 bg-zinc-950 border border-sky-500/30 text-sky-300 rounded-xl font-bold"
                >
                  +200 ml
                </button>
                <button
                  type="button"
                  onClick={() => void addWater(500)}
                  className="py-2 bg-zinc-950 border border-sky-500/30 text-sky-300 rounded-xl font-bold"
                >
                  +500 ml
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCustomWaterOpen((o) => !o);
                    setRemoveWaterOpen(false);
                  }}
                  className={`py-2 rounded-xl font-bold border ${
                    customWaterOpen
                      ? 'bg-sky-400 text-slate-950 border-sky-400'
                      : 'bg-zinc-950 border-zinc-800 text-zinc-200'
                  }`}
                >
                  Özel Ekle
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRemoveWaterOpen((o) => !o);
                    setCustomWaterOpen(false);
                  }}
                  className={`py-2 rounded-xl font-bold border ${
                    removeWaterOpen
                      ? 'bg-sky-400 text-slate-950 border-sky-400'
                      : 'bg-zinc-950 border-zinc-800 text-zinc-300'
                  }`}
                >
                  Su Çıkar
                </button>
              </div>

              {customWaterOpen && (
                <div className="flex gap-2">
                  <input
                    type="number"
                    value={waterAmountInput}
                    onChange={(e) => setWaterAmountInput(e.target.value)}
                    className="flex-1 bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white"
                    placeholder="Eklenecek ml"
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
                    placeholder="Çıkarılacak ml"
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
                  <span>Bugün içtiklerim ({aggregatedDrinks.length})</span>
                  <span className="text-sky-400 flex items-center gap-0.5">
                    {drinksListOpen ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                  </span>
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
                              for (const sid of liq.sourceIds) {
                                await dbService.deleteLiquidLog(sid);
                              }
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

            {mealGroups.map((grp) => {
              const mealKcal = Math.round(grp.items.reduce((s, x) => s + x.kcal, 0));
              const summaryNames = grp.items.map((x) => x.name.split(' — ')[0]).join(', ');
              const isOpen = openMealId === grp.mealId;
              return (
                <section key={grp.mealId} className="bg-zinc-900 border border-zinc-800 rounded-3xl overflow-hidden">
                  <div className="px-4 py-3 flex items-center justify-between gap-2">
                    <button type="button" onClick={() => setOpenMealId(isOpen ? null : grp.mealId)} className="flex-1 min-w-0 text-left">
                      <div className="font-bold text-sm text-white truncate">
                        {grp.mealName} • <span className="text-emerald-400">{mealKcal} kcal</span>
                      </div>
                      <div className="text-[11px] text-zinc-400 line-clamp-2">{summaryNames}</div>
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
                        onClick={() =>
                          setLoggerTarget({
                            mealId: grp.mealId,
                            mealName: grp.rawMeal,
                            initialMode: 'search',
                            isSnackFlow: false
                          })
                        }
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

            <section className="bg-zinc-900 border border-zinc-800 rounded-3xl overflow-hidden">
              <div className="px-4 py-3 flex items-center justify-between gap-2">
                <button type="button" onClick={() => setSnacksOpen((o) => !o)} className="flex-1 min-w-0 text-left">
                  <div className="font-bold text-sm text-white truncate">
                    Ara Öğün / Atıştırmalık •{' '}
                    <span className="text-emerald-400">{Math.round(snackLogs.reduce((s, x) => s + x.kcal, 0))} kcal</span>
                  </div>
                  <div className="text-[11px] text-zinc-400 truncate">
                    {snackLogs.length > 0
                      ? snackLogs.map((x) => x.name.split(' — ')[0]).join(', ')
                      : 'Henüz atıştırmalık eklenmedi'}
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
              <span>Hareketi azalt (animasyonları kapat)</span>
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

      {suspectModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-zinc-900 border border-zinc-800 rounded-3xl p-4 w-full max-w-sm max-h-[80vh] overflow-y-auto space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-sm text-amber-300">100g Alınan Eski Kayıtlar</h3>
              <button type="button" onClick={() => setSuspectModalOpen(false)} className="p-1 bg-zinc-800 rounded-full">
                <X className="w-4 h-4" />
              </button>
            </div>
            {suspect100gLogs.map((s) => {
              const targetG = (s.name || '').toLowerCase().includes('rice') ? 50 : 30;
              return (
                <div key={s.id} className="bg-zinc-950 border border-zinc-800 rounded-2xl p-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold text-white truncate">{s.name}</div>
                    <div className="text-zinc-400">
                      {s.date} • {s.kcal} kcal
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void fixSuspect100gLog(s)}
                    className="px-3 py-1.5 bg-amber-400 text-black font-bold rounded-xl shrink-0"
                  >
                    {targetG}g Yap
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {aiReviewOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-end justify-center">
          <div className="bg-zinc-900 border-t border-zinc-800 rounded-t-3xl p-4 w-full max-w-md max-h-[82vh] overflow-y-auto space-y-3">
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
              <div className="py-8 text-center text-xs text-emerald-400">7 günlük veriler analiz ediliyor...</div>
            ) : (
              <div className="space-y-2">
                {aiReviewItems.map((it) => (
                  <div key={it.title} className="bg-zinc-950 border border-zinc-800 rounded-2xl p-3 space-y-1 text-xs">
                    <div className="font-bold text-emerald-400">{it.title}</div>
                    <div className="text-white">
                      <span className="text-zinc-400">İyi giden:</span> {it.good}
                    </div>
                    <div className="text-zinc-300">
                      <span className="text-zinc-400">Öneri:</span> {it.advice}
                    </div>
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
                <button
                  type="button"
                  onClick={() => setEditingDrinkModal(null)}
                  className="p-1.5 bg-zinc-800 rounded-xl text-zinc-200 flex items-center gap-1"
                >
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
                      onClick={() =>
                        setEditingDrinkModal({
                          ...editingDrinkModal,
                          unitName: u.name,
                          customMl: String(totalMl)
                        })
                      }
                      className={`px-2.5 py-1.5 rounded-full font-semibold flex items-center gap-1 ${
                        sel
                          ? 'bg-sky-400 text-slate-950 font-bold'
                          : 'bg-zinc-950 text-zinc-300 border border-zinc-800'
                      }`}
                    >
                      {sel && <Check className="w-3 h-3" />} {u.name}
                    </button>
                  );
                })}
              </div>

              {editingDrinkModal.unitName === 'ml' ? (
                <div>
                  <label className="text-zinc-400 block mb-1">Özel Miktar (ml)</label>
                  <input
                    type="number"
                    min="1"
                    value={editingDrinkModal.customMl}
                    onChange={(e) => setEditingDrinkModal({ ...editingDrinkModal, customMl: e.target.value })}
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-white font-bold"
                  />
                </div>
              ) : (
                <div>
                  <label className="text-zinc-400 block mb-1">Adet</label>
                  <input
                    type="number"
                    min="0.5"
                    step="0.5"
                    value={editingDrinkModal.count}
                    onChange={(e) =>
                      setEditingDrinkModal({
                        ...editingDrinkModal,
                        count: Math.max(0.5, Number(e.target.value) || 1)
                      })
                    }
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-white font-bold"
                  />
                </div>
              )}

              <div className="bg-zinc-950 rounded-xl p-2.5 flex justify-between text-sky-300 font-bold">
                <span>
                  {totalMl} ml • {calcKcal} kcal
                </span>
                <span>
                  P:{calcPro}g K:{calcCarb}g Y:{calcFat}g
                </span>
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setEditingDrinkModal(null)}
                  className="flex-1 py-2.5 bg-zinc-800 rounded-xl text-zinc-200"
                >
                  Vazgeç
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    for (const sid of editingDrinkModal.row.sourceIds) {
                      await dbService.deleteLiquidLog(sid);
                    }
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
              <button
                type="button"
                onClick={() => setEditingEntry(null)}
                className="p-1.5 bg-zinc-800 rounded-xl text-zinc-200 flex items-center gap-1 shrink-0"
              >
                <ChevronLeft className="w-4 h-4" /> Geri
              </button>
              <h3 className="font-bold text-sm text-white truncate flex-1">{editingEntry.entry.name}</h3>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-zinc-400 block mb-1">Miktar</label>
                <input
                  type="number"
                  step="0.5"
                  value={editingEntry.draft.quantity}
                  onChange={(e) =>
                    setEditingEntry({
                      ...editingEntry,
                      draft: computeBasketItem({ ...editingEntry.draft, quantity: Math.max(0, Number(e.target.value) || 0) })
                    })
                  }
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-2.5 py-2 text-white font-bold"
                />
                <div className="flex gap-1.5 mt-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setEditingEntry({
                        ...editingEntry,
                        draft: computeBasketItem({
                          ...editingEntry.draft,
                          quantity: Number((editingEntry.draft.quantity * 0.5).toFixed(2))
                        })
                      })
                    }
                    className="flex-1 py-1.5 rounded-xl bg-zinc-950 border border-zinc-800 font-bold"
                  >
                    ½ katı
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setEditingEntry({
                        ...editingEntry,
                        draft: computeBasketItem({
                          ...editingEntry.draft,
                          quantity: Number((editingEntry.draft.quantity * 2).toFixed(2))
                        })
                      })
                    }
                    className="flex-1 py-1.5 rounded-xl bg-zinc-950 border border-zinc-800 font-bold"
                  >
                    2 katı
                  </button>
                </div>
              </div>
              <div>
                <label className="text-zinc-400 block mb-1">Ölçü</label>
                <select
                  value={editingEntry.draft.unitName}
                  onChange={(e) =>
                    setEditingEntry({
                      ...editingEntry,
                      draft: computeBasketItem({ ...editingEntry.draft, unitName: e.target.value })
                    })
                  }
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-2.5 py-2 text-white font-bold"
                >
                  {editingEntry.draft.units.map((u) => (
                    <option key={u.name} value={u.name}>
                      {u.name} ({u.gramsOrMl}g)
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="bg-zinc-950 rounded-xl p-2.5 flex justify-between text-emerald-400 font-bold">
              <span>{editingEntry.draft.kcal} kcal</span>
              <span>
                P:{editingEntry.draft.protein}g K:{editingEntry.draft.carbs}g Y:{editingEntry.draft.fat}g
              </span>
            </div>
            <button
              type="button"
              onClick={() => setEditingEntry({ ...editingEntry, manual: !editingEntry.manual })}
              className="w-full py-2 rounded-xl bg-zinc-950 border border-zinc-800 text-zinc-200 font-semibold"
            >
              Değerleri elle düzelt
            </button>
            {editingEntry.manual && (
              <div className="grid grid-cols-4 gap-1.5">
                {(['kcal', 'protein', 'carbs', 'fat'] as const).map((k) => (
                  <input
                    key={k}
                    type="number"
                    value={editingEntry.draft[k]}
                    onChange={(e) =>
                      setEditingEntry({
                        ...editingEntry,
                        draft: { ...editingEntry.draft, [k]: Number(e.target.value) || 0 }
                      })
                    }
                    className="bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1.5 text-white text-center"
                  />
                ))}
              </div>
            )}
            <div className="flex gap-2">
              <button type="button" onClick={() => setEditingEntry(null)} className="flex-1 py-2.5 bg-zinc-800 rounded-xl">
                Vazgeç
              </button>
              <button
                type="button"
                onClick={async () => {
                  const d = editingEntry.draft;
                  await dbService.addFoodLog({
                    ...editingEntry.entry,
                    grams: d.grams,
                    volumeMl: d.isLiquid ? d.grams : editingEntry.entry.volumeMl,
                    kcal: d.kcal,
                    protein: d.protein,
                    carbs: d.carbs,
                    fat: d.fat
                  });
                  setEditingEntry(null);
                  await refreshAll();
                }}
                className="flex-1 py-2.5 bg-emerald-400 text-black font-bold rounded-xl flex items-center justify-center gap-1"
              >
                <Check className="w-4 h-4" /> Kaydet
              </button>
            </div>
          </div>
        </div>
      )}

      {movingEntry && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-zinc-900 border border-zinc-800 rounded-3xl p-4 w-full max-w-sm space-y-3 text-xs">
            <h3 className="font-bold text-sm text-white">Ürünü Başka Öğüne Taşı</h3>
            <select
              value={targetMealId}
              onChange={(e) => {
                const g = mealGroups.find((x) => x.mealId === e.target.value);
                setTargetMealId(e.target.value);
                if (g) setTargetMealName(g.rawMeal);
              }}
              className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-white"
            >
              {mealGroups.map((g) => (
                <option key={g.mealId} value={g.mealId}>
                  {g.mealName}
                </option>
              ))}
              <option value="meal_snack">Ara Öğün / Atıştırmalık</option>
            </select>
            <div className="flex gap-2">
              <button type="button" onClick={() => setMovingEntry(null)} className="flex-1 py-2.5 bg-zinc-800 rounded-xl">
                Vazgeç
              </button>
              <button
                type="button"
                onClick={async () => {
                  const nextMeal = targetMealId === 'meal_snack' ? 'Ara Öğün / Atıştırmalık' : targetMealName;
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
          <div
            className="bg-zinc-900 border border-zinc-800 rounded-3xl p-3 w-full max-w-xs grid grid-cols-3 gap-2 text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => {
                setPlusMenuOpen(false);
                openNextMealLogger();
              }}
              className="py-3 bg-zinc-950 hover:border-emerald-400 border border-zinc-800 rounded-2xl flex flex-col items-center gap-1 font-bold text-emerald-400"
            >
              <Utensils className="w-4 h-4" /> Yemek
            </button>
            <button
              type="button"
              onClick={() => {
                setPlusMenuOpen(false);
                setLoggerTarget({ mealId: 'meal_drink', mealName: 'Öğün 1', initialMode: 'drinks' });
              }}
              className="py-3 bg-zinc-950 hover:border-sky-400 border border-zinc-800 rounded-2xl flex flex-col items-center gap-1 font-bold text-sky-400"
            >
              <Droplets className="w-4 h-4" /> İçecek
            </button>
            <button
              type="button"
              onClick={() => {
                setPlusMenuOpen(false);
                openSnackLogger();
              }}
              className="py-3 bg-zinc-950 hover:border-amber-400 border border-zinc-800 rounded-2xl flex flex-col items-center gap-1 font-bold text-amber-400"
            >
              <Cookie className="w-4 h-4" /> Atıştırmalık
            </button>
          </div>
        </div>
      )}

      <nav className="fixed bottom-0 inset-x-0 max-w-md mx-auto bg-zinc-900/95 backdrop-blur border-t border-zinc-800 pb-safe pt-2 px-3 z-30">
        <div className="grid grid-cols-5 items-center gap-1">
          <button
            type="button"
            onClick={() => setTab('diary')}
            className={`flex flex-col items-center py-1 rounded-xl ${tab === 'diary' ? 'text-emerald-400' : 'text-zinc-500'}`}
          >
            <Utensils className="w-5 h-5" />
            <span className="text-[11px] font-semibold mt-1">Bugün</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('workout')}
            className={`flex flex-col items-center py-1 rounded-xl ${tab === 'workout' ? 'text-emerald-400' : 'text-zinc-500'}`}
          >
            <Dumbbell className="w-5 h-5" />
            <span className="text-[11px] font-semibold mt-1">Antrenman</span>
          </button>
          <div className="flex justify-center">
            <button
              type="button"
              onClick={() => setPlusMenuOpen((o) => !o)}
              aria-label="Ekle"
              className="-mt-6 w-14 h-14 rounded-full bg-emerald-400 text-black flex items-center justify-center shadow-lg"
            >
              <Plus className="w-7 h-7 stroke-[2.6]" />
            </button>
          </div>
          <button
            type="button"
            onClick={() => setTab('progress')}
            className={`flex flex-col items-center py-1 rounded-xl ${tab === 'progress' ? 'text-emerald-400' : 'text-zinc-500'}`}
          >
            <TrendingUp className="w-5 h-5" />
            <span className="text-[11px] font-semibold mt-1">İlerleme</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('settings')}
            className={`flex flex-col items-center py-1 rounded-xl ${tab === 'settings' ? 'text-emerald-400' : 'text-zinc-500'}`}
          >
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
          isSnackFlow={loggerTarget.isSnackFlow}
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