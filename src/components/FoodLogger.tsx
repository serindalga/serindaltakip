import React, { useState, useEffect, useRef } from 'react';
import {
  Search,
  Sparkles,
  Camera,
  Mic,
  Square,
  Plus,
  Check,
  X,
  Tag,
  Bookmark,
  History,
  Flame,
  Loader2,
  Edit3,
  Trash2,
  StopCircle
} from 'lucide-react';
import {
  MealType,
  DEFAULT_MEAL_OPTIONS,
  CustomProduct,
  FoodLogEntry,
  DataSourceType,
  ClarificationQuestion,
  SavedMeal,
  CookingState,
  MilkType
} from '../types';
import { dbService } from '../services/db';
import {
  callAiApi,
  cancelActiveAiRequest,
  startPhotoAnalysisSignal,
  searchFoodDatabase,
  compressImageToBase64,
  blobToBase64,
  MILK_PRESETS,
  getPortionPresetsForFood,
  computeMilkMacros,
  supportsCookingState,
  scaleMacrosByStateAndGrams
} from '../services/apiClient';

interface Props {
  date: string;
  initialMeal: MealType;
  onClose: () => void;
  onSaved: () => void;
}

interface PendingFoodItem {
  name: string;
  brand?: string;
  grams: number;
  multiplier: number;
  cookingState: CookingState;
  baseCookingState: CookingState;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  source: DataSourceType;
  isLiquid?: boolean;
  volumeMl?: number;
  basePer100g: { kcal: number; protein: number; carbs: number; fat: number };
}

