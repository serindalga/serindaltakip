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
  Trash2,
  StopCircle,
  Star
} from 'lucide-react';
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
  computeMilkMacros
} from '../services/apiClient';
import { DataSourceType } from '../types';
import {
  cleanFoodName,
  loadCachedFoods,
  normalizeSearchText,
  PortionUnit,
  resolveFoodPortions,
  saveFoodsToCache,
  searchOfflineFoods
} from '../data/turkishFoods';

interface Props {
  date: string;
  initialMeal: string;
  onClose: () => void;
  onSaved: () => void;
}

type OilPresetKey = Exclude<OilType, 'none'>;

interface PendingFoodItem {
  id: string;
  name: string;
  brand?: string;
  imageUrl?: string;
  estimated?: boolean;
  categoryHint?: string;
  units: PortionUnit[];
  unitName: string;
  quantity: number;
  grams: number;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  source: DataSourceType;
  isLiquid?: boolean;
  volumeMl?: number;
  basePer100g: { kcal: number; protein: number; carbs: number; fat: number };
  includeMilk?: boolean;
  milkType?: any;
  milkVolumeMl?: number;
  includeOil?: boolean;
  oilType?: OilPresetKey;
  oilGrams?: number;
}

const DEFAULT_MEALS = ['Kahvaltı', 'Öğle', 'Akşam', 'Ara Öğün', 'Öğün 1', 'Öğün 2', 'Öğün 3', 'Öğün 4', 'Öğün 5'];

function getCategoryEmoji(name: string, isLiquid?: boolean): string {
  const n = normalizeSearchText(name);
  if (
    n.includes('domates') ||
    n.includes('salatalik') ||
    n.includes('patates') ||
    n.includes('biber') ||
    n.includes('patlican') ||
    n.includes('kabak') ||
    n.includes('ispanak') ||
    n.includes('marul') ||
    n.includes('cilek') ||
    n.includes('elma') ||
    n.includes('muz') ||
    n.includes('kiraz') ||
    n.includes('uzum')
  ) {
    return '🍅';
  }
  if (
    n.includes('tavuk') ||
    n.includes('et') ||
    n.includes('biftek') ||
    n.includes('kiyma') ||
    n.includes('kofte') ||
    n.includes('balik') ||
    n.includes('somon') ||
    n.includes('yumurta')
  ) {
    return '🍗';
  }
  if (
    n.includes('ekmek') ||
    n.includes('simit') ||
    n.includes('lavas') ||
    n.includes('pilav') ||
    n.includes('makarna') ||
    n.includes('yulaf')
  ) {
    return '🍞';
  }
  if (isLiquid || n.includes('sut') || n.includes('ayran') || n.includes('kefir') || n.includes('peynir') || n.includes('yogurt')) {
    return '🥛';
  }
  return '🍽️';
}

function normalizeSource(raw: unknown): DataSourceType {
  const allowed: DataSourceType[] = ['Veritabanı', 'AI Tahmini', 'Etiket'];
  if (typeof raw === 'string' && (allowed as string[]).includes(raw)) {
    return raw as DataSourceType;
  }
  return 'Veritabanı';
}

function formatPortion(qty: number, unitName: string, total: number, isLiquid?: boolean): string {
  const suffix = isLiquid ? 'ml' : 'g';
  const rTotal = Math.round(total);
  if (unitName === 'gram' || unitName === 'ml') return `${rTotal} ${suffix}`;
  const qText = Number.isInteger(qty) ? String(qty) : qty.toFixed(1).replace(/\.0$/, '');
  return `${qText} ${unitName} (${rTotal} ${suffix})`;
}

const FoodThumb: React.FC<{ name: string; imageUrl?: string; isLiquid?: boolean }> = ({ name, imageUrl, isLiquid }) => {
  const [broken, setBroken] = useState(false);
  const emoji = getCategoryEmoji(name, isLiquid);
  if (imageUrl && !broken) {
    return (
      <img
        src={imageUrl}
        alt={name}
        onError={() => setBroken(true)}
        className="w-11 h-11 rounded-xl object-cover bg-zinc-900 border border-zinc-800 shrink-0"
      />
    );
  }
  return (
    <div className="w-11 h-11 rounded-xl bg-zinc-900 border border-zinc-800 flex items-center justify-center text-xl shrink-0">
      {emoji}
    </div>
  );
};

