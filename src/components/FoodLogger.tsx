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
  ChevronDown,
  ChevronRight,
  Loader2,
  Edit3,
  Trash2,
  StopCircle,
  Star
} from 'lucide-react';
import {
  MealType,
  DEFAULT_MEAL_OPTIONS,
  CustomProduct,
  FoodLogEntry,
  DataSourceType,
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
  MILK_PRESETS,
  OIL_PRESETS,
  OilType,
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
  unitLabel: string;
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
  const [mode, setMode] = useState<'search' | 'ai_text' | 'photo' | 'label' | 'quick'>('search');

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [customProducts, setCustomProducts] = useState<CustomProduct[]>([]);
  const [savedMeals, setSavedMeals] = useState<SavedMeal[]>([]);
  const [expandedMealId, setExpandedMealId] = useState<string | null>(null);
  const [removedTemplateItems, setRemovedTemplateItems] = useState<Record<string, number[]>>({});
  const [frequentFoods, setFrequentFoods] = useState<{ count: number; sample: FoodLogEntry }[]>([]);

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

  const [includeOil, setIncludeOil] = useState(false);
  const [oilType, setOilType] = useState<Exclude<OilType, 'none'>>('olive_oil');
  const [oilGrams, setOilGrams] = useState<number>(15);
  const [customOilKcalPer100g, setCustomOilKcalPer100g] = useState<number>(884);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [understoodText, setUnderstoodText] = useState('');

  const analysisSeqRef = useRef(0);
  const [recordingTarget, setRecordingTarget] = useState<'search' | 'ai_text' | null>(null);
  const mediaRecorderRef = useRef<any>(null);
  const lastMediaRef = useRef<{ base64: string; mimeType: string } | null>(null);

  const [pendingItems, setPendingItems] = useState<PendingFoodItem[]>([]);
  const [draftMealItems, setDraftMealItems] = useState<PendingFoodItem[]>([]);
  const [pendingLabel, setPendingLabel] = useState<Omit<CustomProduct, 'id' | 'createdAt'> | null>(
    null
  );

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

    const countMap = new Map<string, { count: number; sample: FoodLogEntry }>();
    for (const item of allLogs) {
      const ex = countMap.get(item.name);
      if (ex) ex.count += 1;
      else countMap.set(item.name, { count: 1, sample: item });
    }
    setFrequentFoods(
      Array.from(countMap.values())
        .sort((a, b) => b.count - a.count)
        .slice(0, 10)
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
      if (res.length === 0) setError('Katalogda eşleşme bulunamadı.');
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  function appendCompanionItems(baseList: PendingFoodItem[]): PendingFoodItem[] {
    const list = [...baseList];
    if (includeMilk && milkVolumeMl > 0) {
      const m = computeMilkMacros(milkType, milkVolumeMl, customMilkPer100ml);
      list.push({
        name: `${MILK_PRESETS[milkType].label} (${milkVolumeMl}ml)`,
        grams: milkVolumeMl,
        unitLabel: `${milkVolumeMl}ml`,
        cookingState: 'unknown',
        baseCookingState: 'unknown',
        kcal: m.kcal,
        protein: m.protein,
        carbs: m.carbs,
        fat: m.fat,
        source: 'Veritabanı',
        isLiquid: milkType !== 'water',
        volumeMl: milkVolumeMl,
        basePer100g:
          milkType === 'custom' ? customMilkPer100ml : MILK_PRESETS[milkType].per100ml
      });
    }
    if (includeOil && oilGrams > 0) {
      const preset = OIL_PRESETS[oilType];
      const basePer100g =
        oilType === 'custom_oil'
          ? {
              kcal: customOilKcalPer100g,
              protein: 0,
              carbs: 0,
              fat: Math.min(100, Math.round(customOilKcalPer100g / 9))
            }
          : preset.per100g;
      const ratio = oilGrams / 100;
      list.push({
        name: `${preset.label} (${oilGrams}g)`,
        grams: oilGrams,
        unitLabel: `${oilGrams}g`,
        cookingState: 'unknown',
        baseCookingState: 'unknown',
        kcal: Math.round(basePer100g.kcal * ratio),
        protein: Number((basePer100g.protein * ratio).toFixed(1)),
        carbs: Number((basePer100g.carbs * ratio).toFixed(1)),
        fat: Number((basePer100g.fat * ratio).toFixed(1)),
        source: 'Veritabanı',
        basePer100g
      });
    }
    return list;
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
    const presets = getPortionPresetsForFood(prod.name, prod.isLiquid);

    setPendingItems(
      appendCompanionItems([
        {
          name: prod.name,
          brand: prod.brand,
          grams,
          unitLabel: presets[0]?.label || `${grams}g`,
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
      ])
    );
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
          unitLabel: `${grams}${isLiquid ? 'ml' : 'g'}`,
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
      setPendingItems(appendCompanionItems(items));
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
        brand: res.brand || '',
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

  async function confirmAndSaveLabelOnly() {
    if (!pendingLabel) return;
    const newProd: CustomProduct = {
      ...pendingLabel,
      brand: pendingLabel.brand || '',
      source: pendingLabel.source || 'Etiket',
      id: crypto.randomUUID(),
      createdAt: Date.now()
    };
    await dbService.saveCustomProduct(newProd);
    await loadLocalLists();
    setPendingLabel(null);
    setToast(`"${newProd.name}" kayıtlı ürünlerime eklendi.`);
    setTimeout(() => setToast(''), 3000);
  }

  function toggleSpeechToText(target: 'search' | 'ai_text') {
    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (recordingTarget) {
      mediaRecorderRef.current?.stop?.();
      setRecordingTarget(null);
      return;
    }
    if (!SpeechRecognition) {
      setError('Tarayıcı sesle yazmayı desteklemiyor.');
      return;
    }
    const rec = new SpeechRecognition();
    rec.lang = 'tr-TR';
    rec.onresult = (event: any) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      if (target === 'search') {
        setSearchQuery(transcript);
        void searchFoodDatabase({ query: transcript }).then(setSearchResults);
      } else {
        setAiText((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };
    rec.onend = () => setRecordingTarget(null);
    rec.onerror = () => setRecordingTarget(null);
    mediaRecorderRef.current = rec;
    setRecordingTarget(target);
    rec.start();
  }

  function updateItemGrams(idx: number, nextGrams: number, unitLabel?: string) {
    const g = Math.max(0, Math.round(nextGrams));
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
          unitLabel: unitLabel || item.unitLabel,
          ...scaled,
          volumeMl: item.isLiquid ? g : item.volumeMl
        };
      })
    );
  }

  function multiplyItemGrams(idx: number, mult: number) {
    setPendingItems((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        const nextG = Math.max(1, Math.round(item.grams * mult));
        const scaled = scaleMacrosByStateAndGrams({
          name: item.name,
          grams: nextG,
          basePer100g: item.basePer100g,
          baseState: item.baseCookingState,
          targetState: item.cookingState
        });
        return {
          ...item,
          grams: nextG,
          ...scaled,
          volumeMl: item.isLiquid ? nextG : item.volumeMl
        };
      })
    );
  }

  function addPendingToDraftMeal() {
    setDraftMealItems((prev) => [...prev, ...pendingItems]);
    setPendingItems([]);
    setToast('Ürün(ler) öğün listesine eklendi. Devam edebilir veya aşağıdan Kaydet diyebilirsin.');
    setTimeout(() => setToast(''), 2500);
  }

  async function saveDraftMealToDiary() {
    const activeMeal = customMealInput.trim() || meal;
    for (const item of draftMealItems) {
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

  async function promoteToCustomProduct(sample: FoodLogEntry) {
    const g = sample.grams || 100;
    const newProd: CustomProduct = {
      id: crypto.randomUUID(),
      name: sample.name,
      brand: sample.brand || '',
      source: 'Veritabanı',
      servingSizeGrams: g,
      per100g: {
        kcal: Math.round(((sample.kcal || 0) / g) * 100),
        protein: Number((((sample.protein || 0) / g) * 100).toFixed(1)),
        carbs: Number((((sample.carbs || 0) / g) * 100).toFixed(1)),
        fat: Number((((sample.fat || 0) / g) * 100).toFixed(1))
      },
      createdAt: Date.now()
    };
    await dbService.saveCustomProduct(newProd);
    await loadLocalLists();
    setToast(`"${sample.name}" kayıtlı ürünlere eklendi.`);
    setTimeout(() => setToast(''), 2500);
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
            {[...DEFAULT_MEAL_OPTIONS, 'Öğün 1', 'Öğün 2', 'Öğün 3', 'Öğün 4', 'Öğün 5'].map(
              (m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              )
            )}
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

      <div className="grid grid-cols-5 gap-1 p-2 bg-card border-b border-border text-[11px]">
        {(
          [
            ['search', 'Ara', Search],
            ['ai_text', 'AI Yazı', Sparkles],
            ['photo', 'Fotoğraf', Camera],
            ['label', 'Etiket', Tag],
            ['quick', 'Kayıtlı', Bookmark]
          ] as const
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            onClick={() => switchMode(key)}
            className={`flex flex-col items-center py-2 rounded-xl ${
              mode === key ? 'bg-accent text-black font-bold' : 'text-zinc-400 hover:bg-zinc-900'
            }`}
          >
            <Icon className="w-4 h-4 mb-1" />
            {label}
          </button>
        ))}
      </div>

      <div className="p-4 flex-1 space-y-4">
        {toast && (
          <div className="p-3 bg-emerald-950 border border-emerald-700 text-emerald-300 rounded-xl text-xs font-semibold">
            {toast}
          </div>
        )}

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
          <div className="p-3 bg-zinc-900 border border-zinc-700 rounded-xl text-xs text-zinc-200">
            &quot;{understoodText}&quot;
          </div>
        )}

        {pendingItems.length > 0 && (
          <div className="space-y-3 bg-card p-4 rounded-2xl border border-accent/50">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-accent text-sm flex items-center gap-1.5">
                <Edit3 className="w-4 h-4" /> Ölçü ve Porsiyon
              </h3>
              <span className="text-xs font-bold text-white">
                {Math.round(pendingItems.reduce((s, x) => s + x.kcal, 0))} kcal
              </span>
            </div>

            {pendingItems.map((item, idx) => {
              const presets = getPortionPresetsForFood(item.name, item.isLiquid);
              return (
                <div
                  key={idx}
                  className="p-3 bg-zinc-900 rounded-xl border border-zinc-800 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-white text-sm">{item.name}</span>
                    <button
                      type="button"
                      onClick={() => setPendingItems((p) => p.filter((_, i) => i !== idx))}
                      className="p-1.5 rounded-lg bg-rose-950/70 text-rose-300 border border-rose-800"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="flex gap-1.5 overflow-x-auto pb-1">
                    {presets.map((p) => (
                      <button
                        key={p.label}
                        type="button"
                        onClick={() => updateItemGrams(idx, p.amount, p.label)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] whitespace-nowrap border ${
                          item.grams === p.amount
                            ? 'bg-accent text-black border-accent font-bold'
                            : 'bg-zinc-950 text-zinc-300 border-zinc-800'
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] text-zinc-400">Çarp:</span>
                    {[0.5, 1.5, 2].map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => multiplyItemGrams(idx, m)}
                        className="px-2.5 py-0.5 rounded text-[11px] border bg-zinc-950 text-emerald-300 border-emerald-700/60 font-bold"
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
                      <div className="py-1.5 text-xs font-bold text-blue-400">
                        {item.protein}g
                      </div>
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
                onClick={addPendingToDraftMeal}
                className="flex-[2] py-3 bg-accent text-black font-bold rounded-xl text-sm flex items-center justify-center gap-2"
              >
                <Plus className="w-4 h-4" /> Listeye Ekle
              </button>
            </div>
          </div>
        )}

        {mode !== 'quick' && pendingItems.length === 0 && (
          <div className="bg-card p-3 rounded-2xl border border-border space-y-2 text-xs">
            <div className="flex flex-wrap gap-4">
              <label className="flex items-center gap-2 text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeMilk}
                  onChange={(e) => setIncludeMilk(e.target.checked)}
                  className="accent-emerald-400"
                />
                Sıvı / Süt eşliği
              </label>
              <label className="flex items-center gap-2 text-zinc-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeOil}
                  onChange={(e) => setIncludeOil(e.target.checked)}
                  className="accent-amber-400"
                />
                Yağ eşliği
              </label>
            </div>

            {includeMilk && (
              <div className="space-y-2 pt-1">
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

            {includeOil && (
              <div className="space-y-2 pt-1">
                <div className="flex gap-2">
                  <select
                    value={oilType}
                    onChange={(e) => setOilType(e.target.value as Exclude<OilType, 'none'>)}
                    className="flex-1 bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1.5 text-white"
                  >
                    {Object.entries(OIL_PRESETS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    value={oilGrams}
                    onChange={(e) => setOilGrams(Number(e.target.value) || 0)}
                    className="w-24 bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1.5 text-white text-center"
                    placeholder="g/ml"
                  />
                </div>
                <div className="flex gap-1.5">
                  {OIL_PRESETS[oilType].presets.map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => setOilGrams(p.amount)}
                      className="px-2 py-1 rounded bg-zinc-900 border border-zinc-700 text-[10px] text-zinc-300"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                {oilType === 'custom_oil' && (
                  <input
                    type="number"
                    value={customOilKcalPer100g}
                    onChange={(e) => setCustomOilKcalPer100g(Number(e.target.value) || 884)}
                    placeholder="100g kcal"
                    className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-2.5 py-1.5 text-white"
                  />
                )}
              </div>
            )}
          </div>
        )}

        {mode === 'search' && pendingItems.length === 0 && (
          <div className="space-y-3">
            <form onSubmit={(e) => void handleDatabaseSearch(e)} className="flex gap-2">
              <input
                type="text"
                placeholder="Ara: pirinç, ceviz, kinoa, simit..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="flex-1 bg-card border border-border rounded-xl px-3 py-3 text-sm text-white outline-none focus:border-accent"
              />
              <button
                type="button"
                onClick={() => toggleSpeechToText('search')}
                className={`px-3 rounded-xl border ${
                  recordingTarget === 'search'
                    ? 'bg-red-500 text-white border-red-400'
                    : 'bg-zinc-900 text-accent border-zinc-700'
                }`}
                title="Sesle yaz"
              >
                {recordingTarget === 'search' ? (
                  <Square className="w-4 h-4" />
                ) : (
                  <Mic className="w-4 h-4" />
                )}
              </button>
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
                    100g: {item.per100g.kcal} kcal (P:{item.per100g.protein}g K:{item.per100g.carbs}g
                    Y:{item.per100g.fat}g)
                  </div>
                </div>
                <Plus className="w-5 h-5 text-accent shrink-0" />
              </button>
            ))}
          </div>
        )}

        {mode === 'ai_text' && pendingItems.length === 0 && (
          <div className="space-y-3">
            <div className="relative">
              <textarea
                rows={3}
                placeholder="Örn: 2 simit, 150g tavuk göğsü..."
                value={aiText}
                onChange={(e) => setAiText(e.target.value)}
                className="w-full bg-card border border-border rounded-xl p-3 pr-12 text-sm text-white outline-none focus:border-accent"
              />
              <button
                type="button"
                onClick={() => toggleSpeechToText('ai_text')}
                className={`absolute right-2.5 top-2.5 p-2 rounded-xl border ${
                  recordingTarget === 'ai_text'
                    ? 'bg-red-500 text-white border-red-400'
                    : 'bg-zinc-900 text-accent border-zinc-700'
                }`}
                title="Sesle yaz"
              >
                {recordingTarget === 'ai_text' ? (
                  <Square className="w-4 h-4" />
                ) : (
                  <Mic className="w-4 h-4" />
                )}
              </button>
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
            <input
              type="file"
              accept="image/*"
              capture="environment"
              onChange={(e) => void handleFoodPhotoUpload(e)}
              className="hidden"
            />
          </label>
        )}

        {mode === 'label' && pendingItems.length === 0 && (
          <div className="space-y-3">
            {!pendingLabel ? (
              <label className="block border-2 border-dashed border-zinc-700 rounded-2xl p-8 bg-card text-center cursor-pointer hover:border-accent">
                <Tag className="w-10 h-10 text-accent mx-auto mb-2" />
                <span className="font-semibold text-sm text-white block">Etiket Fotoğrafı Seç</span>
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={(e) => void handleLabelPhotoUpload(e)}
                  className="hidden"
                />
              </label>
            ) : (
              <div className="bg-card border border-accent/50 rounded-2xl p-4 space-y-3">
                <input
                  type="text"
                  value={pendingLabel.name}
                  onChange={(e) => setPendingLabel({ ...pendingLabel, name: e.target.value })}
                  className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-white"
                />
                <button
                  type="button"
                  onClick={() => void confirmAndSaveLabelOnly()}
                  className="w-full py-3 bg-accent text-black font-bold rounded-xl text-sm"
                >
                  Kayıtlı Ürünlerime Ekle
                </button>
              </div>
            )}
          </div>
        )}

        {mode === 'quick' && pendingItems.length === 0 && (
          <div className="space-y-3">
            {customProducts.length > 0 && (
              <div className="space-y-1.5">
                <h4 className="text-xs font-semibold text-accent uppercase">Kayıtlı Ürünlerim</h4>
                {customProducts.map((cp) => (
                  <div
                    key={cp.id}
                    className="p-3 bg-card border border-border rounded-xl flex justify-between items-center gap-2"
                  >
                    <button
                      type="button"
                      onClick={() => selectDatabaseProduct(cp)}
                      className="flex-1 text-left"
                    >
                      <div className="text-sm font-semibold text-white">{cp.name}</div>
                      <div className="text-[11px] text-zinc-400">100g: {cp.per100g.kcal} kcal</div>
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await dbService.deleteCustomProduct(cp.id);
                        await loadLocalLists();
                      }}
                      className="p-1.5 text-rose-400 hover:text-rose-300"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {savedMeals.map((sm) => {
              const isOpen = expandedMealId === sm.id;
              const removed = new Set(removedTemplateItems[sm.id] || []);
              const visibleItems = sm.items.filter((_, idx) => !removed.has(idx));
              return (
                <div
                  key={sm.id}
                  className="bg-card border border-border rounded-xl overflow-hidden"
                >
                  <div className="p-3 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setExpandedMealId(isOpen ? null : sm.id)}
                      className="flex-1 text-left flex items-center gap-2 min-w-0"
                    >
                      {isOpen ? (
                        <ChevronDown className="w-4 h-4 text-accent" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-zinc-400" />
                      )}
                      <div className="min-w-0">
                        <div className="font-semibold text-sm text-white truncate">{sm.name}</div>
                        <div className="text-[11px] text-zinc-400">{visibleItems.length} ürün</div>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setPendingItems(
                          visibleItems.map((i) => ({
                            ...i,
                            unitLabel: `${i.grams}g`,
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
                      className="px-2.5 py-1.5 bg-accent text-black font-bold rounded-lg text-xs"
                    >
                      Seç
                    </button>
                  </div>
                  {isOpen && (
                    <div className="divide-y divide-zinc-800/70 border-t border-border bg-zinc-950/40">
                      {sm.items.map((it, idx) =>
                        removed.has(idx) ? null : (
                          <div
                            key={idx}
                            className="px-3 py-2 flex items-center justify-between text-xs"
                          >
                            <span className="text-zinc-200 truncate">
                              {it.name} ({it.grams}g)
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setRemovedTemplateItems((prev) => ({
                                  ...prev,
                                  [sm.id]: [...(prev[sm.id] || []), idx]
                                }))
                              }
                              className="text-rose-400 px-1.5"
                            >
                              Çıkar
                            </button>
                          </div>
                        )
                      )}
                    </div>
                  )}
                </div>
              );
            })}

            {frequentFoods.filter((x) => x.count >= 3).length > 0 && (
              <div className="space-y-1.5">
                <h4 className="text-xs font-semibold text-zinc-400 uppercase">3+ Kez Eklenenler</h4>
                {frequentFoods
                  .filter((x) => x.count >= 3)
                  .map(({ count, sample }) => (
                    <div
                      key={sample.id}
                      className="p-3 bg-card border border-border rounded-xl flex justify-between items-center gap-2"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          selectDatabaseProduct({
                            name: sample.name,
                            brand: sample.brand || '',
                            cookingState: sample.cookingState || 'cooked',
                            servingSizeGrams: sample.grams,
                            source: sample.source,
                            isLiquid: sample.isLiquid,
                            defaultVolumeMl: sample.volumeMl,
                            per100g: {
                              kcal: Math.round(((sample.kcal || 0) / (sample.grams || 100)) * 100),
                              protein: Number(
                                (((sample.protein || 0) / (sample.grams || 100)) * 100).toFixed(1)
                              ),
                              carbs: Number(
                                (((sample.carbs || 0) / (sample.grams || 100)) * 100).toFixed(1)
                              ),
                              fat: Number(
                                (((sample.fat || 0) / (sample.grams || 100)) * 100).toFixed(1)
                              )
                            }
                          })
                        }
                        className="flex-1 text-left"
                      >
                        <div className="text-sm text-white">{sample.name}</div>
                        <div className="text-[11px] text-zinc-400">{count} kez eklendi</div>
                      </button>
                      <button
                        type="button"
                        onClick={() => void promoteToCustomProduct(sample)}
                        className="px-2 py-1 rounded-lg bg-zinc-900 border border-zinc-700 text-[10px] text-accent flex items-center gap-1"
                      >
                        <Star className="w-3 h-3" /> Kayıtlı Yap
                      </button>
                    </div>
                  ))}
              </div>
            )}
          </div>
        )}

        {draftMealItems.length > 0 && (
          <div className="bg-zinc-900 border border-emerald-500/40 rounded-2xl p-3.5 space-y-2.5">
            <div className="flex justify-between items-center text-xs">
              <span className="font-bold text-emerald-300">
                Öğün Listesi ({draftMealItems.length} ürün)
              </span>
              <span className="font-extrabold text-white">
                {Math.round(draftMealItems.reduce((s, x) => s + x.kcal, 0))} kcal
              </span>
            </div>
            <div className="space-y-1.5 max-h-40 overflow-y-auto">
              {draftMealItems.map((d, i) => (
                <div
                  key={i}
                  className="flex justify-between items-center text-xs bg-zinc-950 px-2.5 py-1.5 rounded-lg"
                >
                  <span className="text-zinc-200 truncate">
                    {d.name} ({d.grams}
                    {d.isLiquid ? 'ml' : 'g'} • {d.kcal} kcal)
                  </span>
                  <button
                    type="button"
                    onClick={() => setDraftMealItems((p) => p.filter((_, idx) => idx !== i))}
                    className="text-rose-400 ml-2"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() => void saveDraftMealToDiary()}
              className="w-full py-3 bg-gradient-to-r from-emerald-400 to-teal-300 text-black font-extrabold rounded-xl text-sm flex items-center justify-center gap-2"
            >
              <Check className="w-4 h-4" /> Öğünü Kaydet
            </button>
          </div>
        )}
      </div>
    </div>
  );
};