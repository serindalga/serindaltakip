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
  Star,
  ShoppingBag,
  AlertTriangle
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
import { DataSourceType, FoodLogEntry } from '../types';
import {
  cleanFoodName,
  normalizeSearchText,
  PortionUnit,
  resolveFoodPortions,
  saveFoodsToCache,
  searchOfflineFoods
} from '../data/turkishFoods';

export interface BasketItem {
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
  oilType?: Exclude<OilType, 'none'>;
  oilGrams?: number;
}

interface Props {
  date: string;
  mealId: string;
  initialMeal: string;
  existingMealLogs?: FoodLogEntry[];
  onClose: () => void;
  onSaved: () => void;
}

const DEFAULT_MEALS = [
  'Kahvaltı',
  'Öğle',
  'Akşam',
  'Ara Öğün',
  'Öğün 1',
  'Öğün 2',
  'Öğün 3',
  'Öğün 4',
  'Öğün 5'
];
const LAST_PORTION_KEY = 'makrotakip_last_portion_v1';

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

export function computeBasketItem(item: BasketItem): BasketItem {
  const unitObj =
    item.units.find((u) => u.name === item.unitName) || item.units[item.units.length - 1];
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
    const oilKey = item.oilType && item.oilType in OIL_PRESETS ? item.oilType : 'olive_oil';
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

export function buildBasketItemFromRaw(raw: any): BasketItem {
  const cName = cleanFoodName(raw.name);
  const g = Math.max(1, Number(raw.grams || raw.servingSizeGrams) || 100);
  const portion = resolveFoodPortions({
    name: cName,
    categoryHint: raw.categoryHint,
    pieceGrams: raw.pieceGrams,
    servingGrams: g,
    isLiquid: Boolean(raw.isLiquid)
  });
  const per100g = raw.per100g || {
    kcal: Math.round(((Number(raw.kcal) || 0) / g) * 100),
    protein: Number((((Number(raw.protein) || 0) / g) * 100).toFixed(1)),
    carbs: Number((((Number(raw.carbs) || 0) / g) * 100).toFixed(1)),
    fat: Number((((Number(raw.fat) || 0) / g) * 100).toFixed(1))
  };

  let lastMap: Record<string, { unitName: string; quantity: number }> = {};
  try {
    lastMap = JSON.parse(localStorage.getItem(LAST_PORTION_KEY) || '{}');
  } catch {
    // depolama okunamazsa varsayılana dön
  }

  const key = normalizeSearchText(cName);
  const saved = lastMap[key];
  const matchedUnit = saved ? portion.units.find((u) => u.name === saved.unitName) : undefined;
  const defaultUnit = matchedUnit || portion.units[0];
  const defaultQty = matchedUnit && saved ? saved.quantity : 1;

  return computeBasketItem({
    id: crypto.randomUUID(),
    name: cName,
    brand: raw.brand || '',
    imageUrl: raw.imageUrl || '',
    estimated: Boolean(raw.estimated),
    categoryHint: raw.categoryHint,
    units: portion.units,
    unitName: defaultUnit.name,
    quantity: defaultQty,
    grams: defaultUnit.gramsOrMl,
    kcal: Math.round(Number(raw.kcal) || 0),
    protein: Number(raw.protein) || 0,
    carbs: Number(raw.carbs) || 0,
    fat: Number(raw.fat) || 0,
    source: normalizeSource(raw.source),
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

function saveLastPortion(item: BasketItem) {
  try {
    const map = JSON.parse(localStorage.getItem(LAST_PORTION_KEY) || '{}');
    map[normalizeSearchText(item.name)] = { unitName: item.unitName, quantity: item.quantity };
    localStorage.setItem(LAST_PORTION_KEY, JSON.stringify(map));
  } catch {
    // depolama yazılamazsa atla
  }
}

function getCategoryEmoji(name: string, isLiquid?: boolean): string {
  const n = normalizeSearchText(name);
  if (
    n.includes('domates') ||
    n.includes('salatalik') ||
    n.includes('patates') ||
    n.includes('cilek') ||
    n.includes('elma') ||
    n.includes('muz')
  ) {
    return '🍅';
  }
  if (
    n.includes('tavuk') ||
    n.includes('et') ||
    n.includes('biftek') ||
    n.includes('balik') ||
    n.includes('yumurta')
  ) {
    return '🍗';
  }
  if (
    n.includes('ekmek') ||
    n.includes('simit') ||
    n.includes('pilav') ||
    n.includes('makarna')
  ) {
    return '🍞';
  }
  if (
    isLiquid ||
    n.includes('sut') ||
    n.includes('ayran') ||
    n.includes('peynir') ||
    n.includes('yogurt')
  ) {
    return '🥛';
  }
  return '🍽️';
}

const FoodThumb: React.FC<{ name: string; imageUrl?: string; isLiquid?: boolean }> = ({
  name,
  imageUrl,
  isLiquid
}) => {
  const [broken, setBroken] = useState(false);
  if (imageUrl && !broken) {
    return (
      <img
        src={imageUrl}
        alt={name}
        onError={() => setBroken(true)}
        className="w-11 h-11 rounded-xl object-cover bg-zinc-950 border border-zinc-800 shrink-0"
      />
    );
  }
  return (
    <div className="w-11 h-11 rounded-xl bg-zinc-950 border border-zinc-800 flex items-center justify-center text-xl shrink-0">
      {getCategoryEmoji(name, isLiquid)}
    </div>
  );
};

export const FoodLogger: React.FC<Props> = ({
  date,
  initialMeal,
  existingMealLogs = [],
  onClose,
  onSaved
}) => {
  const [mealName, setMealName] = useState(initialMeal);
  const [mode, setMode] = useState<'search' | 'ai_search' | 'photo' | 'label' | 'quick'>('search');

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [aiText, setAiText] = useState('');
  const [aiResults, setAiResults] = useState<BasketItem[]>([]);
  const [photoResults, setPhotoResults] = useState<BasketItem[]>([]);
  const [understoodText, setUnderstoodText] = useState('');
  const [pendingLabel, setPendingLabel] = useState<any>(null);

  const [customProducts, setCustomProducts] = useState<any[]>([]);
  const [savedMeals, setSavedMeals] = useState<any[]>([]);
  const [expandedMealId, setExpandedMealId] = useState<string | null>(null);
  const [templateDrafts, setTemplateDrafts] = useState<Record<string, BasketItem[]>>({});

  const [activeEditor, setActiveEditor] = useState<BasketItem | null>(null);
  const [basket, setBasket] = useState<BasketItem[]>([]);
  const [basketOpen, setBasketOpen] = useState(false);
  const [duplicateWarning, setDuplicateWarning] = useState<{
    item: BasketItem;
    onConfirm: () => void;
  } | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [recordingTarget, setRecordingTarget] = useState<'search' | 'ai_search' | null>(null);

  const topRef = useRef<HTMLDivElement | null>(null);
  const seqRef = useRef(0);
  const speechRef = useRef<any>(null);
  const lastMediaRef = useRef<{ base64: string; mimeType: string } | null>(null);

  useEffect(() => {
    void loadLocalLists();
    return () => {
      cancelActiveAiRequest();
      speechRef.current?.stop?.();
    };
  }, []);

  useEffect(() => {
    if (activeEditor) topRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  }, [activeEditor]);

  function showToast(msg: string) {
    setToast(msg);
    window.setTimeout(() => setToast(''), 2500);
  }

  async function loadLocalLists() {
    const [prods, meals] = await Promise.all([
      dbService.getCustomProducts(),
      dbService.getSavedMeals()
    ]);
    setCustomProducts(prods || []);
    setSavedMeals(meals || []);
    const drafts: Record<string, BasketItem[]> = {};
    for (const sm of meals || []) {
      drafts[sm.id] = (sm.items || []).map((it: any) => buildBasketItemFromRaw(it));
    }
    setTemplateDrafts(drafts);
  }

  function addToBasketWithCheck(item: BasketItem) {
    const computed = computeBasketItem(item);
    saveLastPortion(computed);
    const key = normalizeSearchText(computed.name);
    const exists = basket.some((b) => normalizeSearchText(b.name) === key);
    const commit = () => {
      setBasket((prev) => [...prev, { ...computed, id: crypto.randomUUID() }]);
      setActiveEditor(null);
      setDuplicateWarning(null);
      showToast(`"${computed.name}" sepete eklendi.`);
    };
    if (exists) {
      setDuplicateWarning({ item: computed, onConfirm: commit });
      return;
    }
    commit();
  }

  function applyOfflineSearch(q: string) {
    const t = q.trim();
    if (t.length < 2) {
      setSearchResults([]);
      return [];
    }
    const hits = searchOfflineFoods(t).slice(0, 60);
    setSearchResults(hits);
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
    if (!navigator.onLine) return;
    setLoading(true);
    try {
      const remote = await searchFoodDatabase({ query: q });
      const remoteItems = (remote || []).map((x: any) => ({
        ...x,
        name: cleanFoodName(x.name),
        source: 'Veritabanı' as DataSourceType
      }));
      if (remoteItems.length > 0) saveFoodsToCache(remoteItems);
      const merged = new Map<string, any>();
      for (const l of localHits) merged.set(normalizeSearchText(l.name), l);
      for (const r of remoteItems) {
        const k = normalizeSearchText(r.name);
        if (!merged.has(k)) merged.set(k, r);
      }
      setSearchResults(Array.from(merged.values()).slice(0, 60));
    } finally {
      setLoading(false);
    }
  }

  async function runAiFoodAnalysis(media?: { base64: string; mimeType: string } | null) {
    const seq = ++seqRef.current;
    const signal = startPhotoAnalysisSignal();
    setLoading(true);
    setError('');
    const targetMedia = media !== undefined ? media : lastMediaRef.current;
    try {
      const res = await callAiApi(
        {
          action: 'analyze_food',
          text: aiText.trim() || undefined,
          mediaBase64: targetMedia?.base64,
          mimeType: targetMedia?.mimeType
        },
        { signal, timeoutMs: 20000, maxRetries: 0 }
      );
      if (seq !== seqRef.current) return;
      setUnderstoodText(res.understoodText || '');
      const built = (res.items || []).map((it: any) =>
        buildBasketItemFromRaw({ ...it, source: 'AI Tahmini' })
      );
      if (targetMedia) setPhotoResults(built);
      else setAiResults(built);
    } catch (err: any) {
      if (seq === seqRef.current) setError(err.message || 'AI analizi başarısız.');
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }

  async function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>, kind: 'food' | 'label') {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setLoading(true);
    setError('');
    try {
      const compressed = await compressImageToBase64(file, 768);
      if (kind === 'food') {
        lastMediaRef.current = compressed;
        await runAiFoodAnalysis(compressed);
      } else {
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
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function saveToCustom(item: any) {
    const cName = cleanFoodName(item.name);
    const g = Math.max(1, item.grams || item.servingSizeGrams || 100);
    const per100g = item.basePer100g ||
      item.per100g || {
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
    showToast(`"${cName}" kayıtlı ürünlere eklendi.`);
  }

  function toggleSpeech(target: 'search' | 'ai_search') {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (recordingTarget) {
      speechRef.current?.stop?.();
      setRecordingTarget(null);
      return;
    }
    if (!SR) {
      setError('Tarayıcı sesle yazmayı desteklemiyor.');
      return;
    }
    const rec = new SR();
    rec.lang = 'tr-TR';
    rec.onresult = (ev: any) => {
      const t = ev.results?.[0]?.[0]?.transcript || '';
      if (!t) return;
      if (target === 'search') {
        setSearchQuery(t);
        applyOfflineSearch(t);
      } else {
        setAiText((p) => (p ? `${p} ${t}` : t));
      }
    };
    rec.onend = () => setRecordingTarget(null);
    rec.onerror = () => setRecordingTarget(null);
    speechRef.current = rec;
    setRecordingTarget(target);
    rec.start();
  }

  async function saveBasketToDiary() {
    if (basket.length === 0) return;
    const activeMeal = mealName.trim() || initialMeal;
    for (const item of basket) {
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
    setBasket([]);
    onSaved();
    onClose();
  }

  const basketKeys = new Set(basket.map((b) => normalizeSearchText(b.name)));
  const totalBasketKcal = Math.round(basket.reduce((s, x) => s + x.kcal, 0));

  function handleRequestClose() {
    if (basket.length > 0) {
      setConfirmClose(true);
    } else {
      cancelActiveAiRequest();
      onClose();
    }
  }

  return (
    <div
      ref={topRef}
      className="fixed inset-0 z-50 bg-zinc-950 flex flex-col pt-safe pb-safe overflow-y-auto overflow-x-hidden max-w-full"
    >
      <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-800 bg-zinc-900/95 sticky top-0 z-20 gap-2">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <h2 className="font-bold text-base text-white shrink-0">Besin Ekle</h2>
          <select
            value={mealName}
            onChange={(e) => setMealName(e.target.value)}
            className="bg-zinc-950 border border-zinc-700 text-emerald-400 text-xs font-semibold px-2 py-1.5 rounded-xl outline-none max-w-[115px]"
          >
            {DEFAULT_MEALS.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
          <input
            type="text"
            value={mealName}
            onChange={(e) => setMealName(e.target.value)}
            placeholder="Öğün adı"
            className="bg-zinc-950 border border-zinc-700 text-xs text-zinc-200 px-2 py-1.5 rounded-xl min-w-0 flex-1"
          />
        </div>
        <button
          type="button"
          onClick={handleRequestClose}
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
            onClick={() => {
              setMode(key);
              setError('');
              setActiveEditor(null);
            }}
            className={`flex flex-col items-center py-2 rounded-xl min-w-0 ${
              mode === key ? 'bg-emerald-400 text-black font-bold' : 'text-zinc-400 hover:bg-zinc-800'
            }`}
          >
            <Icon className="w-4 h-4 mb-1" />
            <span className="truncate w-full text-center">{label}</span>
          </button>
        ))}
      </div>

      <div className="p-4 pb-28 flex-1 space-y-4 min-w-0">
        {toast && (
          <div className="p-3 bg-emerald-950 border border-emerald-700 text-emerald-300 rounded-2xl text-xs font-semibold">
            {toast}
          </div>
        )}
        {loading && (
          <div className="p-3 bg-zinc-900 border border-emerald-400/50 rounded-2xl flex items-center justify-between text-xs text-emerald-400">
            <span className="flex items-center gap-2 font-semibold">
              <Loader2 className="w-4 h-4 animate-spin" /> İşleniyor...
            </span>
            <button
              type="button"
              onClick={() => {
                seqRef.current += 1;
                cancelActiveAiRequest();
                setLoading(false);
              }}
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

        {activeEditor && (
          <div className="space-y-3 bg-zinc-900 p-4 rounded-2xl border border-emerald-400/60">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-3 min-w-0">
                <FoodThumb
                  name={activeEditor.name}
                  imageUrl={activeEditor.imageUrl}
                  isLiquid={activeEditor.isLiquid}
                />
                <div className="min-w-0">
                  <h3 className="font-bold text-white text-sm truncate">{activeEditor.name}</h3>
                  <span className="text-[11px] text-emerald-400 font-semibold block">
                    {formatPortion(
                      activeEditor.quantity,
                      activeEditor.unitName,
                      activeEditor.grams,
                      activeEditor.isLiquid
                    )}{' '}
                    • {activeEditor.kcal} kcal
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void saveToCustom(activeEditor)}
                className="px-2.5 py-1.5 rounded-xl bg-zinc-950 border border-zinc-700 text-[11px] text-emerald-400 flex items-center gap-1 shrink-0"
              >
                <Star className="w-3 h-3" /> Kaydet
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[11px] text-zinc-400 block mb-1">Miktar</label>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  value={activeEditor.quantity}
                  onChange={(e) =>
                    setActiveEditor(
                      computeBasketItem({
                        ...activeEditor,
                        quantity: Math.max(0, Number(e.target.value) || 0)
                      })
                    )
                  }
                  className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2.5 text-sm font-bold text-white"
                />
                <div className="flex gap-1.5 mt-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setActiveEditor(
                        computeBasketItem({
                          ...activeEditor,
                          quantity: Number((activeEditor.quantity * 0.5).toFixed(2))
                        })
                      )
                    }
                    className="flex-1 py-2 rounded-xl text-xs border bg-zinc-950 text-zinc-200 border-zinc-700 font-semibold"
                  >
                    ½ katı
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setActiveEditor(
                        computeBasketItem({
                          ...activeEditor,
                          quantity: Number((activeEditor.quantity * 2).toFixed(2))
                        })
                      )
                    }
                    className="flex-1 py-2 rounded-xl text-xs border bg-zinc-950 text-zinc-200 border-zinc-700 font-semibold"
                  >
                    2 katı
                  </button>
                </div>
              </div>
              <div>
                <label className="text-[11px] text-zinc-400 block mb-1">Ölçü</label>
                <select
                  value={activeEditor.unitName}
                  onChange={(e) =>
                    setActiveEditor(
                      computeBasketItem({ ...activeEditor, unitName: e.target.value })
                    )
                  }
                  className="w-full bg-zinc-950 border border-zinc-700 rounded-xl px-3 py-2.5 text-sm font-bold text-white"
                >
                  {activeEditor.units.map((u) => (
                    <option key={u.name} value={u.name}>
                      {u.name} ({u.gramsOrMl} {activeEditor.isLiquid ? 'ml' : 'g'})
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
                    checked={Boolean(activeEditor.includeMilk)}
                    onChange={(e) =>
                      setActiveEditor(
                        computeBasketItem({ ...activeEditor, includeMilk: e.target.checked })
                      )
                    }
                    className="accent-emerald-400"
                  />
                  Süt / Sıvı eşliği
                </label>
                <label className="flex items-center gap-1.5 text-zinc-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(activeEditor.includeOil)}
                    onChange={(e) =>
                      setActiveEditor(
                        computeBasketItem({ ...activeEditor, includeOil: e.target.checked })
                      )
                    }
                    className="accent-amber-400"
                  />
                  Yağ eşliği
                </label>
              </div>
              {activeEditor.includeMilk && (
                <div className="flex gap-2">
                  <select
                    value={activeEditor.milkType || 'lactose_free'}
                    onChange={(e) =>
                      setActiveEditor(
                        computeBasketItem({ ...activeEditor, milkType: e.target.value })
                      )
                    }
                    className="flex-1 bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-white"
                  >
                    {Object.entries(MILK_PRESETS).map(([k, v]: any) => (
                      <option key={k} value={k}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    value={activeEditor.milkVolumeMl ?? 200}
                    onChange={(e) =>
                      setActiveEditor(
                        computeBasketItem({
                          ...activeEditor,
                          milkVolumeMl: Number(e.target.value) || 0
                        })
                      )
                    }
                    className="w-20 bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-white text-center"
                  />
                </div>
              )}
              {activeEditor.includeOil && (
                <div className="flex gap-2">
                  <select
                    value={activeEditor.oilType || 'olive_oil'}
                    onChange={(e) =>
                      setActiveEditor(
                        computeBasketItem({ ...activeEditor, oilType: e.target.value as any })
                      )
                    }
                    className="flex-1 bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-white"
                  >
                    {Object.entries(OIL_PRESETS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    value={activeEditor.oilGrams ?? 15}
                    onChange={(e) =>
                      setActiveEditor(
                        computeBasketItem({
                          ...activeEditor,
                          oilGrams: Number(e.target.value) || 0
                        })
                      )
                    }
                    className="w-20 bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-white text-center"
                  />
                </div>
              )}
            </div>

            <div className="grid grid-cols-4 gap-1.5 text-center bg-zinc-950 rounded-xl p-2 text-xs">
              <div>
                <span className="text-[10px] text-zinc-400 block">Kcal</span>
                <strong className="text-emerald-400">{activeEditor.kcal}</strong>
              </div>
              <div>
                <span className="text-[10px] text-zinc-400 block">Protein</span>
                <strong className="text-blue-400">{activeEditor.protein}g</strong>
              </div>
              <div>
                <span className="text-[10px] text-zinc-400 block">Karb</span>
                <strong className="text-amber-400">{activeEditor.carbs}g</strong>
              </div>
              <div>
                <span className="text-[10px] text-zinc-400 block">Yağ</span>
                <strong className="text-rose-400">{activeEditor.fat}g</strong>
              </div>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setActiveEditor(null)}
                className="flex-1 py-3 bg-zinc-800 text-zinc-300 font-semibold rounded-2xl text-sm"
              >
                Vazgeç
              </button>
              <button
                type="button"
                onClick={() => addToBasketWithCheck(activeEditor)}
                className="flex-[2] py-3 bg-emerald-400 text-black font-bold rounded-2xl text-sm flex items-center justify-center gap-2"
              >
                <Plus className="w-4 h-4" /> Sepete Ekle
              </button>
            </div>
          </div>
        )}

        {mode === 'search' && (
          <div className="space-y-3">
            <form onSubmit={(e) => void handleDatabaseSearch(e)} className="flex gap-2">
              <div className="relative flex-1 min-w-0">
                <input
                  type="text"
                  placeholder="En az 2 harf yaz (domates, cilek...)"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    applyOfflineSearch(e.target.value);
                  }}
                  className="w-full bg-zinc-900 border border-zinc-700 rounded-2xl px-3.5 py-3 pr-10 text-sm text-white outline-none focus:border-emerald-400"
                />
                <button
                  type="button"
                  onClick={() => toggleSpeech('search')}
                  className={`absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-xl ${
                    recordingTarget === 'search' ? 'bg-red-500 text-white' : 'text-emerald-400'
                  }`}
                >
                  {recordingTarget === 'search' ? (
                    <Square className="w-4 h-4" />
                  ) : (
                    <Mic className="w-4 h-4" />
                  )}
                </button>
              </div>
              <button
                type="submit"
                className="px-4 bg-emerald-400 text-black font-bold rounded-2xl text-sm shrink-0"
              >
                Ara
              </button>
            </form>
            {searchResults.map((item) => {
              const inBasket = basketKeys.has(normalizeSearchText(item.name));
              return (
                <div
                  key={item.id}
                  className="p-3 bg-zinc-900 border border-zinc-800 rounded-2xl flex justify-between items-center gap-2"
                >
                  <button
                    type="button"
                    onClick={() => setActiveEditor(buildBasketItemFromRaw(item))}
                    className="flex-1 text-left flex items-center gap-3 min-w-0"
                  >
                    <FoodThumb
                      name={item.name}
                      imageUrl={item.imageUrl}
                      isLiquid={item.isLiquid}
                    />
                    <div className="min-w-0">
                      <div className="font-semibold text-sm text-white truncate">
                        {cleanFoodName(item.name)}
                      </div>
                      <div className="text-xs text-zinc-400 truncate">
                        {item.brand} • 100{item.isLiquid ? 'ml' : 'g'}: {item.per100g.kcal} kcal
                      </div>
                    </div>
                  </button>
                  {inBasket && (
                    <span className="text-[11px] font-bold text-emerald-400 shrink-0">
                      ✓ Eklendi
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => void saveToCustom(item)}
                    className="p-2 rounded-xl bg-zinc-950 border border-zinc-700 text-emerald-400 shrink-0"
                  >
                    <Star className="w-4 h-4" />
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {mode === 'ai_search' && (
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
                onClick={() => toggleSpeech('ai_search')}
                className={`absolute right-2.5 top-2.5 p-2 rounded-xl border ${
                  recordingTarget === 'ai_search'
                    ? 'bg-red-500 text-white border-red-400'
                    : 'bg-zinc-950 text-emerald-400 border-zinc-700'
                }`}
              >
                {recordingTarget === 'ai_search' ? (
                  <Square className="w-4 h-4" />
                ) : (
                  <Mic className="w-4 h-4" />
                )}
              </button>
            </div>
            <button
              type="button"
              disabled={loading || !aiText.trim()}
              onClick={() => void runAiFoodAnalysis(null)}
              className="w-full py-3.5 bg-emerald-400 disabled:opacity-50 text-black font-bold rounded-2xl flex items-center justify-center gap-2"
            >
              <Sparkles className="w-5 h-5" /> AI ile Ara
            </button>
            {aiResults.map((it) => (
              <div
                key={it.id}
                className="p-3 bg-zinc-900 border border-zinc-800 rounded-2xl flex justify-between items-center gap-2"
              >
                <button
                  type="button"
                  onClick={() => setActiveEditor(it)}
                  className="flex-1 text-left min-w-0"
                >
                  <div className="font-semibold text-sm text-white truncate">{it.name}</div>
                  <div className="text-xs text-zinc-400">
                    {formatPortion(it.quantity, it.unitName, it.grams, it.isLiquid)} • {it.kcal}{' '}
                    kcal
                  </div>
                </button>
                {basketKeys.has(normalizeSearchText(it.name)) && (
                  <span className="text-[11px] font-bold text-emerald-400">✓ Eklendi</span>
                )}
              </div>
            ))}
          </div>
        )}

        {mode === 'photo' && (
          <div className="space-y-3">
            <label className="block border-2 border-dashed border-zinc-700 rounded-2xl p-6 bg-zinc-900 text-center cursor-pointer hover:border-emerald-400">
              <Camera className="w-9 h-9 text-emerald-400 mx-auto mb-2" />
              <span className="font-semibold text-sm text-white block">Yemek Fotoğrafı Seç</span>
              <input
                type="file"
                accept="image/*"
                capture="environment"
                onChange={(e) => void handlePhotoUpload(e, 'food')}
                className="hidden"
              />
            </label>
            {photoResults.map((it) => {
              const added = basketKeys.has(normalizeSearchText(it.name));
              return (
                <div
                  key={it.id}
                  className="p-3 bg-zinc-900 border border-zinc-800 rounded-2xl flex justify-between items-center gap-2"
                >
                  <button
                    type="button"
                    onClick={() => setActiveEditor(it)}
                    className="flex-1 text-left min-w-0"
                  >
                    <div className="font-semibold text-sm text-white truncate">{it.name}</div>
                    <div className="text-xs text-zinc-400">
                      {formatPortion(it.quantity, it.unitName, it.grams, it.isLiquid)} • {it.kcal}{' '}
                      kcal
                    </div>
                  </button>
                  <span
                    className={`text-[11px] font-bold px-2.5 py-1 rounded-xl ${
                      added ? 'bg-emerald-500/20 text-emerald-300' : 'bg-zinc-800 text-zinc-400'
                    }`}
                  >
                    {added ? '✓ Eklendi' : 'Bekliyor'}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {mode === 'label' && (
          <div className="space-y-3">
            {!pendingLabel ? (
              <label className="block border-2 border-dashed border-zinc-700 rounded-2xl p-8 bg-zinc-900 text-center cursor-pointer hover:border-emerald-400">
                <Tag className="w-10 h-10 text-emerald-400 mx-auto mb-2" />
                <span className="font-semibold text-sm text-white block">Etiket Fotoğrafı Seç</span>
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={(e) => void handlePhotoUpload(e, 'label')}
                  className="hidden"
                />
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
                  <button
                    type="button"
                    onClick={() => setPendingLabel(null)}
                    className="flex-1 py-3 bg-zinc-800 text-zinc-300 rounded-2xl text-sm"
                  >
                    Vazgeç
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      addToBasketWithCheck(buildBasketItemFromRaw(pendingLabel));
                      setPendingLabel(null);
                    }}
                    className="flex-[2] py-3 bg-emerald-400 text-black font-bold rounded-2xl text-sm"
                  >
                    Sepete Ekle
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {mode === 'quick' && (
          <div className="space-y-3">
            {customProducts.map((cp) => (
              <div
                key={cp.id}
                className="p-3 bg-zinc-900 border border-zinc-800 rounded-2xl flex justify-between items-center gap-2"
              >
                <button
                  type="button"
                  onClick={() => setActiveEditor(buildBasketItemFromRaw(cp))}
                  className="flex-1 text-left min-w-0"
                >
                  <div className="text-sm font-semibold text-white truncate">
                    {cleanFoodName(cp.name)}
                  </div>
                  <div className="text-[11px] text-zinc-400">100g: {cp.per100g.kcal} kcal</div>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await dbService.deleteCustomProduct(cp.id);
                    await loadLocalLists();
                  }}
                  className="p-1.5 text-rose-400"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
            {savedMeals.map((sm) => {
              const open = expandedMealId === sm.id;
              const items = templateDrafts[sm.id] || [];
              return (
                <div
                  key={sm.id}
                  className="bg-zinc-900 border border-zinc-800 rounded-2xl overflow-hidden"
                >
                  <div className="p-3 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setExpandedMealId(open ? null : sm.id)}
                      className="flex-1 text-left flex items-center gap-2 min-w-0"
                    >
                      {open ? (
                        <ChevronDown className="w-4 h-4 text-emerald-400" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-zinc-400" />
                      )}
                      <div className="min-w-0">
                        <div className="font-semibold text-sm text-white truncate">{sm.name}</div>
                        <div className="text-[11px] text-zinc-400">{items.length} ürün</div>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        for (const it of items) addToBasketWithCheck(it);
                      }}
                      className="px-3 py-1.5 bg-emerald-400 text-black font-bold rounded-xl text-xs"
                    >
                      Sepete Al
                    </button>
                  </div>
                  {open && (
                    <div className="divide-y divide-zinc-800/70 border-t border-zinc-800 bg-zinc-950/50">
                      {items.map((it, idx) => (
                        <div
                          key={it.id}
                          className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                        >
                          <button
                            type="button"
                            onClick={() => setActiveEditor(it)}
                            className="text-left text-zinc-200 truncate flex-1"
                          >
                            {it.name} •{' '}
                            {formatPortion(it.quantity, it.unitName, it.grams, it.isLiquid)}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setTemplateDrafts((p) => ({
                                ...p,
                                [sm.id]: p[sm.id].filter((_, i) => i !== idx)
                              }))
                            }
                            className="text-rose-400 px-1.5"
                          >
                            Çıkar
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {existingMealLogs.length > 0 && (
          <section className="bg-zinc-900/70 border border-zinc-800 rounded-2xl p-3 space-y-2">
            <div className="text-xs font-bold text-zinc-300">
              Öğünde Zaten Olan Ürünler ({existingMealLogs.length})
            </div>
            {existingMealLogs.map((ex) => (
              <div
                key={ex.id}
                className="flex justify-between items-center text-xs bg-zinc-950 px-3 py-2 rounded-xl"
              >
                <span className="text-zinc-200 truncate">{ex.name}</span>
                <span className="text-emerald-400 font-semibold shrink-0 ml-2">
                  {ex.kcal} kcal
                </span>
              </div>
            ))}
          </section>
        )}
      </div>

      <div className="fixed bottom-0 inset-x-0 z-30 bg-zinc-900/95 backdrop-blur border-t border-zinc-800 pb-safe">
        {basketOpen && basket.length > 0 && (
          <div className="max-h-72 overflow-y-auto p-3 space-y-2 border-b border-zinc-800 bg-zinc-950">
            {basket.map((b) => (
              <div
                key={b.id}
                className="p-2.5 rounded-xl bg-zinc-900 border border-zinc-800 flex items-center justify-between gap-2 text-xs"
              >
                <button
                  type="button"
                  onClick={() => {
                    setActiveEditor(b);
                    setBasket((p) => p.filter((x) => x.id !== b.id));
                    setBasketOpen(false);
                  }}
                  className="text-left min-w-0 flex-1"
                >
                  <div className="font-semibold text-white truncate">{b.name}</div>
                  <div className="text-zinc-400">
                    {formatPortion(b.quantity, b.unitName, b.grams, b.isLiquid)} • {b.kcal} kcal
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setBasket((p) => p.filter((x) => x.id !== b.id))}
                  className="text-rose-400 p-1"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
        <div className="px-4 py-2.5 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setBasketOpen((o) => !o)}
            className="flex items-center gap-2 text-left min-w-0"
          >
            <ShoppingBag className="w-4 h-4 text-emerald-400 shrink-0" />
            <span className="text-xs font-bold text-white truncate">
              {basket.length} ürün, {totalBasketKcal} kcal
            </span>
          </button>
          <button
            type="button"
            disabled={basket.length === 0}
            onClick={() => void saveBasketToDiary()}
            className="px-4 py-2.5 bg-gradient-to-r from-emerald-400 to-teal-300 disabled:opacity-40 text-black font-extrabold rounded-xl text-xs flex items-center gap-1.5 shrink-0"
          >
            <Check className="w-4 h-4" /> Öğünü Kaydet
          </button>
        </div>
      </div>

      {duplicateWarning && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-zinc-900 border border-amber-500/60 rounded-2xl p-4 max-w-sm w-full space-y-3 text-xs">
            <div className="flex items-center gap-2 font-bold text-amber-300">
              <AlertTriangle className="w-4 h-4" /> Aynı ürün sepette var
            </div>
            <p className="text-zinc-300">
              &quot;{duplicateWarning.item.name}&quot; zaten sepette. Yine de eklemek istiyor musun?
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setDuplicateWarning(null)}
                className="flex-1 py-2.5 bg-zinc-800 rounded-xl text-zinc-200"
              >
                Vazgeç
              </button>
              <button
                type="button"
                onClick={duplicateWarning.onConfirm}
                className="flex-1 py-2.5 bg-amber-400 text-black font-bold rounded-xl"
              >
                Yine de Ekle
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmClose && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-zinc-900 border border-zinc-700 rounded-2xl p-4 max-w-sm w-full space-y-3 text-xs">
            <div className="font-bold text-white">
              Kaydedilmemiş sepet var ({basket.length} ürün)
            </div>
            <p className="text-zinc-400">
              Ekranı kapatırsan sepetteki ürünler silinir. Devam edilsin mi?
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setConfirmClose(false)}
                className="flex-1 py-2.5 bg-zinc-800 rounded-xl text-zinc-200"
              >
                Kal
              </button>
              <button
                type="button"
                onClick={() => {
                  setBasket([]);
                  onClose();
                }}
                className="flex-1 py-2.5 bg-rose-500 text-white font-bold rounded-xl"
              >
                Kapat
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};