export const FoodLogger: React.FC<Props> = ({ date, initialMeal, onClose, onSaved }) => {
  const [meal, setMeal] = useState(initialMeal);
  const [customMealInput, setCustomMealInput] = useState('');
  const [mode, setMode] = useState<'search' | 'ai_search' | 'photo' | 'label' | 'quick'>('search');

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [customProducts, setCustomProducts] = useState<any[]>([]);
  const [savedMeals, setSavedMeals] = useState<any[]>([]);
  const [expandedMealId, setExpandedMealId] = useState<string | null>(null);
  const [removedTemplateItems, setRemovedTemplateItems] = useState<Record<string, number[]>>({});
  const [frequentFoods, setFrequentFoods] = useState<{ count: number; sample: any }[]>([]);

  const [aiText, setAiText] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [understoodText, setUnderstoodText] = useState('');

  const topContainerRef = useRef<HTMLDivElement | null>(null);
  const analysisSeqRef = useRef(0);
  const [recordingTarget, setRecordingTarget] = useState<'search' | 'ai_search' | null>(null);
  const speechRecRef = useRef<any>(null);
  const lastMediaRef = useRef<{ base64: string; mimeType: string } | null>(null);

  const [pendingItems, setPendingItems] = useState<PendingFoodItem[]>([]);
  const [draftMealItems, setDraftMealItems] = useState<PendingFoodItem[]>([]);
  const [pendingLabel, setPendingLabel] = useState<any>(null);

  useEffect(() => {
    void loadLocalLists();
    return () => {
      cancelActiveAiRequest();
      speechRecRef.current?.stop?.();
    };
  }, []);

  useEffect(() => {
    if (pendingItems.length > 0) {
      topContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [pendingItems.length]);

  function showToast(msg: string) {
    setToast(msg);
    window.setTimeout(() => setToast(''), 2600);
  }

  async function loadLocalLists() {
    const [prods, meals, allLogs] = await Promise.all([
      dbService.getCustomProducts(),
      dbService.getSavedMeals(),
      dbService.getAllFoodLogs()
    ]);

    const fixedProds = (prods || []).map((p: any) => {
      const cName = cleanFoodName(p.name);
      const portion = resolveFoodPortions({
        name: cName,
        categoryHint: p.categoryHint,
        servingGrams: p.servingSizeGrams || 100,
        isLiquid: p.isLiquid
      });
      return { ...p, name: cName, isLiquid: portion.isLiquid };
    });
    setCustomProducts(fixedProds);

    const fixedMeals = (meals || []).map((sm: any) => ({
      ...sm,
      items: (sm.items || []).map((it: any) => ({ ...it, name: cleanFoodName(it.name) }))
    }));
    setSavedMeals(fixedMeals);

    const map = new Map<string, { count: number; sample: any }>();
    for (const item of allLogs || []) {
      const c = cleanFoodName(item.name);
      const ex = map.get(c);
      if (ex) ex.count += 1;
      else map.set(c, { count: 1, sample: { ...item, name: c } });
    }
    setFrequentFoods(Array.from(map.values()).sort((a, b) => b.count - a.count).slice(0, 12));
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
    if (nextMode === 'ai_search') lastMediaRef.current = null;
  }

  function computeItem(item: PendingFoodItem): PendingFoodItem {
    const unitObj = item.units.find((u) => u.name === item.unitName) || item.units[item.units.length - 1];
    const total = Math.round(Math.max(0, item.quantity) * Math.max(0, unitObj.gramsOrMl) * 10) / 10;
    const ratio = total / 100;

    let kcal = item.basePer100g.kcal * ratio;
    let protein = item.basePer100g.protein * ratio;
    let carbs = item.basePer100g.carbs * ratio;
    let fat = item.basePer100g.fat * ratio;

    if (item.includeMilk && (item.milkVolumeMl || 0) > 0) {
      const m = computeMilkMacros(item.milkType || 'lactose_free', item.milkVolumeMl || 0);
      kcal += m.kcal;
      protein += m.protein;
      carbs += m.carbs;
      fat += m.fat;
    }

    if (item.includeOil && (item.oilGrams || 0) > 0) {
      const oilKey: OilPresetKey = item.oilType && item.oilType in OIL_PRESETS ? item.oilType : 'olive_oil';
      const preset = OIL_PRESETS[oilKey];
      const r = (item.oilGrams || 0) / 100;
      kcal += preset.per100g.kcal * r;
      protein += preset.per100g.protein * r;
      carbs += preset.per100g.carbs * r;
      fat += preset.per100g.fat * r;
    }

    return {
      ...item,
      unitName: unitObj.name,
      grams: total,
      volumeMl: item.isLiquid ? total : item.volumeMl,
      kcal: Math.round(kcal),
      protein: Number(protein.toFixed(1)),
      carbs: Number(carbs.toFixed(1)),
      fat: Number(fat.toFixed(1))
    };
  }

  function buildPendingFromRaw(i: any): PendingFoodItem {
    const cName = cleanFoodName(i.name);
    const g = Math.max(1, Number(i.grams || i.servingSizeGrams) || 100);
    const portion = resolveFoodPortions({
      name: cName,
      categoryHint: i.categoryHint,
      pieceGrams: i.pieceGrams,
      servingGrams: g,
      isLiquid: Boolean(i.isLiquid)
    });
    const per100g = i.per100g || {
      kcal: Math.round(((Number(i.kcal) || 0) / g) * 100),
      protein: Number((((Number(i.protein) || 0) / g) * 100).toFixed(1)),
      carbs: Number((((Number(i.carbs) || 0) / g) * 100).toFixed(1)),
      fat: Number((((Number(i.fat) || 0) / g) * 100).toFixed(1))
    };
    const defaultUnit = portion.units[0];
    return computeItem({
      id: crypto.randomUUID(),
      name: cName,
      brand: i.brand || '',
      imageUrl: i.imageUrl || '',
      estimated: Boolean(i.estimated),
      categoryHint: i.categoryHint,
      units: portion.units,
      unitName: defaultUnit.name,
      quantity: 1,
      grams: defaultUnit.gramsOrMl,
      kcal: Math.round(Number(i.kcal) || 0),
      protein: Number(i.protein) || 0,
      carbs: Number(i.carbs) || 0,
      fat: Number(i.fat) || 0,
      source: normalizeSource(i.source),
      isLiquid: portion.isLiquid,
      basePer100g: per100g,
      includeMilk: false,
      milkType: 'lactose_free',
      milkVolumeMl: 200,
      includeOil: false,
      oilType: 'olive_oil',
      oilGrams: 15
    });
  }

  function applyOfflineSearch(q: string) {
    const trimmed = q.trim();
    if (trimmed.length < 2) {
      setSearchResults([]);
      return [];
    }
    const hits = searchOfflineFoods(trimmed);
    setSearchResults(hits.slice(0, 60));
    return hits;
  }

  async function handleDatabaseSearch(e?: React.FormEvent) {
    if (e) e.preventDefault();
    const q = searchQuery.trim();
    if (q.length < 2) {
      setSearchResults([]);
      setError('Aramak için en az 2 harf yaz.');
      return;
    }
    const localHits = applyOfflineSearch(q);
    setError('');

    if (!navigator.onLine) {
      if (localHits.length === 0) setError('Katalogda eşleşme bulunamadı.');
      return;
    }

    setLoading(true);
    try {
      let queryForApi = q;
      if (localHits.length === 0) {
        try {
          const tr = await callAiApi(
            { action: 'analyze_food', text: `Translate Turkish food query to English keywords only: ${q}` },
            { timeoutMs: 8000, maxRetries: 0 }
          );
          if (tr?.understoodText) queryForApi = tr.understoodText;
        } catch {
          // çeviri başarısızsa orijinal sorgu
        }
      }

      const remote = await searchFoodDatabase({ query: queryForApi });
      const remoteItems = (remote || []).map((x: any) => ({
        ...x,
        name: cleanFoodName(x.name),
        source: 'Veritabanı' as DataSourceType
      }));

      if (remoteItems.length > 0) saveFoodsToCache(remoteItems);

      const merged = new Map<string, any>();
      for (const l of localHits) merged.set(normalizeSearchText(l.name), l);
      for (const rem of remoteItems) {
        const k = normalizeSearchText(rem.name);
        if (!merged.has(k)) merged.set(k, rem);
      }

      const list = Array.from(merged.values()).slice(0, 60);
      setSearchResults(list);
      if (list.length === 0) setError('Eşleşme bulunamadı.');
    } catch {
      if (localHits.length === 0) setError('Arama sırasında hata oluştu.');
    } finally {
      setLoading(false);
    }
  }

  async function runAiFoodAnalysis(overrideMedia?: { base64: string; mimeType: string } | null) {
    const seq = ++analysisSeqRef.current;
    const signal = startPhotoAnalysisSignal();
    setLoading(true);
    setError('');
    const mediaToSend = overrideMedia !== undefined ? overrideMedia : lastMediaRef.current;

    try {
      const res = await callAiApi(
        { action: 'analyze_food', text: aiText.trim() || undefined, mediaBase64: mediaToSend?.base64, mimeType: mediaToSend?.mimeType },
        { signal, timeoutMs: 20000, maxRetries: 0 }
      );
      if (seq !== analysisSeqRef.current) return;
      setUnderstoodText(res.understoodText || '');
      const built = (res.items || []).map((it: any) =>
        buildPendingFromRaw({
          ...it,
          source: 'AI Tahmini',
          categoryHint: it.categoryHint,
          pieceGrams: it.pieceGrams
        })
      );
      saveFoodsToCache(
        built.map((b: PendingFoodItem, idx: number) => ({
          id: `ai_${Date.now()}_${idx}`,
          name: b.name,
          brand: 'AI',
          source: 'AI Tahmini' as const,
          servingSizeGrams: 100,
          per100g: b.basePer100g
        }))
      );
      setPendingItems(built);
    } catch (err: any) {
      if (seq === analysisSeqRef.current) setError(err.message || 'AI araması başarısız.');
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
        name: cleanFoodName(res.name),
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

  async function saveItemToCustomProducts(item: any) {
    const cName = cleanFoodName(item.name);
    const g = Math.max(1, item.grams || 100);
    const per100g = item.basePer100g || {
      kcal: Math.round(((item.kcal || 0) / g) * 100),
      protein: Number((((item.protein || 0) / g) * 100).toFixed(1)),
      carbs: Number((((item.carbs || 0) / g) * 100).toFixed(1)),
      fat: Number((((item.fat || 0) / g) * 100).toFixed(1))
    };
    await dbService.saveCustomProduct({
      id: crypto.randomUUID(),
      name: cName,
      brand: item.brand || '',
      source: normalizeSource(item.source),
      servingSizeGrams: g,
      per100g,
      createdAt: Date.now()
    });
    await loadLocalLists();
    showToast(`"${cName}" kayıtlı ürünlere kaydedildi.`);
  }

  function toggleSpeechToText(target: 'search' | 'ai_search') {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (recordingTarget) {
      speechRecRef.current?.stop?.();
      setRecordingTarget(null);
      return;
    }
    if (!SpeechRecognition) {
      setError('Tarayıcı sesle yazmayı desteklemiyor.');
      return;
    }
    const rec = new SpeechRecognition();
    rec.lang = 'tr-TR';
    rec.interimResults = false;
    rec.onresult = (event: any) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      if (!transcript) return;
      if (target === 'search') {
        setSearchQuery(transcript);
        applyOfflineSearch(transcript);
      } else {
        setAiText((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };
    rec.onend = () => setRecordingTarget(null);
    rec.onerror = () => setRecordingTarget(null);
    speechRecRef.current = rec;
    setRecordingTarget(target);
    rec.start();
  }

  function patchPendingItem(id: string, updater: (prev: PendingFoodItem) => PendingFoodItem) {
    setPendingItems((prev) => prev.map((item) => (item.id === id ? computeItem(updater(item)) : item)));
  }

  async function saveDraftMealToDiary() {
    if (draftMealItems.length === 0) return;
    const activeMeal = customMealInput.trim() || meal;
    for (const item of draftMealItems) {
      const tag = item.estimated ? ' [tahmini]' : '';
      await dbService.addFoodLog({
        id: crypto.randomUUID(),
        date,
        meal: activeMeal,
        name: `${cleanFoodName(item.name)} — ${formatPortion(item.quantity, item.unitName, item.grams, item.isLiquid)}${tag}`,
        brand: item.brand,
        grams: Number(item.grams),
        kcal: Number(item.kcal),
        protein: Number(item.protein),
        carbs: Number(item.carbs),
        fat: Number(item.fat),
        source: normalizeSource(item.source),
        isLiquid: item.isLiquid,
        volumeMl: item.volumeMl,
        timestamp: Date.now()
      });
    }
    setDraftMealItems([]);
    onSaved();
    onClose();
  }

  return (
    <div ref={topContainerRef} className="fixed inset-0 z-50 bg-zinc-950 flex flex-col pt-safe pb-safe overflow-y-auto overflow-x-hidden max-w-full">
      <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-800 bg-zinc-900/95 sticky top-0 z-20 gap-2 min-w-0">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <h2 className="font-bold text-base text-white shrink-0">Besin Ekle</h2>
          <select
            value={meal}
            onChange={(e) => setMeal(e.target.value)}
            className="bg-zinc-950 border border-zinc-700 text-emerald-400 text-xs font-semibold px-2 py-1.5 rounded-xl outline-none max-w-[120px]"
          >
            {DEFAULT_MEALS.map((m) => (
              <option key={m} value={m}>{m}</option>
            ))}
          </select>
          <input
            type="text"
            value={customMealInput}
            onChange={(e) => setCustomMealInput(e.target.value)}
            placeholder="Öğün adı"
            className="bg-zinc-950 border border-zinc-700 text-xs text-zinc-200 px-2 py-1.5 rounded-xl w-24 min-w-0"
          />
        </div>
        <button
          type="button"
          onClick={() => {
            cancelActiveAiRequest();
            onClose();
          }}
          className="p-2 bg-zinc-800 border border-zinc-700 rounded-full text-zinc-200 shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="grid grid-cols-5 gap-1 p-2 bg-zinc-900 border-b border-zinc-800 text-[11px]">
        {(
          [
            ['search', 'Ara', Search],
            ['ai_search', 'AI Arama', Sparkles],
            ['photo', 'Fotoğraf', Camera],
            ['label', 'Etiket', Tag],
            ['quick', 'Kayıtlı', Bookmark]
          ] as const
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            onClick={() => switchMode(key)}
            className={`flex flex-col items-center py-2 rounded-xl min-w-0 ${
              mode === key ? 'bg-emerald-400 text-black font-bold' : 'text-zinc-400 hover:bg-zinc-800'
            }`}
          >
            <Icon className="w-4 h-4 mb-1" />
            <span className="truncate w-full text-center">{label}</span>
          </button>
        ))}
      </div>

      <div className="p-4 flex-1 space-y-4 min-w-0">
        {toast && (
          <div className="p-3 bg-emerald-950 border border-emerald-700 text-emerald-300 rounded-2xl text-xs font-semibold">
            {toast}
          </div>
        )}

        {loading && (
          <div className="p-3 bg-zinc-900 border border-emerald-400/50 rounded-2xl flex items-center justify-between text-xs text-emerald-400">
            <span className="flex items-center gap-2 font-semibold">
              <Loader2 className="w-4 h-4 animate-spin" /> Aranıyor...
            </span>
            <button
              type="button"
              onClick={stopCurrentAi}
              className="px-2.5 py-1 rounded-xl bg-rose-950 text-rose-300 border border-rose-700 font-bold flex items-center gap-1"
            >
              <StopCircle className="w-3.5 h-3.5" /> Durdur
            </button>
          </div>
        )}

        {error && (
          <div className="p-3 bg-red-950/60 border border-red-800 rounded-2xl text-red-200 text-xs">
            {error}
          </div>
        )}
        {understoodText && (
          <div className="p-3 bg-zinc-900 border border-zinc-700 rounded-2xl text-xs text-zinc-200">
            &quot;{understoodText}&quot;
          </div>
        )}

        {pendingItems.length > 0 && (
          <div className="space-y-3">
            {pendingItems.map((item) => (
              <div key={item.id} className="space-y-3 bg-zinc-900 p-4 rounded-2xl border border-emerald-400/50 min-w-0">
                <div className="flex items-start justify-between gap-2 min-w-0">
                  <div className="flex items-center gap-3 min-w-0">
                    <FoodThumb name={item.name} imageUrl={item.imageUrl} isLiquid={item.isLiquid} />
                    <div className="min-w-0">
                      <h3 className="font-bold text-white text-sm truncate">
                        {item.name} {item.estimated ? <span className="text-[10px] text-amber-400">(tahmini)</span> : null}
                      </h3>
                      <span className="text-[11px] text-emerald-400 font-semibold block">
                        {formatPortion(item.quantity, item.unitName, item.grams, item.isLiquid)} • {item.kcal} kcal
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void saveItemToCustomProducts(item)}
                    className="px-2.5 py-1.5 rounded-xl bg-zinc-950 border border-zinc-700 text-[11px] text-emerald-400 flex items-center gap-1 shrink-0"
                  >
                    <Star className="w-3 h-3" /> Kaydet
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="min-w-0">
                    <label className="text-[11px] text-zinc-400 block mb-1">Miktar</label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      value={item.quantity}
                      onChange={(e) =>
                        patchPendingItem(item.id, (prev) => ({
                          ...prev,
                          quantity: Math.max(0, Number(e.target.value) || 0)
                        }))
                      }
                      className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2.5 text-sm font-bold text-white min-w-0"
                    />
                    <div className="flex gap-1.5 mt-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          patchPendingItem(item.id, (prev) => ({
                            ...prev,
                            quantity: Number((prev.quantity * 0.5).toFixed(2))
                          }))
                        }
                        className="flex-1 py-2 rounded-xl text-xs border bg-zinc-950 text-zinc-200 border-zinc-700 font-semibold"
                      >
                        ½ katı
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          patchPendingItem(item.id, (prev) => ({
                            ...prev,
                            quantity: Number((prev.quantity * 2).toFixed(2))
                          }))
                        }
                        className="flex-1 py-2 rounded-xl text-xs border bg-zinc-950 text-zinc-200 border-zinc-700 font-semibold"
                      >
                        2 katı
                      </button>
                    </div>
                  </div>

                  <div className="min-w-0">
                    <label className="text-[11px] text-zinc-400 block mb-1">Ölçü</label>
                    <select
                      value={item.unitName}
                      onChange={(e) => patchPendingItem(item.id, (prev) => ({ ...prev, unitName: e.target.value }))}
                      className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2.5 text-sm font-bold text-white min-w-0"
                    >
                      {item.units.map((u) => (
                        <option key={u.name} value={u.name}>
                          {u.name} ({u.gramsOrMl} {item.isLiquid ? 'ml' : 'g'})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="bg-zinc-950/80 border border-zinc-800 rounded-xl p-2.5 space-y-2 text-xs">
                  <div className="flex flex-wrap gap-4">
                    <label className="flex items-center gap-1.5 text-zinc-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(item.includeMilk)}
                        onChange={(e) => patchPendingItem(item.id, (prev) => ({ ...prev, includeMilk: e.target.checked }))}
                        className="accent-emerald-400"
                      />
                      Süt / Sıvı eşliği
                    </label>
                    <label className="flex items-center gap-1.5 text-zinc-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(item.includeOil)}
                        onChange={(e) => patchPendingItem(item.id, (prev) => ({ ...prev, includeOil: e.target.checked }))}
                        className="accent-amber-400"
                      />
                      Yağ eşliği
                    </label>
                  </div>

                  {item.includeMilk && (
                    <div className="flex gap-2">
                      <select
                        value={item.milkType || 'lactose_free'}
                        onChange={(e) => patchPendingItem(item.id, (prev) => ({ ...prev, milkType: e.target.value }))}
                        className="flex-1 bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-white min-w-0"
                      >
                        {Object.entries(MILK_PRESETS).map(([k, v]: any) => (
                          <option key={k} value={k}>{v.label}</option>
                        ))}
                      </select>
                      <input
                        type="number"
                        value={item.milkVolumeMl ?? 200}
                        onChange={(e) => patchPendingItem(item.id, (prev) => ({ ...prev, milkVolumeMl: Number(e.target.value) || 0 }))}
                        className="w-20 bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-white text-center"
                      />
                    </div>
                  )}

                  {item.includeOil && (
                    <div className="flex gap-2">
                      <select
                        value={item.oilType || 'olive_oil'}
                        onChange={(e) => patchPendingItem(item.id, (prev) => ({ ...prev, oilType: e.target.value as OilPresetKey }))}
                        className="flex-1 bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-white min-w-0"
                      >
                        {(Object.entries(OIL_PRESETS) as [OilPresetKey, { label: string }][]).map(([k, v]) => (
                          <option key={k} value={k}>{v.label}</option>
                        ))}
                      </select>
                      <input
                        type="number"
                        value={item.oilGrams ?? 15}
                        onChange={(e) => patchPendingItem(item.id, (prev) => ({ ...prev, oilGrams: Number(e.target.value) || 0 }))}
                        className="w-20 bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-white text-center"
                      />
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-4 gap-1.5 text-center bg-zinc-950 rounded-xl p-2 text-xs">
                  <div><span className="text-[10px] text-zinc-400 block">Kcal</span><strong className="text-emerald-400">{item.kcal}</strong></div>
                  <div><span className="text-[10px] text-zinc-400 block">Protein</span><strong className="text-blue-400">{item.protein}g</strong></div>
                  <div><span className="text-[10px] text-zinc-400 block">Karb</span><strong className="text-amber-400">{item.carbs}g</strong></div>
                  <div><span className="text-[10px] text-zinc-400 block">Yağ</span><strong className="text-rose-400">{item.fat}g</strong></div>
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setPendingItems((prev) => prev.filter((x) => x.id !== item.id))}
                    className="flex-1 py-3 bg-zinc-800 text-zinc-300 font-semibold rounded-2xl text-sm"
                  >
                    Vazgeç
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDraftMealItems((prev) => [...prev, item]);
                      setPendingItems((prev) => prev.filter((x) => x.id !== item.id));
                      showToast(`"${item.name}" öğüne eklendi.`);
                    }}
                    className="flex-[2] py-3 bg-emerald-400 text-black font-bold rounded-2xl text-sm flex items-center justify-center gap-2"
                  >
                    <Plus className="w-4 h-4" /> Öğüne Ekle
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {mode === 'search' && pendingItems.length === 0 && (
          <div className="space-y-3 min-w-0">
            <form onSubmit={(e) => void handleDatabaseSearch(e)} className="flex gap-2 min-w-0">
              <div className="relative flex-1 min-w-0">
                <input
                  type="text"
                  placeholder="En az 2 harf yaz (domates, cilek...)"
                  value={searchQuery}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSearchQuery(val);
                    applyOfflineSearch(val);
                  }}
                  className="w-full bg-zinc-900 border border-zinc-700 rounded-2xl px-3.5 py-3 pr-10 text-sm text-white outline-none focus:border-emerald-400 min-w-0"
                />
                <button
                  type="button"
                  onClick={() => toggleSpeechToText('search')}
                  className={`absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-xl ${
                    recordingTarget === 'search' ? 'bg-red-500 text-white' : 'text-emerald-400'
                  }`}
                >
                  {recordingTarget === 'search' ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                </button>
              </div>
              <button type="submit" className="px-4 bg-emerald-400 text-black font-bold rounded-2xl text-sm shrink-0">
                Ara
              </button>
            </form>

            {searchQuery.trim().length < 2 && (
              <div className="text-xs text-zinc-400 bg-zinc-900/70 border border-zinc-800 rounded-2xl p-4 text-center">
                Arama sonuçlarını görmek için en az 2 harf yaz.
              </div>
            )}

            {searchResults.map((item) => (
              <div key={item.id} className="p-3 bg-zinc-900 border border-zinc-800 rounded-2xl flex justify-between items-center gap-2 min-w-0">
                <button type="button" onClick={() => setPendingItems([buildPendingFromRaw(item)])} className="flex-1 text-left flex items-center gap-3 min-w-0">
                  <FoodThumb name={item.name} imageUrl={item.imageUrl} isLiquid={item.isLiquid} />
                  <div className="min-w-0">
                    <div className="font-semibold text-sm text-white truncate">
                      {cleanFoodName(item.name)} {item.estimated ? <span className="text-[10px] text-amber-400">(tahmini)</span> : null}
                    </div>
                    <div className="text-xs text-zinc-400 truncate">
                      {item.brand} • 100{item.isLiquid ? 'ml' : 'g'}: {item.per100g.kcal} kcal
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => void saveItemToCustomProducts(item)}
                  className="p-2 rounded-xl bg-zinc-950 border border-zinc-700 text-emerald-400 shrink-0"
                >
                  <Star className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}

        {mode === 'ai_search' && pendingItems.length === 0 && (
          <div className="space-y-3">
            <div className="relative">
              <textarea
                rows={3}
                placeholder="Örn: 2 haşlanmış patates, 1 kase çilek..."
                value={aiText}
                onChange={(e) => setAiText(e.target.value)}
                className="w-full bg-zinc-900 border border-zinc-700 rounded-2xl p-3.5 pr-12 text-sm text-white outline-none focus:border-emerald-400"
              />
              <button
                type="button"
                onClick={() => toggleSpeechToText('ai_search')}
                className={`absolute right-2.5 top-2.5 p-2 rounded-xl border ${
                  recordingTarget === 'ai_search' ? 'bg-red-500 text-white border-red-400' : 'bg-zinc-950 text-emerald-400 border-zinc-700'
                }`}
              >
                {recordingTarget === 'ai_search' ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>
            </div>
            <button
              type="button"
              disabled={loading || !aiText.trim()}
              onClick={() => void runAiFoodAnalysis()}
              className="w-full py-3.5 bg-emerald-400 disabled:opacity-50 text-black font-bold rounded-2xl flex items-center justify-center gap-2"
            >
              <Sparkles className="w-5 h-5" /> AI ile Ara
            </button>
          </div>
        )}

        {mode === 'photo' && pendingItems.length === 0 && (
          <label className="block border-2 border-dashed border-zinc-700 rounded-2xl p-8 bg-zinc-900 text-center cursor-pointer hover:border-emerald-400">
            <Camera className="w-10 h-10 text-emerald-400 mx-auto mb-2" />
            <span className="font-semibold text-sm text-white block">Yemek Fotoğrafı Seç</span>
            <input type="file" accept="image/*" capture="environment" onChange={(e) => void handleFoodPhotoUpload(e)} className="hidden" />
          </label>
        )}

        {mode === 'label' && pendingItems.length === 0 && (
          <div className="space-y-3">
            {!pendingLabel ? (
              <label className="block border-2 border-dashed border-zinc-700 rounded-2xl p-8 bg-zinc-900 text-center cursor-pointer hover:border-emerald-400">
                <Tag className="w-10 h-10 text-emerald-400 mx-auto mb-2" />
                <span className="font-semibold text-sm text-white block">Etiket Fotoğrafı Seç</span>
                <input type="file" accept="image/*" capture="environment" onChange={(e) => void handleLabelPhotoUpload(e)} className="hidden" />
              </label>
            ) : (
              <div className="bg-zinc-900 border border-emerald-400/50 rounded-2xl p-4 space-y-3">
                <input
                  type="text"
                  value={pendingLabel.name}
                  onChange={(e) => setPendingLabel({ ...pendingLabel, name: e.target.value })}
                  className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2 text-sm text-white"
                />
                <div className="flex gap-2">
                  <button type="button" onClick={() => setPendingLabel(null)} className="flex-1 py-3 bg-zinc-800 text-zinc-300 font-semibold rounded-2xl text-sm">
                    Vazgeç
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await saveItemToCustomProducts(pendingLabel);
                      setPendingLabel(null);
                    }}
                    className="flex-[2] py-3 bg-emerald-400 text-black font-bold rounded-2xl text-sm"
                  >
                    Kayıtlı Ürünlerime Ekle
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {mode === 'quick' && pendingItems.length === 0 && (
          <div className="space-y-3 min-w-0">
            {customProducts.map((cp) => (
              <div key={cp.id} className="p-3 bg-zinc-900 border border-zinc-800 rounded-2xl flex justify-between items-center gap-2 min-w-0">
                <button type="button" onClick={() => setPendingItems([buildPendingFromRaw(cp)])} className="flex-1 text-left flex items-center gap-3 min-w-0">
                  <FoodThumb name={cp.name} isLiquid={cp.isLiquid} />
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-white truncate">{cleanFoodName(cp.name)}</div>
                    <div className="text-[11px] text-zinc-400">100g: {cp.per100g.kcal} kcal</div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await dbService.deleteCustomProduct(cp.id);
                    await loadLocalLists();
                  }}
                  className="p-1.5 text-rose-400 shrink-0"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}

            {savedMeals.map((sm) => {
              const isOpen = expandedMealId === sm.id;
              const removed = new Set(removedTemplateItems[sm.id] || []);
              const visibleItems = sm.items.filter((_: any, idx: number) => !removed.has(idx));
              return (
                <div key={sm.id} className="bg-zinc-900 border border-zinc-800 rounded-2xl overflow-hidden">
                  <div className="p-3 flex items-center justify-between gap-2 min-w-0">
                    <button type="button" onClick={() => setExpandedMealId(isOpen ? null : sm.id)} className="flex-1 text-left flex items-center gap-2 min-w-0">
                      {isOpen ? <ChevronDown className="w-4 h-4 text-emerald-400 shrink-0" /> : <ChevronRight className="w-4 h-4 text-zinc-400 shrink-0" />}
                      <div className="min-w-0">
                        <div className="font-semibold text-sm text-white truncate">{sm.name}</div>
                        <div className="text-[11px] text-zinc-400">{visibleItems.length} ürün</div>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingItems(visibleItems.map((i: any) => buildPendingFromRaw(i)))}
                      className="px-2.5 py-1.5 bg-emerald-400 text-black font-bold rounded-xl text-xs shrink-0"
                    >
                      Seç
                    </button>
                  </div>
                  {isOpen && (
                    <div className="divide-y divide-zinc-800/70 border-t border-zinc-800 bg-zinc-950/50">
                      {sm.items.map((it: any, idx: number) =>
                        removed.has(idx) ? null : (
                          <div key={idx} className="px-3 py-2 flex items-center justify-between gap-2 text-xs min-w-0">
                            <span className="text-zinc-200 truncate">
                              {cleanFoodName(it.name)} ({it.grams}g)
                            </span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  const built = buildPendingFromRaw(it);
                                  setDraftMealItems((prev) => [...prev, built]);
                                  showToast(`"${built.name}" öğüne eklendi.`);
                                }}
                                className="px-2 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-semibold"
                              >
                                Ekle
                              </button>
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
                          </div>
                        )
                      )}
                    </div>
                  )}
                </div>
              );
            })}

            {frequentFoods.filter((x) => x.count >= 3).map(({ count, sample }) => (
              <div key={sample.id} className="p-3 bg-zinc-900 border border-zinc-800 rounded-2xl flex justify-between items-center gap-2 min-w-0">
                <button type="button" onClick={() => setPendingItems([buildPendingFromRaw(sample)])} className="flex-1 text-left flex items-center gap-3 min-w-0">
                  <FoodThumb name={sample.name} isLiquid={sample.isLiquid} />
                  <div className="min-w-0">
                    <div className="text-sm text-white truncate">{sample.name}</div>
                    <div className="text-[11px] text-zinc-400">{count} kez eklendi</div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => void saveItemToCustomProducts(sample)}
                  className="px-2 py-1 rounded-xl bg-zinc-950 border border-zinc-700 text-[10px] text-emerald-400 flex items-center gap-1 shrink-0"
                >
                  <Star className="w-3 h-3" /> Kayıtlı Yap
                </button>
              </div>
            ))}
          </div>
        )}

        {draftMealItems.length > 0 && (
          <div className="bg-zinc-900 border border-emerald-500/40 rounded-2xl p-3.5 space-y-2.5">
            <div className="flex justify-between items-center text-xs">
              <span className="font-bold text-emerald-300">Eklenecek Öğün ({draftMealItems.length} ürün)</span>
              <span className="font-extrabold text-white">{Math.round(draftMealItems.reduce((s, x) => s + x.kcal, 0))} kcal</span>
            </div>
            <div className="space-y-1.5 max-h-40 overflow-y-auto">
              {draftMealItems.map((d) => (
                <div key={d.id} className="flex justify-between items-center text-xs bg-zinc-950 px-2.5 py-1.5 rounded-xl min-w-0">
                  <span className="text-zinc-200 truncate">
                    {d.name} • {formatPortion(d.quantity, d.unitName, d.grams, d.isLiquid)} • {d.kcal} kcal
                  </span>
                  <button type="button" onClick={() => setDraftMealItems((p) => p.filter((x) => x.id !== d.id))} className="text-rose-400 ml-2 shrink-0">
                    ×
                  </button>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() => void saveDraftMealToDiary()}
              className="w-full py-3 bg-gradient-to-r from-emerald-400 to-teal-300 text-black font-extrabold rounded-2xl text-sm flex items-center justify-center gap-2"
            >
              <Check className="w-4 h-4" /> Öğünü Kaydet
            </button>
          </div>
        )}
      </div>
    </div>
  );
};