export const FoodLogger: React.FC<Props> = ({ date, initialMeal, onClose, onSaved }) => {
  const [meal, setMeal] = useState<MealType>(initialMeal);
  const [customMealInput, setCustomMealInput] = useState('');
  const [mode, setMode] = useState<'search' | 'ai_text' | 'photo' | 'mic' | 'label' | 'quick'>('search');

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [customProducts, setCustomProducts] = useState<CustomProduct[]>([]);
  const [savedMeals, setSavedMeals] = useState<SavedMeal[]>([]);
  const [frequentFoods, setFrequentFoods] = useState<FoodLogEntry[]>([]);

  const [aiText, setAiText] = useState('');
  const [includeMilk, setIncludeMilk] = useState(false);
  const [milkType, setMilkType] = useState<MilkType>('lactose_free');
  const [milkVolumeMl, setMilkVolumeMl] = useState<number>(200);
  const [customMilkPer100ml, setCustomMilkPer100ml] = useState({
    kcal: 46,
    protein: 3.2,
    carbs: 4.8,
    fat: 1.5
  });

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [understoodText, setUnderstoodText] = useState('');

  const analysisSeqRef = useRef(0);
  const [recording, setRecording] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const lastMediaRef = useRef<{ base64: string; mimeType: string } | null>(null);

  const [questions, setQuestions] = useState<ClarificationQuestion[]>([]);
  const [pendingItems, setPendingItems] = useState<PendingFoodItem[]>([]);
  const [pendingLabel, setPendingLabel] = useState<Omit<CustomProduct, 'id' | 'createdAt'> | null>(null);

  useEffect(() => {
    void loadLocalLists();
    return () => cancelActiveAiRequest();
  }, []);

  async function loadLocalLists() {
    const [prods, meals, allLogs] = await Promise.all([
      dbService.getCustomProducts(),
      dbService.getSavedMeals(),
      dbService.getAllFoodLogs()
    ]);
    setCustomProducts(prods);
    setSavedMeals(meals);

    const sorted = [...allLogs].sort((a, b) => b.timestamp - a.timestamp);
    const countMap = new Map<string, { count: number; sample: FoodLogEntry }>();
    for (const item of sorted) {
      const ex = countMap.get(item.name);
      if (ex) ex.count += 1;
      else countMap.set(item.name, { count: 1, sample: item });
    }
    setFrequentFoods(
      Array.from(countMap.values())
        .sort((a, b) => b.count - a.count)
        .slice(0, 8)
        .map((x) => x.sample)
    );
  }

  function stopCurrentAi() {
    analysisSeqRef.current += 1;
    cancelActiveAiRequest();
    setLoading(false);
    setError('AI işlemi durduruldu.');
  }

  function switchMode(nextMode: typeof mode) {
    analysisSeqRef.current += 1;
    cancelActiveAiRequest();
    setLoading(false);
    setMode(nextMode);
    setError('');
    setUnderstoodText('');
    setQuestions([]);
    setPendingItems([]);
    setPendingLabel(null);
    if (nextMode === 'ai_text') lastMediaRef.current = null;
  }

  async function handleDatabaseSearch(e?: React.FormEvent) {
    if (e) e.preventDefault();
    if (!searchQuery.trim()) return;
    setLoading(true);
    setError('');
    try {
      const res = await searchFoodDatabase({ query: searchQuery.trim() });
      setSearchResults(res);
      if (res.length === 0) setError('Türkçe katalogda eşleşme bulunamadı.');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  function selectDatabaseProduct(prod: any) {
    const grams = prod.servingSizeGrams || 100;
    const baseState: CookingState = supportsCookingState(prod.name, prod.isLiquid)
      ? prod.cookingState || 'cooked'
      : 'unknown';
    const basePer100g = prod.per100g || { kcal: 0, protein: 0, carbs: 0, fat: 0 };
    const scaled = scaleMacrosByStateAndGrams({
      name: prod.name,
      grams,
      basePer100g,
      baseState,
      targetState: baseState
    });

    setPendingItems([
      {
        name: prod.name,
        brand: prod.brand,
        grams,
        multiplier: 1,
        cookingState: baseState,
        baseCookingState: baseState,
        kcal: scaled.kcal,
        protein: scaled.protein,
        carbs: scaled.carbs,
        fat: scaled.fat,
        source: prod.source || 'Veritabanı',
        isLiquid: Boolean(prod.isLiquid),
        volumeMl: prod.isLiquid ? prod.defaultVolumeMl || grams : undefined,
        basePer100g
      }
    ]);
  }

  async function runAiFoodAnalysis(overrideMedia?: { base64: string; mimeType: string } | null) {
    const seq = ++analysisSeqRef.current;
    const signal = startPhotoAnalysisSignal();
    setLoading(true);
    setError('');
    const mediaToSend = overrideMedia !== undefined ? overrideMedia : lastMediaRef.current;

    try {
      const res = await callAiApi(
        {
          action: 'analyze_food',
          text: aiText.trim() || undefined,
          mediaBase64: mediaToSend?.base64,
          mimeType: mediaToSend?.mimeType
        },
        { signal, timeoutMs: 20000, maxRetries: 0 }
      );
      if (seq !== analysisSeqRef.current) return;
      setUnderstoodText(res.understoodText || '');

      const items: PendingFoodItem[] = (res.items || []).map((it: any) => {
        const grams = Math.max(1, Number(it.grams) || 100);
        const isLiquid = Boolean(it.isLiquid);
        const state: CookingState = supportsCookingState(it.name || '', isLiquid)
          ? it.cookingState || 'cooked'
          : 'unknown';
        return {
          name: it.name || 'Besin',
          grams,
          multiplier: 1,
          cookingState: state,
          baseCookingState: state,
          kcal: Math.round(Number(it.kcal) || 0),
          protein: Number(it.protein) || 0,
          carbs: Number(it.carbs) || 0,
          fat: Number(it.fat) || 0,
          source: 'AI Tahmini' as DataSourceType,
          isLiquid,
          volumeMl: isLiquid ? Number(it.volumeMl) || grams : undefined,
          basePer100g: {
            kcal: Math.round(((Number(it.kcal) || 0) / grams) * 100),
            protein: Number((((Number(it.protein) || 0) / grams) * 100).toFixed(1)),
            carbs: Number((((Number(it.carbs) || 0) / grams) * 100).toFixed(1)),
            fat: Number((((Number(it.fat) || 0) / grams) * 100).toFixed(1))
          }
        };
      });

      if (includeMilk && milkVolumeMl > 0) {
        const m = computeMilkMacros(milkType, milkVolumeMl, customMilkPer100ml);
        items.push({
          name: `${MILK_PRESETS[milkType].label} (${milkVolumeMl}ml)`,
          grams: milkVolumeMl,
          multiplier: 1,
          cookingState: 'unknown',
          baseCookingState: 'unknown',
          kcal: m.kcal,
          protein: m.protein,
          carbs: m.carbs,
          fat: m.fat,
          source: 'AI Tahmini',
          isLiquid: milkType !== 'water',
          volumeMl: milkVolumeMl,
          basePer100g: milkType === 'custom' ? customMilkPer100ml : MILK_PRESETS[milkType].per100ml
        });
      }
      setPendingItems(items);
    } catch (err: any) {
      if (seq === analysisSeqRef.current) setError(err.message || 'Analiz başarısız.');
    } finally {
      if (seq === analysisSeqRef.current) setLoading(false);
    }
  }

  async function handleFoodPhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setPendingItems([]);
    setUnderstoodText('');
    setLoading(true);
    setError('');
    try {
      const compressed = await compressImageToBase64(file, 768);
      lastMediaRef.current = compressed;
      await runAiFoodAnalysis(compressed);
    } catch (err: any) {
      setError(err.message);
      setLoading(false);
    }
  }

  async function handleLabelPhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setLoading(true);
    setError('');
    try {
      const compressed = await compressImageToBase64(file, 768);
      const res = await callAiApi(
        { action: 'parse_label', mediaBase64: compressed.base64, mimeType: compressed.mimeType },
        { timeoutMs: 20000, maxRetries: 0 }
      );
      setPendingLabel({
        name: res.name,
        brand: res.brand,
        source: 'Etiket',
        servingSizeGrams: res.servingSizeGrams || 100,
        per100g: res.per100g
      });
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function confirmAndSaveLabel() {
    if (!pendingLabel) return;
    const newProd: CustomProduct = { ...pendingLabel, id: crypto.randomUUID(), createdAt: Date.now() };
    await dbService.saveCustomProduct(newProd);
    await loadLocalLists();
    selectDatabaseProduct(newProd);
    setPendingLabel(null);
  }

  async function startRecording() {
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/mp4') ? 'audio/mp4' : 'audio/webm';
      const recorder = new MediaRecorder(stream, { mimeType });
      audioChunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: mimeType });
        const base64 = await blobToBase64(blob);
        const media = { base64, mimeType };
        lastMediaRef.current = media;
        await runAiFoodAnalysis(media);
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      setError('Mikrofon izni alınamadı.');
    }
  }

  function stopRecording() {
    if (mediaRecorderRef.current && recording) {
      mediaRecorderRef.current.stop();
      setRecording(false);
    }
  }

  function updateItemGrams(idx: number, nextGrams: number, nextMult?: number) {
    const g = Math.max(0, nextGrams);
    setPendingItems((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        const scaled = scaleMacrosByStateAndGrams({
          name: item.name,
          grams: g,
          basePer100g: item.basePer100g,
          baseState: item.baseCookingState,
          targetState: item.cookingState
        });
        return {
          ...item,
          grams: g,
          multiplier: nextMult ?? item.multiplier,
          kcal: scaled.kcal,
          protein: scaled.protein,
          carbs: scaled.carbs,
          fat: scaled.fat,
          volumeMl: item.isLiquid ? g : item.volumeMl
        };
      })
    );
  }

  function updateItemState(idx: number, nextState: CookingState) {
    setPendingItems((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        const scaled = scaleMacrosByStateAndGrams({
          name: item.name,
          grams: item.grams,
          basePer100g: item.basePer100g,
          baseState: item.baseCookingState,
          targetState: nextState
        });
        return { ...item, cookingState: nextState, ...scaled };
      })
    );
  }

  async function handleConfirmSave() {
    const activeMeal = customMealInput.trim() || meal;
    for (const item of pendingItems) {
      await dbService.addFoodLog({
        id: crypto.randomUUID(),
        date,
        meal: activeMeal,
        name: item.name,
        brand: item.brand,
        grams: Number(item.grams),
        cookingState: item.cookingState,
        kcal: Number(item.kcal),
        protein: Number(item.protein),
        carbs: Number(item.carbs),
        fat: Number(item.fat),
        source: item.source,
        isLiquid: item.isLiquid,
        volumeMl: item.volumeMl,
        timestamp: Date.now()
      });
    }
    onSaved();
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 bg-bg flex flex-col pt-safe pb-safe overflow-y-auto">
      <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-card sticky top-0 z-10 gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-bold text-base text-white">Besin Ekle</h2>
          <select
            value={meal}
            onChange={(e) => setMeal(e.target.value as MealType)}
            className="bg-zinc-900 border border-zinc-700 text-accent text-xs font-semibold px-2 py-1 rounded-lg outline-none"
          >
            {[...DEFAULT_MEAL_OPTIONS, 'Öğün 1', 'Öğün 2', 'Öğün 3', 'Öğün 4', 'Öğün 5'].map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
          <input
            type="text"
            value={customMealInput}
            onChange={(e) => setCustomMealInput(e.target.value)}
            placeholder="Öğün adı"
            className="bg-zinc-900 border border-zinc-700 text-xs text-zinc-200 px-2 py-1 rounded-lg w-24"
          />
        </div>
        <button
          type="button"
          onClick={() => {
            cancelActiveAiRequest();
            onClose();
          }}
          className="p-2 bg-zinc-900 border border-zinc-700 rounded-full text-zinc-300"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="grid grid-cols-6 gap-1 p-2 bg-card border-b border-border text-[11px]">
        {(
          [
            ['search', 'Ara', Search],
            ['ai_text', 'AI Yazı', Sparkles],
            ['photo', 'Fotoğraf', Camera],
            ['mic', 'Ses', Mic],
            ['label', 'Etiket', Tag],
            ['quick', 'Kayıtlı', Bookmark]
          ] as const
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            onClick={() => switchMode(key)}
            className={`flex flex-col items-center py-2 rounded-xl transition ${
              mode === key ? 'bg-accent text-black font-bold' : 'text-zinc-400 hover:bg-zinc-900'
            }`}
          >
            <Icon className="w-4 h-4 mb-1" />
            {label}
          </button>
        ))}
      </div>

      <div className="p-4 flex-1 space-y-4">
        {loading && (
          <div className="p-3 bg-zinc-900 border border-accent/50 rounded-xl flex items-center justify-between text-xs text-accent">
            <span className="flex items-center gap-2 font-semibold">
              <Loader2 className="w-4 h-4 animate-spin" /> İşleniyor...
            </span>
            <button
              type="button"
              onClick={stopCurrentAi}
              className="px-2.5 py-1 rounded-lg bg-rose-950 text-rose-300 border border-rose-700 font-bold flex items-center gap-1"
            >
              <StopCircle className="w-3.5 h-3.5" /> Durdur
            </button>
          </div>
        )}

        {error && (
          <div className="p-3 bg-red-950/60 border border-red-800 rounded-xl text-red-200 text-xs">
            {error}
          </div>
        )}

        {understoodText && (
          <div className="p-3 bg-zinc-900 border border-zinc-700 rounded-xl text-xs">
            <span className="text-accent font-semibold block mb-1">Anlaşılan:</span>
            <p className="text-zinc-200">"{understoodText}"</p>
          </div>
        )}

        {pendingItems.length > 0 && (
          <div className="space-y-3 bg-card p-4 rounded-2xl border border-accent/50">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-accent text-sm flex items-center gap-1.5">
                <Edit3 className="w-4 h-4" /> Ölçü ve Porsiyon Onayı
              </h3>
              <span className="text-xs font-bold text-white">
                {Math.round(pendingItems.reduce((s, x) => s + x.kcal, 0))} kcal
              </span>
            </div>

            {pendingItems.map((item, idx) => {
              const presets = getPortionPresetsForFood(item.name, item.isLiquid);
              const showCookSelect = supportsCookingState(item.name, item.isLiquid);
              return (
                <div key={idx} className="p-3 bg-zinc-900 rounded-xl border border-zinc-800 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-white text-sm">{item.name}</span>
                    <div className="flex items-center gap-1.5">
                      {showCookSelect && (
                        <select
                          value={item.cookingState}
                          onChange={(e) => updateItemState(idx, e.target.value as CookingState)}
                          className="bg-zinc-800 text-[11px] text-amber-300 px-2 py-1 rounded border border-zinc-700"
                        >
                          <option value="cooked">Pişmiş</option>
                          <option value="raw">Çiğ</option>
                        </select>
                      )}
                      <button
                        type="button"
                        onClick={() => setPendingItems((p) => p.filter((_, i) => i !== idx))}
                        className="p-1.5 rounded-lg bg-rose-950/70 text-rose-300 border border-rose-800"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Ürüne Özel Ölçüler */}
                  <div className="flex gap-1.5 overflow-x-auto pb-1">
                    {presets.map((p) => (
                      <button
                        key={p.label}
                        type="button"
                        onClick={() => updateItemGrams(idx, p.grams, 1)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] whitespace-nowrap border ${
                          item.grams === p.grams
                            ? 'bg-accent text-black border-accent font-bold'
                            : 'bg-zinc-950 text-zinc-300 border-zinc-800'
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>

                  {/* Miktar Çarpanı (0.5x, 1x, 1.5x, 2x, 3x) */}
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] text-zinc-400">Çarpan:</span>
                    {[0.5, 1, 1.5, 2, 3].map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => {
                          const base = presets[0]?.grams || 100;
                          updateItemGrams(idx, Math.round(base * m), m);
                        }}
                        className={`px-2 py-0.5 rounded text-[11px] border ${
                          item.multiplier === m
                            ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500 font-bold'
                            : 'bg-zinc-950 text-zinc-400 border-zinc-800'
                        }`}
                      >
                        {m}x
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-5 gap-1.5 text-center">
                    <div>
                      <span className="text-[10px] text-zinc-400 block">
                        {item.isLiquid ? 'ml' : 'Gram'}
                      </span>
                      <input
                        type="number"
                        value={item.grams}
                        onChange={(e) => updateItemGrams(idx, Number(e.target.value))}
                        className="w-full bg-zinc-950 border border-zinc-700 rounded-lg py-1.5 text-center text-xs font-bold text-white"
                      />
                    </div>
                    <div>
                      <span className="text-[10px] text-zinc-400 block">Kcal</span>
                      <div className="py-1.5 text-xs font-bold text-emerald-400">{item.kcal}</div>
                    </div>
                    <div>
                      <span className="text-[10px] text-zinc-400 block">Prot</span>
                      <div className="py-1.5 text-xs font-bold text-blue-400">{item.protein}g</div>
                    </div>
                    <div>
                      <span className="text-[10px] text-zinc-400 block">Karb</span>
                      <div className="py-1.5 text-xs font-bold text-amber-400">{item.carbs}g</div>
                    </div>
                    <div>
                      <span className="text-[10px] text-zinc-400 block">Yağ</span>
                      <div className="py-1.5 text-xs font-bold text-rose-400">{item.fat}g</div>
                    </div>
                  </div>
                </div>
              );
            })}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setPendingItems([])}
                className="flex-1 py-3 bg-zinc-800 text-zinc-300 font-semibold rounded-xl text-sm"
              >
                Vazgeç
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmSave()}
                className="flex-[2] py-3 bg-accent text-black font-bold rounded-xl text-sm flex items-center justify-center gap-2"
              >
                <Check className="w-5 h-5" /> Kaydet
              </button>
            </div>
          </div>
        )}

        {mode === 'search' && pendingItems.length === 0 && (
          <div className="space-y-3">
            <form onSubmit={(e) => void handleDatabaseSearch(e)} className="flex gap-2">
              <input
                type="text"
                placeholder="Türkçe ara: simit, tavuk, pilav, ayran, whey..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="flex-1 bg-card border border-border rounded-xl px-3 py-3 text-sm text-white outline-none focus:border-accent"
              />
              <button
                type="submit"
                className="px-4 bg-accent text-black font-bold rounded-xl text-sm"
              >
                Ara
              </button>
            </form>

            {searchResults.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => selectDatabaseProduct(item)}
                className="w-full text-left p-3 bg-card hover:bg-cardHover border border-border rounded-xl flex justify-between items-center"
              >
                <div>
                  <div className="font-semibold text-sm text-white">{item.name}</div>
                  <div className="text-xs text-zinc-400">
                    100{item.isLiquid ? 'ml' : 'g'}: {item.per100g.kcal} kcal (P:{item.per100g.protein}g K:{item.per100g.carbs}g Y:{item.per100g.fat}g)
                  </div>
                </div>
                <Plus className="w-5 h-5 text-accent shrink-0" />
              </button>
            ))}
          </div>
        )}

        {mode === 'ai_text' && pendingItems.length === 0 && (
          <div className="space-y-3">
            <textarea
              rows={3}
              placeholder="Örn: 2 simit, 200g pişmiş tavuk göğsü, 1 ölçek whey..."
              value={aiText}
              onChange={(e) => setAiText(e.target.value)}
              className="w-full bg-card border border-border rounded-xl p-3 text-sm text-white outline-none focus:border-accent"
            />
            <div className="bg-card p-3 rounded-xl border border-border space-y-2 text-xs">
              <label className="flex items-center gap-2 text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeMilk}
                  onChange={(e) => setIncludeMilk(e.target.checked)}
                  className="accent-emerald-400"
                />
                Sıvı / Süt eşliği ekle
              </label>
              {includeMilk && (
                <div className="space-y-2">
                  <div className="flex gap-2">
                    <select
                      value={milkType}
                      onChange={(e) => setMilkType(e.target.value as MilkType)}
                      className="flex-1 bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1.5 text-white"
                    >
                      {Object.entries(MILK_PRESETS).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v.label}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      value={milkVolumeMl}
                      onChange={(e) => setMilkVolumeMl(Number(e.target.value) || 0)}
                      className="w-24 bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1.5 text-white text-center"
                      placeholder="ml"
                    />
                  </div>
                  {milkType === 'custom' && (
                    <div className="grid grid-cols-4 gap-1.5 text-center">
                      {(['kcal', 'protein', 'carbs', 'fat'] as const).map((k) => (
                        <div key={k}>
                          <span className="text-[10px] text-zinc-400 block">100ml {k}</span>
                          <input
                            type="number"
                            step="0.1"
                            value={customMilkPer100ml[k]}
                            onChange={(e) =>
                              setCustomMilkPer100ml((prev) => ({
                                ...prev,
                                [k]: Number(e.target.value) || 0
                              }))
                            }
                            className="w-full bg-zinc-950 border border-zinc-700 rounded py-1 text-center text-white"
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
            <button
              type="button"
              disabled={loading || !aiText.trim()}
              onClick={() => void runAiFoodAnalysis()}
              className="w-full py-3.5 bg-accent disabled:opacity-50 text-black font-bold rounded-xl flex items-center justify-center gap-2"
            >
              <Sparkles className="w-5 h-5" /> AI ile Bul
            </button>
          </div>
        )}

        {mode === 'photo' && pendingItems.length === 0 && (
          <label className="block border-2 border-dashed border-zinc-700 rounded-2xl p-8 bg-card text-center cursor-pointer hover:border-accent">
            <Camera className="w-10 h-10 text-accent mx-auto mb-2" />
            <span className="font-semibold text-sm text-white block">Yemek Fotoğrafı Seç</span>
            <input type="file" accept="image/*" capture="environment" onChange={(e) => void handleFoodPhotoUpload(e)} className="hidden" />
          </label>
        )}

        {mode === 'mic' && pendingItems.length === 0 && (
          <div className="bg-card border border-border rounded-2xl p-6 text-center space-y-4">
            {!recording ? (
              <button type="button" onClick={() => void startRecording()} className="w-20 h-20 rounded-full bg-accent text-black flex items-center justify-center mx-auto">
                <Mic className="w-8 h-8" />
              </button>
            ) : (
              <button type="button" onClick={stopRecording} className="w-20 h-20 rounded-full bg-red-500 text-white flex items-center justify-center mx-auto animate-pulse">
                <Square className="w-8 h-8" />
              </button>
            )}
            <div className="text-xs text-zinc-400">{recording ? 'Dinleniyor...' : 'Sesle eklemek için dokun'}</div>
          </div>
        )}

        {mode === 'label' && pendingItems.length === 0 && (
          <div className="space-y-3">
            {!pendingLabel ? (
              <label className="block border-2 border-dashed border-zinc-700 rounded-2xl p-8 bg-card text-center cursor-pointer hover:border-accent">
                <Tag className="w-10 h-10 text-accent mx-auto mb-2" />
                <span className="font-semibold text-sm text-white block">Etiket Fotoğrafı Seç</span>
                <input type="file" accept="image/*" capture="environment" onChange={(e) => void handleLabelPhotoUpload(e)} className="hidden" />
              </label>
            ) : (
              <div className="bg-card border border-accent/50 rounded-2xl p-4 space-y-3">
                <input
                  type="text"
                  value={pendingLabel.name}
                  onChange={(e) => setPendingLabel({ ...pendingLabel, name: e.target.value })}
                  className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-white"
                />
                <button type="button" onClick={() => void confirmAndSaveLabel()} className="w-full py-3 bg-accent text-black font-bold rounded-xl text-sm">
                  Ürünlerime Kaydet
                </button>
              </div>
            )}
          </div>
        )}

        {mode === 'quick' && pendingItems.length === 0 && (
          <div className="space-y-3">
            {savedMeals.map((sm) => (
              <button
                key={sm.id}
                type="button"
                onClick={() =>
                  setPendingItems(
                    sm.items.map((i) => ({
                      ...i,
                      multiplier: 1,
                      cookingState: i.cookingState || 'cooked',
                      baseCookingState: i.cookingState || 'cooked',
                      basePer100g: {
                        kcal: Math.round((i.kcal / (i.grams || 100)) * 100),
                        protein: Number(((i.protein / (i.grams || 100)) * 100).toFixed(1)),
                        carbs: Number(((i.carbs / (i.grams || 100)) * 100).toFixed(1)),
                        fat: Number(((i.fat / (i.grams || 100)) * 100).toFixed(1))
                      }
                    }))
                  )
                }
                className="w-full text-left p-3 bg-card border border-border rounded-xl flex justify-between items-center"
              >
                <span className="font-semibold text-sm text-white">{sm.name}</span>
                <Plus className="w-4 h-4 text-accent" />
              </button>
            ))}
            {frequentFoods.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() =>
                  selectDatabaseProduct({
                    name: f.name,
                    brand: f.brand,
                    cookingState: f.cookingState || 'cooked',
                    servingSizeGrams: f.grams,
                    source: f.source,
                    isLiquid: f.isLiquid,
                    defaultVolumeMl: f.volumeMl,
                    per100g: {
                      kcal: Math.round((f.kcal / (f.grams || 100)) * 100),
                      protein: Number(((f.protein / (f.grams || 100)) * 100).toFixed(1)),
                      carbs: Number(((f.carbs / (f.grams || 100)) * 100).toFixed(1)),
                      fat: Number(((f.fat / (f.grams || 100)) * 100).toFixed(1))
                    }
                  })
                }
                className="w-full text-left p-3 bg-card border border-border rounded-xl flex justify-between items-center"
              >
                <span className="text-sm text-white">{f.name}</span>
                <History className="w-4 h-4 text-zinc-400" />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};