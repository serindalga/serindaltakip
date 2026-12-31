import React, { useState, useEffect } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  Droplets,
  CupSoda,
  Utensils,
  Dumbbell,
  TrendingUp,
  Settings,
  Copy,
  Trash2,
  BookmarkPlus,
  Edit3,
  Check,
  Search,
  Sparkles,
  X
} from 'lucide-react';
import { UserProfile, FoodLogEntry, LiquidLogEntry, WorkoutEntry, MealType } from './types';
import { dbService, DEFAULT_PROFILE } from './services/db';
import {
  calculateTdeeStats,
  searchFoodDatabase,
  callAiApi,
  getPortionPresetsForFood
} from './services/apiClient';
import { FoodLogger } from './components/FoodLogger';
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

function calculateBaseTdee(p: UserProfile): number {
  const w = p.weightKg || 0;
  const h = p.heightCm || 0;
  const a = p.age || 0;
  if (!w || !h || !a) return 0;
  const bmr =
    p.gender === 'male'
      ? 10 * w + 6.25 * h - 5 * a + 5
      : 10 * w + 6.25 * h - 5 * a - 161;
  const mult: Record<UserProfile['activityLevel'], number> = {
    sedentary: 1.2,
    light: 1.375,
    moderate: 1.55,
    active: 1.725,
    very_active: 1.9
  };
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

export default function App() {
  const todayStr = formatDate(new Date());
  const [selectedDate, setSelectedDate] = useState<string>(todayStr);
  const [tab, setTab] = useState<'diary' | 'workout' | 'progress' | 'settings'>('diary');

  const [profile, setProfile] = useState<UserProfile>(DEFAULT_PROFILE);
  const [foodLogs, setFoodLogs] = useState<FoodLogEntry[]>([]);
  const [liquidLogs, setLiquidLogs] = useState<LiquidLogEntry[]>([]);
  const [workouts, setWorkouts] = useState<WorkoutEntry[]>([]);

  const [loggerMeal, setLoggerMeal] = useState<MealType | null>(null);
  const [editingEntry, setEditingEntry] = useState<FoodLogEntry | null>(null);

  const [liquidAdjustMl, setLiquidAdjustMl] = useState('250');
  const [showDrinkPanel, setShowDrinkPanel] = useState(false);
  const [drinkQuery, setDrinkQuery] = useState('');
  const [drinkMatches, setDrinkMatches] = useState<any[]>([]);
  const [drinkName, setDrinkName] = useState('');
  const [drinkMl, setDrinkMl] = useState('250');
  const [drinkKcal, setDrinkKcal] = useState('0');
  const [drinkProtein, setDrinkProtein] = useState('0');
  const [drinkCarbs, setDrinkCarbs] = useState('0');
  const [drinkFat, setDrinkFat] = useState('0');
  const [drinkLoading, setDrinkLoading] = useState(false);

  useEffect(() => {
    void refreshAll();
  }, [selectedDate]);

  async function refreshAll() {
    const [prof, foods, liquids, wouts] = await Promise.all([
      dbService.getProfile(),
      dbService.getFoodLogsByDate(selectedDate),
      dbService.getLiquidLogsByDate(selectedDate),
      dbService.getWorkoutsByDate(selectedDate)
    ]);
    setProfile(prof);
    setFoodLogs(foods);
    setLiquidLogs(liquids);
    setWorkouts(wouts);
  }

  const consumedKcal = Math.round(foodLogs.reduce((s, x) => s + x.kcal, 0));
  const consumedProtein = Math.round(foodLogs.reduce((s, x) => s + x.protein, 0) * 10) / 10;
  const consumedCarbs = Math.round(foodLogs.reduce((s, x) => s + x.carbs, 0) * 10) / 10;
  const consumedFat = Math.round(foodLogs.reduce((s, x) => s + x.fat, 0) * 10) / 10;

  const baseTdee = calculateBaseTdee(profile);
  const workoutKcal = Math.round(workouts.reduce((s, w) => s + w.estimatedCalories, 0));
  const totalBurnedKcal = baseTdee + workoutKcal;
  const netDiffKcal = consumedKcal - totalBurnedKcal;

  const stats = calculateTdeeStats(profile);
  const targetKcal = profile.customCalorieTarget || totalBurnedKcal;
  const remainingKcal = targetKcal - consumedKcal;

  const waterMl = liquidLogs.filter((l) => l.type === 'water').reduce((s, x) => s + x.volumeMl, 0);
  const otherLiquidMl = liquidLogs.filter((l) => l.type === 'other').reduce((s, x) => s + x.volumeMl, 0);
  const waterGoalMl = Math.max(500, (profile.waterGoalLiters || 3) * 1000);
  const bucketFillPct = Math.min(100, Math.round((waterMl / waterGoalMl) * 100));
  const isOverflowing = waterMl > waterGoalMl;

  const dateLabel =
    selectedDate === todayStr ? 'Bugün' : selectedDate > todayStr ? 'İleri Tarih' : 'Geçmiş Gün';

  function openNextMealLogger() {
    const existing = new Set(foodLogs.map((f) => f.meal));
    const next =
      ['Öğün 1', 'Öğün 2', 'Öğün 3', 'Öğün 4', 'Öğün 5'].find((m) => !existing.has(m)) ||
      `Öğün ${existing.size + 1}`;
    setLoggerMeal(next);
  }

  async function addWater(ml: number) {
    if (!ml) return;
    await dbService.addLiquidLog({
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
    });
    await refreshAll();
  }

  async function subtractWater(ml: number) {
    const amount = Math.abs(ml);
    const latest = liquidLogs
      .filter((l) => l.type === 'water' && l.volumeMl > 0)
      .sort((a, b) => b.timestamp - a.timestamp)[0];
    if (!latest) return;
    await dbService.adjustLiquidVolume(latest.id, -amount);
    await refreshAll();
  }

  async function searchDrinkCatalog() {
    setDrinkLoading(true);
    try {
      const list = await searchFoodDatabase({
        query: drinkQuery.trim() || undefined,
        onlyLiquids: true
      });
      setDrinkMatches(list);
    } finally {
      setDrinkLoading(false);
    }
  }

  async function estimateDrinkWithAi() {
    const q = drinkName.trim() || drinkQuery.trim();
    if (!q) return;
    setDrinkLoading(true);
    try {
      const res = await callAiApi(
        { action: 'analyze_food', text: `${q} ${drinkMl || 250}ml` },
        { timeoutMs: 18000, maxRetries: 0 }
      );
      const first = res.items?.[0];
      if (first) {
        setDrinkName(first.name || q);
        setDrinkMl(String(first.volumeMl || first.grams || 250));
        setDrinkKcal(String(Math.round(first.kcal || 0)));
        setDrinkProtein(String(first.protein || 0));
        setDrinkCarbs(String(first.carbs || 0));
        setDrinkFat(String(first.fat || 0));
      }
    } finally {
      setDrinkLoading(false);
    }
  }

  async function saveDrinkEntry(e: React.FormEvent) {
    e.preventDefault();
    if (!drinkName.trim()) return;
    await dbService.addLiquidLog({
      id: crypto.randomUUID(),
      date: selectedDate,
      type: 'other',
      name: drinkName.trim(),
      volumeMl: Math.max(1, Number(drinkMl) || 250),
      kcal: Math.max(0, Number(drinkKcal) || 0),
      protein: Math.max(0, Number(drinkProtein) || 0),
      carbs: Math.max(0, Number(drinkCarbs) || 0),
      fat: Math.max(0, Number(drinkFat) || 0),
      source: 'Veritabanı',
      timestamp: Date.now()
    });
    setDrinkName('');
    setDrinkKcal('0');
    setShowDrinkPanel(false);
    await refreshAll();
  }

  const [selYear, selMonth, selDay] = selectedDate.split('-');
  function updateDateParts(y: string, m: string, d: string) {
    const daysInMonth = new Date(Number(y), Number(m), 0).getDate();
    const safeDay = String(Math.min(Number(d), daysInMonth)).padStart(2, '0');
    setSelectedDate(`${y}-${m}-${safeDay}`);
  }

  const activeMeals: MealType[] = Array.from(new Set(foodLogs.map((f) => f.meal)));

  return (
    <div className="min-h-screen bg-bg text-zinc-100 flex flex-col max-w-md mx-auto overflow-x-hidden">
      <header className="pt-safe px-4 pb-3 bg-card border-b border-border sticky top-0 z-20 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setSelectedDate(addDays(selectedDate, -1))}
            className="p-2.5 bg-zinc-900 rounded-2xl text-zinc-300 shrink-0"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <div className="flex items-center gap-1.5 min-w-0">
            <select
              value={selDay}
              onChange={(e) => updateDateParts(selYear, selMonth, e.target.value)}
              className="bg-zinc-900 border border-zinc-700 rounded-xl px-2 py-1.5 text-xs font-bold text-white"
            >
              {Array.from({ length: 31 }, (_, i) => String(i + 1).padStart(2, '0')).map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
            <select
              value={selMonth}
              onChange={(e) => updateDateParts(selYear, e.target.value, selDay)}
              className="bg-zinc-900 border border-zinc-700 rounded-xl px-2 py-1.5 text-xs font-bold text-white"
            >
              {['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'].map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
            <select
              value={selYear}
              onChange={(e) => updateDateParts(e.target.value, selMonth, selDay)}
              className="bg-zinc-900 border border-zinc-700 rounded-xl px-2 py-1.5 text-xs font-bold text-white"
            >
              {['2024', '2025', '2026', '2027'].map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            onClick={() => setSelectedDate(addDays(selectedDate, 1))}
            className="p-2.5 bg-zinc-900 rounded-2xl text-zinc-300 shrink-0"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>
        <div className="flex items-center justify-between text-[11px]">
          <span className="text-accent font-semibold">{dateLabel}</span>
          <div className="flex gap-1">
            {[
              ['Bugün', todayStr],
              ['Dün', addDays(todayStr, -1)],
              ['-7g', addDays(todayStr, -7)]
            ].map(([label, d]) => (
              <button
                key={label}
                type="button"
                onClick={() => setSelectedDate(d)}
                className={`px-2.5 py-1 rounded-lg border ${
                  selectedDate === d
                    ? 'bg-accent text-black border-accent font-bold'
                    : 'bg-zinc-900 text-zinc-400 border-zinc-800'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </header>

      <main className="flex-1 p-4 pb-28 space-y-4 min-w-0">
        {tab === 'diary' && (
          <>
            <section className="bg-gradient-to-br from-card to-zinc-900 border border-border rounded-3xl p-4 space-y-4 shadow-lg">
              <div className="flex items-center justify-between">
                <h1 className="text-sm font-bold text-white">Günün Özeti</h1>
                <span className="text-[11px] text-zinc-400">
                  Net fark: {netDiffKcal > 0 ? `+${netDiffKcal}` : netDiffKcal} kcal
                </span>
              </div>

              <div className="grid grid-cols-4 gap-1.5 text-center">
                <div className="bg-zinc-950/80 border border-zinc-800 rounded-2xl p-2">
                  <div className="text-sm font-extrabold text-white">{targetKcal}</div>
                  <div className="text-[10px] text-zinc-400">Hedef</div>
                </div>
                <div className="bg-zinc-950/80 border border-zinc-800 rounded-2xl p-2">
                  <div className="text-sm font-extrabold text-emerald-400">{consumedKcal}</div>
                  <div className="text-[10px] text-zinc-400">Alınan</div>
                </div>
                <div className="bg-zinc-950/80 border border-zinc-800 rounded-2xl p-2">
                  <div className="text-sm font-extrabold text-amber-400">{totalBurnedKcal}</div>
                  <div className="text-[10px] text-zinc-400">Yakılan</div>
                </div>
                <div className="bg-zinc-950/80 border border-zinc-800 rounded-2xl p-2">
                  <div
                    className={`text-sm font-extrabold ${
                      remainingKcal >= 0 ? 'text-accent' : 'text-rose-400'
                    }`}
                  >
                    {remainingKcal}
                  </div>
                  <div className="text-[10px] text-zinc-400">Kalan</div>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5 text-[11px]">
                <div>
                  <span className="text-blue-400 font-semibold block truncate">
                    Protein {consumedProtein}/{stats.proteinGrams}g
                  </span>
                  <div className="h-2 bg-zinc-950 rounded-full overflow-hidden mt-1">
                    <div
                      className="h-full bg-blue-500 rounded-full"
                      style={{
                        width: `${Math.min(100, (consumedProtein / (stats.proteinGrams || 1)) * 100)}%`
                      }}
                    />
                  </div>
                </div>
                <div>
                  <span className="text-amber-400 font-semibold block truncate">
                    Karb {consumedCarbs}/{stats.carbsGrams}g
                  </span>
                  <div className="h-2 bg-zinc-950 rounded-full overflow-hidden mt-1">
                    <div
                      className="h-full bg-amber-500 rounded-full"
                      style={{
                        width: `${Math.min(100, (consumedCarbs / (stats.carbsGrams || 1)) * 100)}%`
                      }}
                    />
                  </div>
                </div>
                <div>
                  <span className="text-rose-400 font-semibold block truncate">
                    Yağ {consumedFat}/{stats.fatGrams}g
                  </span>
                  <div className="h-2 bg-zinc-950 rounded-full overflow-hidden mt-1">
                    <div
                      className="h-full bg-rose-500 rounded-full"
                      style={{
                        width: `${Math.min(100, (consumedFat / (stats.fatGrams || 1)) * 100)}%`
                      }}
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={openNextMealLogger}
                  className="py-3 bg-gradient-to-r from-emerald-400 to-teal-300 text-black font-extrabold rounded-2xl text-xs flex items-center justify-center gap-1.5 shadow-md"
                >
                  <Plus className="w-4 h-4" /> Öğün Ekle
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const count = await dbService.copyYesterdayFood(
                      addDays(selectedDate, -1),
                      selectedDate
                    );
                    if (count === 0) alert('Dün için kayıtlı yemek bulunamadı.');
                    else await refreshAll();
                  }}
                  className="py-3 text-xs text-zinc-100 bg-zinc-900/90 border border-zinc-700 hover:border-accent rounded-2xl flex items-center justify-center gap-1.5 font-semibold"
                >
                  <Copy className="w-3.5 h-3.5 text-accent" /> Dünü Kopyala
                </button>
              </div>
            </section>

            <section className="bg-card border border-border rounded-3xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="relative w-14 h-16 shrink-0">
                  {isOverflowing && (
                    <span className="absolute -top-1.5 right-1 w-2.5 h-4 rounded-full bg-cyan-300 animate-bounce" />
                  )}
                  <div className="w-full h-full rounded-b-xl border-2 border-sky-400/70 bg-zinc-950 overflow-hidden relative flex items-end">
                    <div
                      className={`w-full transition-all duration-500 ${
                        isOverflowing ? 'bg-cyan-400/85' : 'bg-sky-500/75'
                      }`}
                      style={{ height: `${bucketFillPct}%` }}
                    />
                  </div>
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <Droplets className="w-4 h-4 text-sky-400 shrink-0" />
                    <span className="text-sm font-bold text-white truncate">
                      {(waterMl / 1000).toFixed(2)} / {profile.waterGoalLiters} L Su
                    </span>
                  </div>
                  <div className="text-[11px] text-zinc-400 truncate">
                    Diğer Sıvılar: {(otherLiquidMl / 1000).toFixed(2)} L • %{bucketFillPct}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowDrinkPanel(!showDrinkPanel)}
                  className="text-xs bg-zinc-900 border border-zinc-700 text-zinc-200 px-3 py-2.5 rounded-2xl flex items-center gap-1 shrink-0"
                >
                  <CupSoda className="w-3.5 h-3.5 text-amber-400" /> İçecek
                </button>
              </div>

              <div className="flex gap-1.5">
                <input
                  type="number"
                  value={liquidAdjustMl}
                  onChange={(e) => setLiquidAdjustMl(e.target.value)}
                  className="w-24 bg-zinc-900 border border-zinc-700 rounded-xl px-2.5 py-2.5 text-xs text-white text-center font-bold"
                  placeholder="ml"
                />
                <button
                  type="button"
                  onClick={() => void addWater(Math.max(1, Number(liquidAdjustMl) || 100))}
                  className="flex-1 py-2.5 bg-sky-500/20 border border-sky-500/60 text-sky-300 rounded-xl text-xs font-bold"
                >
                  + Ekle
                </button>
                <button
                  type="button"
                  onClick={() => void subtractWater(Math.max(1, Number(liquidAdjustMl) || 100))}
                  className="flex-1 py-2.5 bg-rose-500/20 border border-rose-500/60 text-rose-300 rounded-xl text-xs font-bold"
                >
                  - Çıkar
                </button>
              </div>

              {showDrinkPanel && (
                <div className="bg-zinc-900 p-3 rounded-2xl space-y-2.5 border border-zinc-700 text-xs">
                  <div className="flex justify-between items-center">
                    <span className="font-bold text-white">İçecek Ara / AI / Ekle</span>
                    <button
                      type="button"
                      onClick={() => setShowDrinkPanel(false)}
                      className="text-zinc-400"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      placeholder="Ayran, kefir, süt, kola..."
                      value={drinkQuery}
                      onChange={(e) => setDrinkQuery(e.target.value)}
                      className="flex-1 bg-zinc-950 border border-zinc-700 rounded-xl px-2.5 py-2 text-white min-w-0"
                    />
                    <button
                      type="button"
                      onClick={() => void searchDrinkCatalog()}
                      className="px-2.5 bg-zinc-800 text-white rounded-xl flex items-center gap-1 shrink-0"
                    >
                      <Search className="w-3.5 h-3.5" /> Bul
                    </button>
                    <button
                      type="button"
                      disabled={drinkLoading}
                      onClick={() => void estimateDrinkWithAi()}
                      className="px-2.5 bg-accent text-black font-bold rounded-xl flex items-center gap-1 shrink-0"
                    >
                      <Sparkles className="w-3.5 h-3.5" /> AI
                    </button>
                  </div>

                  <div className="flex gap-1.5 overflow-x-auto pb-1">
                    {[
                      ['Bardak 200ml', 200],
                      ['Kutu 330ml', 330],
                      ['Şişe 500ml', 500]
                    ].map(([lbl, vol]) => (
                      <button
                        key={lbl as string}
                        type="button"
                        onClick={() => setDrinkMl(String(vol))}
                        className="px-2.5 py-1 rounded-lg bg-zinc-950 border border-zinc-700 text-[10px] text-accent whitespace-nowrap"
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>

                  {drinkMatches.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {drinkMatches.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => {
                            const vol = m.defaultVolumeMl || 250;
                            setDrinkName(m.name);
                            setDrinkMl(String(vol));
                            setDrinkKcal(String(Math.round((m.per100g.kcal * vol) / 100)));
                            setDrinkProtein(
                              String(Number(((m.per100g.protein * vol) / 100).toFixed(1)))
                            );
                            setDrinkCarbs(
                              String(Number(((m.per100g.carbs * vol) / 100).toFixed(1)))
                            );
                            setDrinkFat(String(Number(((m.per100g.fat * vol) / 100).toFixed(1))));
                          }}
                          className="px-2.5 py-1 rounded-xl bg-zinc-800 text-zinc-200 text-[11px] border border-zinc-700"
                        >
                          {m.name}
                        </button>
                      ))}
                    </div>
                  )}

                  <form onSubmit={(e) => void saveDrinkEntry(e)} className="space-y-2">
                    <input
                      type="text"
                      placeholder="İçecek adı"
                      value={drinkName}
                      onChange={(e) => setDrinkName(e.target.value)}
                      className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-2.5 py-2 text-white"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <span className="text-[10px] text-zinc-400 block">Miktar (ml)</span>
                        <input
                          type="number"
                          value={drinkMl}
                          onChange={(e) => setDrinkMl(e.target.value)}
                          className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-2.5 py-1.5 text-white"
                        />
                      </div>
                      <div>
                        <span className="text-[10px] text-emerald-400 block">Kalori (kcal)</span>
                        <input
                          type="number"
                          value={drinkKcal}
                          onChange={(e) => setDrinkKcal(e.target.value)}
                          className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-2.5 py-1.5 text-white"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <span className="text-[10px] text-blue-400 block">Protein (g)</span>
                        <input
                          type="number"
                          step="0.1"
                          value={drinkProtein}
                          onChange={(e) => setDrinkProtein(e.target.value)}
                          className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-2.5 py-1.5 text-white"
                        />
                      </div>
                      <div>
                        <span className="text-[10px] text-amber-400 block">Karb (g)</span>
                        <input
                          type="number"
                          step="0.1"
                          value={drinkCarbs}
                          onChange={(e) => setDrinkCarbs(e.target.value)}
                          className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-2.5 py-1.5 text-white"
                        />
                      </div>
                      <div>
                        <span className="text-[10px] text-rose-400 block">Yağ (g)</span>
                        <input
                          type="number"
                          step="0.1"
                          value={drinkFat}
                          onChange={(e) => setDrinkFat(e.target.value)}
                          className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-2.5 py-1.5 text-white"
                        />
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setShowDrinkPanel(false)}
                        className="flex-1 py-2.5 bg-zinc-800 text-zinc-300 rounded-xl font-semibold"
                      >
                        Kapat
                      </button>
                      <button
                        type="submit"
                        className="flex-[2] py-2.5 bg-accent text-black font-bold rounded-xl"
                      >
                        Kaydet
                      </button>
                    </div>
                  </form>
                </div>
              )}
            </section>

            {activeMeals.map((mealName) => {
              const items = foodLogs.filter((f) => f.meal === mealName);
              const mealKcal = Math.round(items.reduce((s, x) => s + x.kcal, 0));
              const mealP = Math.round(items.reduce((s, x) => s + x.protein, 0) * 10) / 10;
              const mealC = Math.round(items.reduce((s, x) => s + x.carbs, 0) * 10) / 10;
              const mealF = Math.round(items.reduce((s, x) => s + x.fat, 0) * 10) / 10;
              return (
                <section
                  key={mealName}
                  className="bg-card border border-border rounded-3xl overflow-hidden"
                >
                  <div className="px-4 py-3 bg-zinc-900/70 border-b border-border flex justify-between items-start gap-2">
                    <div className="min-w-0 flex items-center gap-2.5">
                      <span className="text-xl shrink-0">{getMealEmoji(mealName)}</span>
                      <div className="min-w-0">
                        <h3 className="font-bold text-sm text-white truncate">{mealName}</h3>
                        <div className="text-xs text-emerald-400 font-semibold truncate">
                          {mealKcal} kcal • P:{mealP}g K:{mealC}g Y:{mealF}g
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={async () => {
                          const title = prompt(`${mealName} hangi isimle kaydedilsin?`, mealName);
                          if (!title) return;
                          await dbService.saveMealTemplate({
                            id: crypto.randomUUID(),
                            name: title,
                            items: items.map(({ id, date, meal, timestamp, ...rest }) => rest)
                          });
                        }}
                        className="p-2 bg-zinc-800 text-zinc-300 rounded-xl"
                      >
                        <BookmarkPlus className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setLoggerMeal(mealName)}
                        className="px-3 py-2 bg-accent text-black font-bold rounded-xl text-xs flex items-center gap-1"
                      >
                        <Plus className="w-3.5 h-3.5" /> Ekle
                      </button>
                    </div>
                  </div>
                  <div className="divide-y divide-zinc-800/70">
                    {items.map((item) => (
                      <div key={item.id} className="p-3 flex justify-between items-center gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="font-medium text-sm text-white truncate">{item.name}</div>
                          <div className="text-xs text-zinc-400 truncate">
                            {item.grams}
                            {item.isLiquid ? 'ml' : 'g'} •{' '}
                            <strong className="text-emerald-400">{item.kcal} kcal</strong> (P:
                            {item.protein}g K:{item.carbs}g Y:{item.fat}g)
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => setEditingEntry(item)}
                            className="p-2 text-zinc-400 hover:text-accent"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await dbService.deleteFoodLog(item.id);
                              await refreshAll();
                            }}
                            className="p-2 text-zinc-500 hover:text-red-400"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              );
            })}
          </>
        )}

        {tab === 'workout' && (
          <WorkoutLogger
            date={selectedDate}
            userWeightKg={profile.weightKg}
            workouts={workouts}
            onChanged={() => void refreshAll()}
          />
        )}
        {tab === 'progress' && (
          <ProgressView date={selectedDate} onProfileWeightUpdated={() => void refreshAll()} />
        )}
        {tab === 'settings' && (
          <SettingsView profile={profile} tdee={baseTdee} onUpdated={() => void refreshAll()} />
        )}
      </main>

      {editingEntry && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-3xl p-4 w-full max-w-sm space-y-3">
            <h3 className="font-bold text-sm text-white truncate">{editingEntry.name} — Düzenle</h3>
            <div className="flex gap-1.5 overflow-x-auto pb-1">
              {getPortionPresetsForFood(editingEntry.name, editingEntry.isLiquid).map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => {
                    const ratio = editingEntry.grams > 0 ? p.amount / editingEntry.grams : 1;
                    setEditingEntry({
                      ...editingEntry,
                      grams: p.amount,
                      kcal: Math.round(editingEntry.kcal * ratio),
                      protein: Number((editingEntry.protein * ratio).toFixed(1)),
                      carbs: Number((editingEntry.carbs * ratio).toFixed(1)),
                      fat: Number((editingEntry.fat * ratio).toFixed(1))
                    });
                  }}
                  className="px-2.5 py-1 rounded-lg bg-zinc-900 border border-zinc-700 text-[10px] text-accent whitespace-nowrap"
                >
                  {p.label}
                </button>
              ))}
            </div>
            <div className="flex gap-1.5">
              {[0.5, 1.5, 2].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    const nextG = Math.max(1, Math.round(editingEntry.grams * m));
                    const ratio = editingEntry.grams > 0 ? nextG / editingEntry.grams : 1;
                    setEditingEntry({
                      ...editingEntry,
                      grams: nextG,
                      kcal: Math.round(editingEntry.kcal * ratio),
                      protein: Number((editingEntry.protein * ratio).toFixed(1)),
                      carbs: Number((editingEntry.carbs * ratio).toFixed(1)),
                      fat: Number((editingEntry.fat * ratio).toFixed(1))
                    });
                  }}
                  className="px-3 py-1.5 rounded-xl bg-zinc-950 border border-emerald-700/60 text-[11px] text-emerald-300 font-bold"
                >
                  {m}x
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div>
                <label className="text-zinc-400 block mb-1">Gramaj / ml</label>
                <input
                  type="number"
                  value={editingEntry.grams}
                  onChange={(e) => {
                    const nextG = Math.max(0, Number(e.target.value) || 0);
                    const ratio = editingEntry.grams > 0 ? nextG / editingEntry.grams : 1;
                    setEditingEntry({
                      ...editingEntry,
                      grams: nextG,
                      kcal: Math.round(editingEntry.kcal * ratio),
                      protein: Number((editingEntry.protein * ratio).toFixed(1)),
                      carbs: Number((editingEntry.carbs * ratio).toFixed(1)),
                      fat: Number((editingEntry.fat * ratio).toFixed(1))
                    });
                  }}
                  className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-2.5 py-2 text-white font-bold"
                />
              </div>
              <div>
                <label className="text-zinc-400 block mb-1">Kcal</label>
                <input
                  type="number"
                  value={editingEntry.kcal}
                  onChange={(e) =>
                    setEditingEntry({ ...editingEntry, kcal: Number(e.target.value) || 0 })
                  }
                  className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-2.5 py-2 text-emerald-400 font-bold"
                />
              </div>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setEditingEntry(null)}
                className="flex-1 py-2.5 bg-zinc-800 text-zinc-300 rounded-xl text-xs font-semibold"
              >
                İptal
              </button>
              <button
                type="button"
                onClick={async () => {
                  await dbService.addFoodLog(editingEntry);
                  setEditingEntry(null);
                  await refreshAll();
                }}
                className="flex-1 py-2.5 bg-accent text-black rounded-xl text-xs font-bold flex items-center justify-center gap-1"
              >
                <Check className="w-4 h-4" /> Kaydet
              </button>
            </div>
          </div>
        </div>
      )}

      <nav className="fixed bottom-0 inset-x-0 max-w-md mx-auto bg-card/95 backdrop-blur border-t border-border pb-safe pt-2 px-3 z-30">
        <div className="grid grid-cols-5 items-center gap-1">
          <button
            type="button"
            onClick={() => setTab('diary')}
            className={`flex flex-col items-center py-1 rounded-xl ${
              tab === 'diary' ? 'text-accent' : 'text-zinc-500'
            }`}
          >
            <Utensils className="w-5 h-5" />
            <span className="text-[11px] font-semibold mt-1">Bugün</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('workout')}
            className={`flex flex-col items-center py-1 rounded-xl ${
              tab === 'workout' ? 'text-accent' : 'text-zinc-500'
            }`}
          >
            <Dumbbell className="w-5 h-5" />
            <span className="text-[11px] font-semibold mt-1">Antrenman</span>
          </button>
          <div className="flex justify-center">
            <button
              type="button"
              onClick={openNextMealLogger}
              aria-label="Öğün Ekle"
              className="-mt-6 w-14 h-14 rounded-full bg-gradient-to-r from-emerald-400 to-teal-300 text-black flex items-center justify-center shadow-lg shadow-emerald-500/25 active:scale-95"
            >
              <Plus className="w-7 h-7 stroke-[2.6]" />
            </button>
          </div>
          <button
            type="button"
            onClick={() => setTab('progress')}
            className={`flex flex-col items-center py-1 rounded-xl ${
              tab === 'progress' ? 'text-accent' : 'text-zinc-500'
            }`}
          >
            <TrendingUp className="w-5 h-5" />
            <span className="text-[11px] font-semibold mt-1">İlerleme</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('settings')}
            className={`flex flex-col items-center py-1 rounded-xl ${
              tab === 'settings' ? 'text-accent' : 'text-zinc-500'
            }`}
          >
            <Settings className="w-5 h-5" />
            <span className="text-[11px] font-semibold mt-1">Profil</span>
          </button>
        </div>
      </nav>

      {loggerMeal && (
        <FoodLogger
          date={selectedDate}
          initialMeal={loggerMeal}
          onClose={() => setLoggerMeal(null)}
          onSaved={() => void refreshAll()}
        />
      )}
    </div>
  );
}