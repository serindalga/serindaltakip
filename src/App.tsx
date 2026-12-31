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
  Minus
} from 'lucide-react';
import {
  UserProfile,
  FoodLogEntry,
  LiquidLogEntry,
  WorkoutEntry,
  MealType,
  DEFAULT_MEAL_OPTIONS
} from './types';
import { dbService, DEFAULT_PROFILE } from './services/db';
import { calculateTdeeStats } from './services/apiClient';
import { FoodLogger } from './components/FoodLogger';
import { WorkoutLogger } from './components/WorkoutLogger';
import { ProgressView } from './components/ProgressView';
import { SettingsView } from './components/SettingsView';

function formatDate(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function addDays(dateStr: string, delta: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + delta);
  return formatDate(dt);
}

// Mifflin-St Jeor BMR + Günlük Aktivite (Spor kalorisi hariç taban harcama)
function calculateBaseTdee(p: UserProfile): number {
  const bmr =
    p.gender === 'male'
      ? 10 * p.weightKg + 6.25 * p.heightCm - 5 * p.age + 5
      : 10 * p.weightKg + 6.25 * p.heightCm - 5 * p.age - 161;

  const mult: Record<UserProfile['activityLevel'], number> = {
    sedentary: 1.2,
    light: 1.35,
    moderate: 1.5,
    active: 1.65,
    very_active: 1.8
  };
  return Math.round(bmr * (mult[p.activityLevel] || 1.35));
}

