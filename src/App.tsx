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
  Minus,
  Edit3,
  Check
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

  const [loggerMeal, setLoggerMeal] = useState<MealType | null>(null);
  const [editingEntry, setEditingEntry] = useState<FoodLogEntry | null>(null);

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
  const otherLiquidMl = liquidLogs.filter((l) => l.type === 'other').reduce((s, x) => s + x.volumeMl, 0);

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

  async function addOtherDrink(e: React.FormEvent) {
    e.preventDefault();
    if (!drinkName.trim()) return;
    await dbService.addLiquidLog({
      id: crypto.randomUUID(),
      date: selectedDate,
      type: 'other',
      name: drinkName.trim(),
      volumeMl: Math.max(1, Number(drinkMl) || 200),
      kcal: Math.max(0, Number(drinkKcal) || 0),
      protein: Math.max(0, Number(drinkProtein) || 0),
      carbs: Math.max(0, Number(drinkCarbs) || 0),
      fat: Math.max(0, Number(drinkFat) || 0),
      source: 'AI Tahmini',
      timestamp: Date.now()
    });
    setDrinkName('');
    setDrinkKcal('0');
    setDrinkProtein('0');
    setDrinkCarbs('0');
    setDrinkFat('0');
    setShowOtherDrinkForm(false);
    await refreshAll();
  }

  async function handleCopyYesterday() {
    const count = await dbService.copyYesterdayFood(addDays(selectedDate, -1), selectedDate);
    if (count === 0) alert('Dün için kayıtlı yemek bulunamadı.');
    else await refreshAll();
  }

  async function saveMealAsTemplate(mealName: MealType, items: FoodLogEntry[]) {
    if (items.length === 0) return;
    const title = prompt(`${mealName} hangi isimle kaydedilsin?`, `${mealName} Menüm`);
    if (!title) return;
    await dbService.saveMealTemplate({
      id: crypto.randomUUID(),
      name: title,
      items: items.map(({ id, date, meal, timestamp, ...rest }) => rest)
    });
    alert('Öğün kaydedildi.');
  }

  async function saveEditedEntry() {
    if (!editingEntry) return;
    await dbService.addFoodLog(editingEntry);
    setEditingEntry(null);
    await refreshAll();
  }

  function addNewMealPrompt() {
    const existing = new Set(foodLogs.map((f) => f.meal));
    const nextDefault =
      ['Öğün 1', 'Öğün 2', 'Öğün 3', 'Öğün 4', 'Öğün 5', 'Öğün 6', 'Öğün 7', 'Öğün 8'].find(
        (m) => !existing.has(m)
      ) || `Öğün ${existing.size + 1}`;
    setLoggerMeal(nextDefault);
  }

  // Boş kutular görünmez: yalnızca kaydı olan öğünler listelenir
  const activeMeals: MealType[] = Array.from(new Set(foodLogs.map((f) => f.meal)));

  return (
    <div className="min-h-screen bg-bg text-zinc-100 flex flex-col max-w-md mx-auto">
      <header className="pt-safe px-4 pb-3 bg-card border-b border-border sticky top-0 z-20 flex items-center justify-between">
        <button
          type="button"
          onClick={() => setSelectedDate(addDays(selectedDate, -1))}
          className="p-2 bg-zinc-900 rounded-xl text-zinc-300"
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
            {selectedDate === formatDate(new Date()) ? 'Bugün' : 'Geçmiş / Plan'}
          </div>
        </div>
        <button
          type="button"
          onClick={() => setSelectedDate(addDays(selectedDate, 1))}
          className="p-2 bg-zinc-900 rounded-xl text-zinc-300"
        >
          <ChevronRight className="w-5 h-5" />
        </button>
      </header>

      <main className="flex-1 p-4 pb-24 space-y-4">
        {tab === 'diary' && (
          <>
            <section className="bg-card border border-border rounded-2xl p-4 space-y-4">
              <div className="grid grid-cols-3 text-center items-center">
                <div>
                  <div className="text-lg font-extrabold text-white">{consumedKcal}</div>
                  <div className="text-[11px] text-zinc-400">Alınan</div>
                </div>
                <div className="border-x border-zinc-800 px-2">
                  <div className={`text-2xl font-black ${remainingKcal >= 0 ? 'text-accent' : 'text-rose-400'}`}>
                    {remainingKcal}
                  </div>
                  <div className="text-[11px] text-zinc-400">Kalan Kcal</div>
                </div>
                <div>
                  <div className="text-lg font-extrabold text-amber-400">{totalBurnedKcal}</div>
                  <div className="text-[10px] text-zinc-400">
                    Harcama ({baseTdee}+{workoutKcal})
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5 text-[11px]">
                <div>
                  <span className="text-blue-400 font-semibold block">
                    Protein {consumedProtein}/{stats.proteinGrams}g
                  </span>
                  <div className="h-2 bg-zinc-900 rounded-full overflow-hidden mt-1">
                    <div
                      className="h-full bg-blue-500"
                      style={{ width: `${Math.min(100, (consumedProtein / (stats.proteinGrams || 1)) * 100)}%` }}
                    />
                  </div>
                </div>
                <div>
                  <span className="text-amber-400 font-semibold block">
                    Karb {consumedCarbs}/{stats.carbsGrams}g
                  </span>
                  <div className="h-2 bg-zinc-900 rounded-full overflow-hidden mt-1">
                    <div
                      className="h-full bg-amber-500"
                      style={{ width: `${Math.min(100, (consumedCarbs / (stats.carbsGrams || 1)) * 100)}%` }}
                    />
                  </div>
                </div>
                <div>
                  <span className="text-rose-400 font-semibold block">
                    Yağ {consumedFat}/{stats.fatGrams}g
                  </span>
                  <div className="h-2 bg-zinc-900 rounded-full overflow-hidden mt-1">
                    <div
                      className="h-full bg-rose-500"
                      style={{ width: `${Math.min(100, (consumedFat / (stats.fatGrams || 1)) * 100)}%` }}
                    />
                  </div>
                </div>
              </div>

              <div className="flex justify-between items-center gap-2">
                <button
                  type="button"
                  onClick={addNewMealPrompt}
                  className="flex-1 py-2.5 bg-accent text-black font-bold rounded-xl text-xs flex items-center justify-center gap-1.5"
                >
                  <Plus className="w-4 h-4" /> Öğün Ekle
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyYesterday()}
                  className="px-3 py-2.5 text-xs text-zinc-300 bg-zinc-900 border border-zinc-700 rounded-xl flex items-center gap-1.5"
                >
                  <Copy className="w-3.5 h-3.5 text-accent" /> Dünü Kopyala
                </button>
              </div>
            </section>

            {/* Sıvı Takibi */}
            <section className="bg-card border border-border rounded-2xl p-4 space-y-3">
              <div className="flex justify-between items-center">
                <div className="flex items-center gap-2">
                  <Droplets className="w-5 h-5 text-sky-400" />
                  <div>
                    <div className="text-sm font-bold text-white">
                      Su: {(waterMl / 1000).toFixed(2)} / {profile.waterGoalLiters} L
                    </div>
                    <div className="text-[11px] text-zinc-400">
                      Diğer Sıvılar: {(otherLiquidMl / 1000).toFixed(2)} L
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
                    className="py-2 bg-sky-950/60 border border-sky-800/60 text-sky-300 rounded-xl text-xs font-bold"
                  >
                    +{ml}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => void subtractWater(50)}
                  className="py-2 bg-rose-950/60 border border-rose-800/60 text-rose-300 rounded-xl text-xs font-bold flex items-center justify-center gap-0.5"
                >
                  <Minus className="w-3 h-3" /> 50
                </button>
                <button
                  type="button"
                  onClick={() => void subtractWater(100)}
                  className="py-2 bg-rose-950/60 border border-rose-800/60 text-rose-300 rounded-xl text-xs font-bold flex items-center justify-center gap-0.5"
                >
                  <Minus className="w-3 h-3" /> 100
                </button>
              </div>

              <div className="flex gap-2">
                <input
                  type="number"
                  value={customWaterMl}
                  onChange={(e) => setCustomWaterMl(e.target.value)}
                  className="flex-1 bg-zinc-900 border border-zinc-700 rounded-xl px-3 py-1.5 text-xs text-white"
                />
                <button
                  type="button"
                  onClick={() => void addWater(Math.max(1, Number(customWaterMl) || 50))}
                  className="px-3 py-1.5 bg-sky-500 text-black font-bold rounded-xl text-xs"
                >
                  + ml
                </button>
                <button
                  type="button"
                  onClick={() => void subtractWater(Math.max(1, Number(customWaterMl) || 50))}
                  className="px-3 py-1.5 bg-zinc-800 text-rose-300 border border-zinc-700 font-bold rounded-xl text-xs"
                >
                  - ml
                </button>
              </div>

              {showOtherDrinkForm && (
                <form onSubmit={(e) => void addOtherDrink(e)} className="bg-zinc-900 p-3 rounded-xl space-y-2">
                  <input
                    type="text"
                    placeholder="İçecek adı"
                    value={drinkName}
                    onChange={(e) => setDrinkName(e.target.value)}
                    className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-2.5 py-2 text-xs text-white"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="number"
                      placeholder="ml"
                      value={drinkMl}
                      onChange={(e) => setDrinkMl(e.target.value)}
                      className="bg-zinc-950 border border-zinc-700 rounded-lg px-2.5 py-2 text-xs text-white"
                    />
                    <input
                      type="number"
                      placeholder="kcal"
                      value={drinkKcal}
                      onChange={(e) => setDrinkKcal(e.target.value)}
                      className="bg-zinc-950 border border-zinc-700 rounded-lg px-2.5 py-2 text-xs text-white"
                    />
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <input
                      type="number"
                      step="0.1"
                      placeholder="P"
                      value={drinkProtein}
                      onChange={(e) => setDrinkProtein(e.target.value)}
                      className="bg-zinc-950 border border-zinc-700 rounded-lg px-2 py-1.5 text-xs text-white"
                    />
                    <input
                      type="number"
                      step="0.1"
                      placeholder="K"
                      value={drinkCarbs}
                      onChange={(e) => setDrinkCarbs(e.target.value)}
                      className="bg-zinc-950 border border-zinc-700 rounded-lg px-2 py-1.5 text-xs text-white"
                    />
                    <input
                      type="number"
                      step="0.1"
                      placeholder="Y"
                      value={drinkFat}
                      onChange={(e) => setDrinkFat(e.target.value)}
                      className="bg-zinc-950 border border-zinc-700 rounded-lg px-2 py-1.5 text-xs text-white"
                    />
                  </div>
                  <button type="submit" className="w-full py-2 bg-accent text-black font-bold rounded-lg text-xs">
                    Sıvıyı Kaydet
                  </button>
                </form>
              )}

              {liquidLogs.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {liquidLogs.map((l) => (
                    <span
                      key={l.id}
                      className="inline-flex items-center gap-1.5 text-[11px] bg-zinc-900 border border-zinc-800 px-2.5 py-1 rounded-full text-zinc-300"
                    >
                      {l.name} ({l.volumeMl}ml{l.kcal > 0 ? ` • ${l.kcal} kcal` : ''})
                      <button
                        type="button"
                        onClick={async () => {
                          await dbService.adjustLiquidVolume(l.id, -50);
                          await refreshAll();
                        }}
                        className="text-amber-400 font-bold"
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

            {/* Ön İzleme Kartlı Öğünler (Yalnızca Eklenen Öğünler) */}
            {activeMeals.map((mealName) => {
              const items = foodLogs.filter((f) => f.meal === mealName);
              const mealKcal = Math.round(items.reduce((s, x) => s + x.kcal, 0));
              const mealP = Math.round(items.reduce((s, x) => s + x.protein, 0) * 10) / 10;
              const mealC = Math.round(items.reduce((s, x) => s + x.carbs, 0) * 10) / 10;
              const mealF = Math.round(items.reduce((s, x) => s + x.fat, 0) * 10) / 10;

              return (
                <section key={mealName} className="bg-card border border-border rounded-2xl overflow-hidden">
                  <div className="px-4 py-3 bg-zinc-900/60 border-b border-border flex justify-between items-start gap-2">
                    <div className="min-w-0">
                      <h3 className="font-bold text-sm text-white">{mealName}</h3>
                      <div className="text-xs text-emerald-400 font-semibold">
                        {mealKcal} kcal • P:{mealP}g K:{mealC}g Y:{mealF}g
                      </div>
                      <div className="text-[11px] text-zinc-400 truncate mt-0.5">
                        {items.map((i) => `${i.name} (${i.grams}g)`).join(', ')}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void saveMealAsTemplate(mealName, items)}
                        className="p-2 bg-zinc-800 text-zinc-300 rounded-xl"
                      >
                        <BookmarkPlus className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setLoggerMeal(mealName)}
                        className="px-2.5 py-1.5 bg-accent text-black font-bold rounded-xl text-xs flex items-center gap-1"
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
                          <div className="text-xs text-zinc-400">
                            {item.grams}g • <strong className="text-emerald-400">{item.kcal} kcal</strong> (P:{item.protein}g K:{item.carbs}g Y:{item.fat}g)
                          </div>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setEditingEntry(item)}
                            className="p-1.5 text-zinc-400 hover:text-accent"
                            title="Düzenle"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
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
                      </div>
                    ))}
                  </div>
                </section>
              );
            })}
          </>
        )}

        {tab === 'workout' && (
          <WorkoutLogger date={selectedDate} userWeightKg={profile.weightKg} workouts={workouts} onChanged={() => void refreshAll()} />
        )}
        {tab === 'progress' && <ProgressView date={selectedDate} onProfileWeightUpdated={() => void refreshAll()} />}
        {tab === 'settings' && <SettingsView profile={profile} tdee={baseTdee} onUpdated={() => void refreshAll()} />}
      </main>

      {/* Kayıtlı Öğün Gramaj/Makro Düzenleme Modalı */}
      {editingEntry && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-2xl p-4 w-full max-w-sm space-y-3">
            <h3 className="font-bold text-sm text-white">Kaydı Düzenle</h3>
            <input
              type="text"
              value={editingEntry.name}
              onChange={(e) => setEditingEntry({ ...editingEntry, name: e.target.value })}
              className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-3 py-2 text-sm text-white"
            />
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div>
                <label className="text-zinc-400 block mb-1">Gram / ml</label>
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
                  className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-2.5 py-2 text-white font-bold"
                />
              </div>
              <div>
                <label className="text-zinc-400 block mb-1">Kcal</label>
                <input
                  type="number"
                  value={editingEntry.kcal}
                  onChange={(e) => setEditingEntry({ ...editingEntry, kcal: Number(e.target.value) || 0 })}
                  className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-2.5 py-2 text-emerald-400 font-bold"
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
                onClick={() => void saveEditedEntry()}
                className="flex-1 py-2.5 bg-accent text-black rounded-xl text-xs font-bold flex items-center justify-center gap-1"
              >
                <Check className="w-4 h-4" /> Kaydet
              </button>
            </div>
          </div>
        </div>
      )}

      <nav className="fixed bottom-0 inset-x-0 max-w-md mx-auto bg-card/95 backdrop-blur border-t border-border pb-safe pt-2 px-4 z-30">
        <div className="grid grid-cols-4 gap-1">
          {[
            ['diary', 'Günlük', Utensils],
            ['workout', 'Spor', Dumbbell],
            ['progress', 'Gelişim', TrendingUp],
            ['settings', 'Ayarlar', Settings]
          ].map(([id, label, Icon]: any) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`flex flex-col items-center py-1 rounded-xl ${
                tab === id ? 'text-accent' : 'text-zinc-500'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[11px] font-semibold mt-1">{label}</span>
            </button>
          ))}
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