export default function App() {
  const [selectedDate, setSelectedDate] = useState<string>(() => formatDate(new Date()));
  const [tab, setTab] = useState<'diary' | 'workout' | 'progress' | 'settings'>('diary');

  const [profile, setProfile] = useState<UserProfile>(DEFAULT_PROFILE);
  const [foodLogs, setFoodLogs] = useState<FoodLogEntry[]>([]);
  const [liquidLogs, setLiquidLogs] = useState<LiquidLogEntry[]>([]);
  const [workouts, setWorkouts] = useState<WorkoutEntry[]>([]);

  // Yemek Ekleme Modalı
  const [loggerMeal, setLoggerMeal] = useState<MealType | null>(null);
  const [extraMeals, setExtraMeals] = useState<string[]>([]);

  // Su dışı içecek & serbest ml formu
  const [showOtherDrinkForm, setShowOtherDrinkForm] = useState(false);
  const [drinkName, setDrinkName] = useState('');
  const [drinkMl, setDrinkMl] = useState('250');
  const [drinkKcal, setDrinkKcal] = useState('0');
  const [drinkProtein, setDrinkProtein] = useState('0');
  const [drinkCarbs, setDrinkCarbs] = useState('0');
  const [drinkFat, setDrinkFat] = useState('0');
  const [customWaterMl, setCustomWaterMl] = useState('50');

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

  // Hesaplamalar (İki kez sayım önlenmiştir)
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

  const targetProtein =
    profile.customCalorieTarget && profile.customCalorieTarget > 0
      ? stats.proteinGrams
      : Math.round((targetKcal * (profile.macroRatios.proteinPct / 100)) / 4);
  const targetCarbs =
    profile.customCalorieTarget && profile.customCalorieTarget > 0
      ? stats.carbsGrams
      : Math.round((targetKcal * (profile.macroRatios.carbsPct / 100)) / 4);
  const targetFat =
    profile.customCalorieTarget && profile.customCalorieTarget > 0
      ? stats.fatGrams
      : Math.round((targetKcal * (profile.macroRatios.fatPct / 100)) / 9);

  // Sıvı Takibi
  const waterMl = liquidLogs
    .filter((l) => l.type === 'water')
    .reduce((s, x) => s + x.volumeMl, 0);
  const otherLiquidMl = liquidLogs
    .filter((l) => l.type === 'other')
    .reduce((s, x) => s + x.volumeMl, 0);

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
    if (!amount) return;
    const waterEntries = liquidLogs
      .filter((l) => l.type === 'water' && l.volumeMl > 0)
      .sort((a, b) => b.timestamp - a.timestamp);
    if (waterEntries.length === 0) return;

    const latest = waterEntries[0];
    await dbService.adjustLiquidVolume(latest.id, -amount);
    await refreshAll();
  }

  async function addOtherDrink(e: React.FormEvent) {
    e.preventDefault();
    if (!drinkName.trim()) return;
    const vol = Math.max(1, Number(drinkMl) || 200);
    const kcal = Math.max(0, Number(drinkKcal) || 0);
    const protein = Math.max(0, Number(drinkProtein) || 0);
    const carbs = Math.max(0, Number(drinkCarbs) || 0);
    const fat = Math.max(0, Number(drinkFat) || 0);

    await dbService.addLiquidLog({
      id: crypto.randomUUID(),
      date: selectedDate,
      type: 'other',
      name: drinkName.trim(),
      volumeMl: vol,
      kcal,
      protein,
      carbs,
      fat,
      source: 'AI Tahmini',
      timestamp: Date.now()
    });
    setDrinkName('');
    setDrinkMl('250');
    setDrinkKcal('0');
    setDrinkProtein('0');
    setDrinkCarbs('0');
    setDrinkFat('0');
    setShowOtherDrinkForm(false);
    await refreshAll();
  }

  async function handleCopyYesterday() {
    const yesterday = addDays(selectedDate, -1);
    const count = await dbService.copyYesterdayFood(yesterday, selectedDate);
    if (count === 0) {
      alert('Dün için kayıtlı yemek bulunamadı.');
    } else {
      await refreshAll();
    }
  }

  async function saveMealAsTemplate(mealName: MealType, items: FoodLogEntry[]) {
    if (items.length === 0) return;
    const title = prompt(`${mealName} öğünü hangi isimle kaydedilsin?`, `${mealName} Menüm`);
    if (!title) return;
    await dbService.saveMealTemplate({
      id: crypto.randomUUID(),
      name: title,
      items: items.map(({ id, date, meal, timestamp, ...rest }) => rest)
    });
    alert('Öğün kaydedildi! "Kayıtlı" sekmesinden tek dokunuşla ekleyebilirsin.');
  }

  function addNextMealSection() {
    const existing = new Set<string>([
      ...DEFAULT_MEAL_OPTIONS,
      ...extraMeals,
      ...foodLogs.map((f) => f.meal)
    ]);
    for (let i = 1; i <= 16; i++) {
      const candidate = `Öğün ${i}`;
      if (!existing.has(candidate)) {
        setExtraMeals((prev) => [...prev, candidate]);
        setLoggerMeal(candidate);
        return;
      }
    }
  }

  const meals: MealType[] = Array.from(
    new Set<string>([
      ...DEFAULT_MEAL_OPTIONS,
      ...extraMeals,
      ...foodLogs.map((f) => f.meal)
    ])
  );

  return (
    <div className="min-h-screen bg-bg text-zinc-100 flex flex-col max-w-md mx-auto">
      {/* Üst Tarih Çubuğu */}
      <header className="pt-safe px-4 pb-3 bg-card border-b border-border sticky top-0 z-20 flex items-center justify-between">
        <button
          type="button"
          onClick={() => setSelectedDate(addDays(selectedDate, -1))}
          className="p-2 bg-zinc-900 rounded-xl text-zinc-300 active:scale-95"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>

        <div className="text-center">
          <input
            type="date"
            value={selectedDate}
            onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
            className="bg-transparent font-bold text-white text-sm text-center outline-none"
          />
          <div className="text-[11px] text-zinc-400">
            {selectedDate === formatDate(new Date()) ? 'Bugün' : 'Geçmiş / Planlanan Gün'}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setSelectedDate(addDays(selectedDate, 1))}
          className="p-2 bg-zinc-900 rounded-xl text-zinc-300 active:scale-95"
        >
          <ChevronRight className="w-5 h-5" />
        </button>
      </header>

      {/* Ana İçerik Alanı */}
      <main className="flex-1 p-4 pb-24 space-y-4">
        {tab === 'diary' && (
          <>
            {/* Günlük Kalori & Makro Özeti */}
            <section className="bg-card border border-border rounded-2xl p-4 space-y-4">
              <div className="grid grid-cols-3 text-center items-center">
                <div>
                  <div className="text-lg font-extrabold text-white">{consumedKcal}</div>
                  <div className="text-[11px] text-zinc-400">Alınan</div>
                </div>
                <div className="border-x border-zinc-800 px-2">
                  <div
                    className={`text-2xl font-black ${
                      remainingKcal >= 0 ? 'text-accent' : 'text-rose-400'
                    }`}
                  >
                    {remainingKcal}
                  </div>
                  <div className="text-[11px] text-zinc-400">
                    {remainingKcal >= 0 ? 'Kalan Kcal' : 'Aşılan Kcal'}
                  </div>
                </div>
                <div>
                  <div className="text-lg font-extrabold text-amber-400">{totalBurnedKcal}</div>
                  <div className="text-[10px] text-zinc-400">
                    Harcama ({baseTdee}+{workoutKcal})
                  </div>
                </div>
              </div>

              {/* Makro Barları */}
              <div className="grid grid-cols-3 gap-2.5 pt-1">
                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-blue-400 font-semibold">Protein</span>
                    <span className="text-zinc-300">
                      {consumedProtein}/{targetProtein}g
                    </span>
                  </div>
                  <div className="h-2 bg-zinc-900 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-blue-500 rounded-full"
                      style={{
                        width: `${Math.min(100, (consumedProtein / (targetProtein || 1)) * 100)}%`
                      }}
                    />
                  </div>
                </div>
                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-amber-400 font-semibold">Karb</span>
                    <span className="text-zinc-300">
                      {consumedCarbs}/{targetCarbs}g
                    </span>
                  </div>
                  <div className="h-2 bg-zinc-900 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-amber-500 rounded-full"
                      style={{
                        width: `${Math.min(100, (consumedCarbs / (targetCarbs || 1)) * 100)}%`
                      }}
                    />
                  </div>
                </div>
                <div>
                  <div className="flex justify-between text-[11px] mb-1">
                    <span className="text-rose-400 font-semibold">Yağ</span>
                    <span className="text-zinc-300">
                      {consumedFat}/{targetFat}g
                    </span>
                  </div>
                  <div className="h-2 bg-zinc-900 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-rose-500 rounded-full"
                      style={{
                        width: `${Math.min(100, (consumedFat / (targetFat || 1)) * 100)}%`
                      }}
                    />
                  </div>
                </div>
              </div>

              {/* Dünü Kopyala & Yeni Öğün Ekle */}
              <div className="flex justify-between items-center pt-1 gap-2">
                <button
                  type="button"
                  onClick={addNextMealSection}
                  className="text-xs text-accent bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 px-3 py-1.5 rounded-lg flex items-center gap-1.5 font-semibold"
                >
                  <Plus className="w-3.5 h-3.5" /> Yeni Öğün Ekle
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyYesterday()}
                  className="text-xs text-zinc-300 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 px-3 py-1.5 rounded-lg flex items-center gap-1.5"
                >
                  <Copy className="w-3.5 h-3.5 text-accent" /> Dünü Kopyala
                </button>
              </div>
            </section>

            {/* Ayrı Sıvı Takibi Bölümü */}
            <section className="bg-card border border-border rounded-2xl p-4 space-y-3">
              <div className="flex justify-between items-center">
                <div className="flex items-center gap-2">
                  <Droplets className="w-5 h-5 text-sky-400" />
                  <div>
                    <div className="text-sm font-bold text-white">
                      Su: {(waterMl / 1000).toFixed(2)} / {profile.waterGoalLiters} L
                    </div>
                    <div className="text-[11px] text-zinc-400">
                      Su Dışı Sıvılar: {(otherLiquidMl / 1000).toFixed(2)} L (Öğünlerle senkronlu)
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowOtherDrinkForm(!showOtherDrinkForm)}
                  className="text-xs bg-zinc-900 border border-zinc-700 text-zinc-200 px-2.5 py-1.5 rounded-lg flex items-center gap-1"
                >
                  <CupSoda className="w-3.5 h-3.5 text-amber-400" /> İçecek Ekle
                </button>
              </div>

              <div className="grid grid-cols-5 gap-1.5">
                {[200, 330, 500].map((ml) => (
                  <button
                    key={ml}
                    type="button"
                    onClick={() => void addWater(ml)}
                    className="py-2 bg-sky-950/60 hover:bg-sky-900/60 border border-sky-800/60 text-sky-300 rounded-xl text-xs font-bold"
                  >
                    +{ml}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => void subtractWater(50)}
                  className="py-2 bg-rose-950/60 hover:bg-rose-900/60 border border-rose-800/60 text-rose-300 rounded-xl text-xs font-bold flex items-center justify-center gap-0.5"
                >
                  <Minus className="w-3 h-3" /> 50
                </button>
                <button
                  type="button"
                  onClick={() => void subtractWater(100)}
                  className="py-2 bg-rose-950/60 hover:bg-rose-900/60 border border-rose-800/60 text-rose-300 rounded-xl text-xs font-bold flex items-center justify-center gap-0.5"
                >
                  <Minus className="w-3 h-3" /> 100
                </button>
              </div>

              {/* Serbest ml Su Ekle / Eksilt */}
              <div className="flex gap-2 items-center">
                <input
                  type="number"
                  value={customWaterMl}
                  onChange={(e) => setCustomWaterMl(e.target.value)}
                  placeholder="ml (örn. 50)"
                  className="flex-1 bg-zinc-900 border border-zinc-700 rounded-xl px-3 py-1.5 text-xs text-white outline-none focus:border-sky-400"
                />
                <button
                  type="button"
                  onClick={() => void addWater(Math.max(1, Number(customWaterMl) || 50))}
                  className="px-3 py-1.5 bg-sky-500 text-black font-bold rounded-xl text-xs"
                >
                  + ml Ekle
                </button>
                <button
                  type="button"
                  onClick={() => void subtractWater(Math.max(1, Number(customWaterMl) || 50))}
                  className="px-3 py-1.5 bg-zinc-800 text-rose-300 border border-zinc-700 font-bold rounded-xl text-xs"
                >
                  - ml Azalt
                </button>
              </div>

              {showOtherDrinkForm && (
                <form
                  onSubmit={(e) => void addOtherDrink(e)}
                  className="bg-zinc-900 p-3 rounded-xl space-y-2 border border-zinc-800"
                >
                  <input
                    type="text"
                    placeholder="İçecek adı (ör. Laktozsuz Süt, Ayran, Latte)"
                    value={drinkName}
                    onChange={(e) => setDrinkName(e.target.value)}
                    className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-2.5 py-2 text-xs text-white"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="number"
                      placeholder="Miktar (ml)"
                      value={drinkMl}
                      onChange={(e) => setDrinkMl(e.target.value)}
                      className="bg-zinc-950 border border-zinc-700 rounded-lg px-2.5 py-2 text-xs text-white"
                    />
                    <input
                      type="number"
                      placeholder="Kalori (kcal)"
                      value={drinkKcal}
                      onChange={(e) => setDrinkKcal(e.target.value)}
                      className="bg-zinc-950 border border-zinc-700 rounded-lg px-2.5 py-2 text-xs text-white"
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <input
                      type="number"
                      step="0.1"
                      placeholder="Protein (g)"
                      value={drinkProtein}
                      onChange={(e) => setDrinkProtein(e.target.value)}
                      className="bg-zinc-950 border border-zinc-700 rounded-lg px-2 py-1.5 text-xs text-white"
                    />
                    <input
                      type="number"
                      step="0.1"
                      placeholder="Karb (g)"
                      value={drinkCarbs}
                      onChange={(e) => setDrinkCarbs(e.target.value)}
                      className="bg-zinc-950 border border-zinc-700 rounded-lg px-2 py-1.5 text-xs text-white"
                    />
                    <input
                      type="number"
                      step="0.1"
                      placeholder="Yağ (g)"
                      value={drinkFat}
                      onChange={(e) => setDrinkFat(e.target.value)}
                      className="bg-zinc-950 border border-zinc-700 rounded-lg px-2 py-1.5 text-xs text-white"
                    />
                  </div>
                  <button
                    type="submit"
                    className="w-full py-2 bg-accent text-black font-bold rounded-lg text-xs"
                  >
                    Sıvıyı Kaydet
                  </button>
                </form>
              )}

              {liquidLogs.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {liquidLogs.map((l) => (
                    <span
                      key={l.id}
                      className="inline-flex items-center gap-1.5 text-[11px] bg-zinc-900 border border-zinc-800 px-2.5 py-1 rounded-full text-zinc-300"
                    >
                      {l.name} ({l.volumeMl}ml
                      {l.kcal > 0 ? ` • ${l.kcal} kcal P:${l.protein}g` : ''})
                      <button
                        type="button"
                        onClick={async () => {
                          await dbService.adjustLiquidVolume(l.id, -50);
                          await refreshAll();
                        }}
                        title="50ml azalt"
                        className="text-amber-400 hover:text-amber-300 font-bold"
                      >
                        -50
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await dbService.deleteLiquidLog(l.id);
                          await refreshAll();
                        }}
                        className="text-zinc-500 hover:text-red-400"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </section>

            {/* Esnek Öğün Listesi (3 öğün zorunluluğu yok) */}
            {meals.map((mealName) => {
              const items = foodLogs.filter((f) => f.meal === mealName);
              const mealKcal = Math.round(items.reduce((s, x) => s + x.kcal, 0));

              return (
                <section
                  key={mealName}
                  className="bg-card border border-border rounded-2xl overflow-hidden"
                >
                  <div className="px-4 py-3 bg-zinc-900/60 border-b border-border flex justify-between items-center">
                    <div>
                      <h3 className="font-bold text-sm text-white">{mealName}</h3>
                      <span className="text-xs text-zinc-400">{mealKcal} kcal</span>
                    </div>
                    <div className="flex items-center gap-2">
                      {items.length > 0 && (
                        <button
                          type="button"
                          onClick={() => void saveMealAsTemplate(mealName, items)}
                          title="Bu öğünü şablon olarak kaydet"
                          className="p-2 bg-zinc-800 text-zinc-300 rounded-xl"
                        >
                          <BookmarkPlus className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setLoggerMeal(mealName)}
                        className="px-3 py-1.5 bg-accent text-black font-bold rounded-xl text-xs flex items-center gap-1"
                      >
                        <Plus className="w-4 h-4" /> Ekle
                      </button>
                    </div>
                  </div>

                  {items.length > 0 && (
                    <div className="divide-y divide-zinc-800/70">
                      {items.map((item) => (
                        <div key={item.id} className="p-3.5 flex justify-between items-center gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="font-medium text-sm text-white truncate">
                                {item.name}
                              </span>
                              {item.cookingState === 'raw' && (
                                <span className="text-[9px] px-1.5 py-0.5 rounded bg-amber-950 text-amber-300 shrink-0">
                                  Çiğ
                                </span>
                              )}
                              {item.cookingState === 'cooked' && (
                                <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-950 text-emerald-300 shrink-0">
                                  Pişmiş
                                </span>
                              )}
                              <span className="text-[9px] px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400 shrink-0">
                                {item.source}
                              </span>
                            </div>
                            <div className="text-xs text-zinc-400 mt-0.5">
                              {item.grams}g •{' '}
                              <strong className="text-emerald-400">{item.kcal} kcal</strong> (P:
                              {item.protein}g K:{item.carbs}g Y:{item.fat}g)
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={async () => {
                              await dbService.deleteFoodLog(item.id);
                              await refreshAll();
                            }}
                            className="p-1.5 text-zinc-500 hover:text-red-400"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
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

      {/* Alt Navigasyon Çubuğu */}
      <nav className="fixed bottom-0 inset-x-0 max-w-md mx-auto bg-card/95 backdrop-blur border-t border-border pb-safe pt-2 px-4 z-30">
        <div className="grid grid-cols-4 gap-1">
          <button
            type="button"
            onClick={() => setTab('diary')}
            className={`flex flex-col items-center py-1 rounded-xl ${
              tab === 'diary' ? 'text-accent' : 'text-zinc-500'
            }`}
          >
            <Utensils className="w-5 h-5" />
            <span className="text-[11px] font-semibold mt-1">Günlük</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('workout')}
            className={`flex flex-col items-center py-1 rounded-xl ${
              tab === 'workout' ? 'text-accent' : 'text-zinc-500'
            }`}
          >
            <Dumbbell className="w-5 h-5" />
            <span className="text-[11px] font-semibold mt-1">Spor</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('progress')}
            className={`flex flex-col items-center py-1 rounded-xl ${
              tab === 'progress' ? 'text-accent' : 'text-zinc-500'
            }`}
          >
            <TrendingUp className="w-5 h-5" />
            <span className="text-[11px] font-semibold mt-1">Gelişim</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('settings')}
            className={`flex flex-col items-center py-1 rounded-xl ${
              tab === 'settings' ? 'text-accent' : 'text-zinc-500'
            }`}
          >
            <Settings className="w-5 h-5" />
            <span className="text-[11px] font-semibold mt-1">Ayarlar</span>
          </button>
        </div>
      </nav>

      {/* Tam Ekran Besin Ekleme Modalı */}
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