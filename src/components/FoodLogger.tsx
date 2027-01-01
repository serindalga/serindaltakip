import React, { useState, useEffect, useRef } from 'react';
import {
  Search,
  Sparkles,
  Camera,
  Bookmark,
  ChevronLeft,
  ChevronDown,
  ChevronRight,
  Loader2,
  Trash2,
  StopCircle,
  ShoppingBag,
  Check,
  X
} from 'lucide-react';
import { dbService } from '../services/db';
import {
  callAiApi,
  cancelActiveAiRequest,
  startPhotoAnalysisSignal,
  searchFoodDatabase,
  compressImageToBase64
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

export type EntryKind = 'drink' | 'food' | 'snack';

export interface BasketItem {
  id: string;
  name: string;
  brand?: string;
  entryKind: EntryKind;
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
  basePer100g: { kcal: number | null; protein: number | null; carbs: number | null; fat: number | null };
}

interface Props {
  date: string;
  mealId: string;
  initialMeal: string;
  initialMode?: 'search' | 'drinks' | 'quick';
  entryKind: EntryKind;
  existingMealLogs?: FoodLogEntry[];
  onClose: () => void;
  onSaved: () => void;
  onCommitEntry: (
    item: BasketItem,
    targetDate: string,
    targetMeal: string,
    entryKind: EntryKind
  ) => Promise<{ kind: 'food' | 'liquid'; id: string }>;
  onEditExistingLog?: (entry: FoodLogEntry) => void;
  onDeleteExistingLog?: (id: string) => Promise<void>;
}

const DEFAULT_UNITS: PortionUnit[] = [
  { name: 'gram', gramsOrMl: 1 },
  { name: 'porsiyon', gramsOrMl: 100 },
  { name: 'adet', gramsOrMl: 50 }
];

const DRINK_UNITS: PortionUnit[] = [
  { name: 'shot', gramsOrMl: 30 },
  { name: 'fincan', gramsOrMl: 70 },
  { name: 'çay bardağı', gramsOrMl: 100 },
  { name: 'su bardağı', gramsOrMl: 200 },
  { name: 'kutu', gramsOrMl: 330 },
  { name: 'küçük şişe', gramsOrMl: 500 },
  { name: 'büyük şişe', gramsOrMl: 1000 },
  { name: 'ml', gramsOrMl: 1 }
];

const DRINK_CATALOG = [
  { id: 'd_su', name: 'Su', icon: '💧', ml: 200, per100: { kcal: 0, protein: 0, carbs: 0, fat: 0 } },
  { id: 'd_maden', name: 'Maden Suyu', icon: '🫧', ml: 200, per100: { kcal: 0, protein: 0, carbs: 0, fat: 0 } },
  { id: 'd_kola', name: 'Kola', icon: '🥤', ml: 330, per100: { kcal: 42, protein: 0, carbs: 10.6, fat: 0 } },
  { id: 'd_sut', name: 'Süt', icon: '🥛', ml: 200, per100: { kcal: 47, protein: 3.3, carbs: 4.8, fat: 1.5 } },
  { id: 'd_meyve_suyu', name: 'Meyve Suyu', icon: '🍊', ml: 200, per100: { kcal: 45, protein: 0.5, carbs: 10.4, fat: 0.1 } },
  { id: 'd_cay', name: 'Çay', icon: '🫖', ml: 100, per100: { kcal: 1, protein: 0, carbs: 0.2, fat: 0 } },
  { id: 'd_kahve', name: 'Kahve', icon: '☕', ml: 200, per100: { kcal: 2, protein: 0.1, carbs: 0, fat: 0 } },
  { id: 'd_ayran', name: 'Ayran', icon: '🥛', ml: 200, per100: { kcal: 37, protein: 2.0, carbs: 2.8, fat: 1.9 } },
  { id: 'd_kefir', name: 'Kefir', icon: '🥛', ml: 200, per100: { kcal: 52, protein: 3.2, carbs: 4.5, fat: 2.5 } },
  { id: 'd_shake', name: 'Shake', icon: '🏋️', ml: 300, per100: { kcal: 45, protein: 8.0, carbs: 2.0, fat: 0.8 } }
];

const DEFAULT_MEALS = ['Öğün 1', 'Öğün 2', 'Öğün 3', 'Öğün 4', 'Öğün 5'];

function normalizeSource(raw: unknown): DataSourceType {
  const allowed: DataSourceType[] = ['Veritabanı', 'AI Tahmini', 'Etiket'];
  if (typeof raw === 'string' && (allowed as string[]).includes(raw)) return raw as DataSourceType;
  return 'Veritabanı';
}

export function computeBasketItem(item: BasketItem): BasketItem {
  const units: PortionUnit[] =
    item.units && item.units.length > 0 ? item.units : item.entryKind === 'drink' ? DRINK_UNITS : DEFAULT_UNITS;
  const unitObj: PortionUnit = units.find((u: PortionUnit) => u.name === item.unitName) || units[0];
  const qty = Math.max(0.5, Number(item.quantity) || 1);
  const total = Math.round(qty * Math.max(1, unitObj.gramsOrMl) * 10) / 10;
  const ratio = total / 100;

  return {
    ...item,
    units,
    unitName: unitObj.name,
    quantity: qty,
    grams: total,
    volumeMl: item.entryKind === 'drink' ? total : undefined,
    kcal: Math.round((item.basePer100g.kcal ?? 0) * ratio),
    protein: Number(((item.basePer100g.protein ?? 0) * ratio).toFixed(1)),
    carbs: Number(((item.basePer100g.carbs ?? 0) * ratio).toFixed(1)),
    fat: Number(((item.basePer100g.fat ?? 0) * ratio).toFixed(1))
  };
}

export function buildBasketItemFromRaw(raw: any, forcedKind?: EntryKind): BasketItem {
  const kind: EntryKind = forcedKind || (raw.entryKind as EntryKind) || (raw.isLiquid ? 'drink' : 'food');
  const cName = cleanFoodName(raw.name);
  const g = Math.max(1, Number(raw.volumeMl || raw.grams) || (kind === 'drink' ? 200 : 100));
  const resolvedUnits = resolveFoodPortions({ name: cName, servingGrams: g, isLiquid: false }).units as PortionUnit[] | undefined;
  const units: PortionUnit[] =
    kind === 'drink'
      ? DRINK_UNITS
      : Array.isArray(raw.units) && raw.units.length > 0
      ? (raw.units as PortionUnit[])
      : resolvedUnits && resolvedUnits.length > 0
      ? resolvedUnits
      : DEFAULT_UNITS;

  const per100 = raw.per100g || {
    kcal: Math.round(((Number(raw.kcal) || 0) / g) * 100),
    protein: Number((((Number(raw.protein) || 0) / g) * 100).toFixed(1)),
    carbs: Number((((Number(raw.carbs) || 0) / g) * 100).toFixed(1)),
    fat: Number((((Number(raw.fat) || 0) / g) * 100).toFixed(1))
  };

  const defaultUnit: PortionUnit =
    kind === 'drink' ? units.find((u: PortionUnit) => u.name === 'su bardağı') || units[0] : units[0];

  return computeBasketItem({
    id: crypto.randomUUID(),
    name: cName,
    brand: raw.brand || '',
    entryKind: kind,
    units,
    unitName: defaultUnit.name,
    quantity: 1,
    grams: defaultUnit.gramsOrMl,
    kcal: 0,
    protein: 0,
    carbs: 0,
    fat: 0,
    source: normalizeSource(raw.source),
    isLiquid: kind === 'drink',
    basePer100g: per100
  });
}

export const FoodLogger: React.FC<Props> = ({
  date,
  initialMeal,
  initialMode = 'search',
  entryKind: initialKind,
  onClose,
  onSaved,
  onCommitEntry
}) => {
  const [entryKind, setEntryKind] = useState<EntryKind>(initialKind);
  const [mealName, setMealName] = useState(initialKind === 'snack' ? 'Atıştırmalık' : initialMeal || 'Öğün 1');
  const [mode, setMode] = useState<'search' | 'drinks' | 'quick'>(initialKind === 'drink' ? 'drinks' : initialMode);
  const [sheetFull, setSheetFull] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [aiCards, setAiCards] = useState<BasketItem[]>([]);
  const [drinkQuery, setDrinkQuery] = useState('');

  const [savedMeals, setSavedMeals] = useState<any[]>([]);
  const [expandedMealId, setExpandedMealId] = useState<string | null>(null);
  const [templateDrafts, setTemplateDrafts] = useState<Record<string, BasketItem[]>>({});

  const [activeEditor, setActiveEditor] = useState<BasketItem | null>(null);
  const [basket, setBasket] = useState<BasketItem[]>([]);
  const [basketOpen, setBasketOpen] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');

  const seqRef = useRef(0);
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    void loadLocalLists();
    return () => {
      cancelActiveAiRequest();
    };
  }, []);

  function showToast(msg: string) {
    setToast(msg);
    window.setTimeout(() => setToast(''), 1500);
  }

  async function loadLocalLists() {
    const meals = await dbService.getSavedMeals();
    const allMeals = meals || [];
    setSavedMeals(allMeals);
    const drafts: Record<string, BasketItem[]> = {};
    for (const sm of allMeals) drafts[sm.id] = (sm.items || []).map((it: any) => buildBasketItemFromRaw(it));
    setTemplateDrafts(drafts);
  }

  function addToBasket(item: BasketItem) {
    const computed = computeBasketItem(item);
    setBasket((prev) => [...prev, { ...computed, id: crypto.randomUUID() }]);
    setActiveEditor(null);
    setBasketOpen(true);
    showToast(`✓ "${computed.name}" ekleneceklerde.`);
  }

  async function runAiSearch(media?: { base64: string; mimeType: string } | null, overrideQuery?: string) {
    const q = (overrideQuery ?? searchQuery).trim();
    const seq = ++seqRef.current;
    const signal = startPhotoAnalysisSignal();
    setLoading(true);
    setError('');
    try {
      const res = await callAiApi(
        { action: 'analyze_food', text: q || undefined, mediaBase64: media?.base64, mimeType: media?.mimeType, useGoogleSearch: true } as any,
        { signal, timeoutMs: 20000, maxRetries: 0 }
      );
      if (seq !== seqRef.current) return;
      const cards: BasketItem[] = (Array.isArray(res.items) ? res.items : []).map((it: any) =>
        buildBasketItemFromRaw(
          {
            name: it.name || q || 'Ürün',
            grams: Number(it.grams) || 100,
            kcal: Number(it.kcal) || 0,
            protein: Number(it.protein) || 0,
            carbs: Number(it.carbs) || 0,
            fat: Number(it.fat) || 0,
            source: 'AI Tahmini'
          },
          entryKind
        )
      );
      setAiCards(cards);
    } catch (err: any) {
      if (seq === seqRef.current) setError(err.message || 'AI araması başarısız.');
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }

  async function handleDatabaseSearch(e?: React.FormEvent) {
    if (e) e.preventDefault();
    const q = searchQuery.trim();
    if (q.length < 2) return;
    const localHits = searchOfflineFoods(q).slice(0, 25);
    setSearchResults(localHits);
    setAiCards([]);
    setLoading(true);
    try {
      const remote = await searchFoodDatabase({ query: q });
      const combined = [...localHits, ...(remote || [])].map((x: any) => ({ ...x, name: cleanFoodName(x.name) }));
      if (combined.length > 0) {
        saveFoodsToCache(combined);
        setSearchResults(combined.slice(0, 35));
      } else {
        await runAiSearch(null, q);
      }
    } finally {
      setLoading(false);
    }
  }

  async function saveBasketToDiary() {
    if (basket.length === 0) return;
    const activeMeal = entryKind === 'snack' ? 'Atıştırmalık' : mealName.trim() || 'Öğün 1';
    for (const item of basket) {
      await onCommitEntry(item, date, activeMeal, item.entryKind);
    }
    setBasket([]);
    onSaved();
    onClose();
  }

  const filteredDrinks = DRINK_CATALOG.filter((d) => normalizeSearchText(d.name).includes(normalizeSearchText(drinkQuery)));
  const totalBasketKcal = Math.round(basket.reduce((s, x) => s + x.kcal, 0));

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex flex-col justify-end max-w-full">
      <div className={`bg-zinc-950 border-t border-zinc-800 rounded-t-3xl flex flex-col overflow-y-auto overflow-x-hidden ${sheetFull ? 'h-[95vh]' : 'h-[74vh]'}`}>
        <div className="flex flex-col border-b border-zinc-800 bg-zinc-900/95 sticky top-0 z-20">
          <button type="button" onClick={() => setSheetFull((f) => !f)} className="w-10 h-1 rounded-full bg-zinc-700 mx-auto mt-2" />
          <div className="flex items-center justify-between px-3.5 py-2 gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <button type="button" onClick={() => (basket.length > 0 ? setConfirmClose(true) : onClose())} className="p-1.5 bg-zinc-800 rounded-xl text-zinc-200">
                <ChevronLeft className="w-4 h-4" />
              </button>
              <select
                value={entryKind === 'snack' ? 'snack' : mealName}
                onChange={(e) => {
                  if (e.target.value === 'snack') {
                    setEntryKind('snack');
                    setMealName('Atıştırmalık');
                  } else {
                    setEntryKind('food');
                    setMealName(e.target.value);
                  }
                }}
                className="bg-zinc-950 border border-zinc-700 text-emerald-400 text-xs font-semibold px-2.5 py-1.5 rounded-xl"
              >
                {DEFAULT_MEALS.map((m) => <option key={m} value={m}>{m}</option>)}
                <option value="snack">Atıştırmalık</option>
              </select>
            </div>
            <button type="button" onClick={() => (basket.length > 0 ? setConfirmClose(true) : onClose())} className="p-1.5 bg-zinc-800 rounded-full text-zinc-200">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-3 gap-1.5 px-3 pb-2.5">
            {([['search', 'Yemek', Search], ['drinks', 'İçecek', Sparkles], ['quick', 'Kayıtlı', Bookmark]] as const).map(([key, label, Icon]) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setMode(key);
                  setError('');
                  setActiveEditor(null);
                  if (key === 'drinks') setEntryKind('drink');
                  else if (entryKind === 'drink') setEntryKind(initialKind === 'snack' ? 'snack' : 'food');
                }}
                className={`flex items-center justify-center gap-1.5 py-2 rounded-full text-xs ${mode === key ? 'bg-emerald-400 text-black font-bold' : 'bg-zinc-800 text-zinc-300'}`}
              >
                <Icon className="w-3.5 h-3.5" /> <span>{label}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="p-3 pb-28 flex-1 space-y-3 min-w-0">
          {toast && <div className="p-2 bg-emerald-950 border border-emerald-700 text-emerald-300 rounded-2xl text-xs font-bold">{toast}</div>}
          {loading && (
            <div className="p-2 bg-zinc-900 border border-emerald-400/50 rounded-2xl flex items-center justify-between text-xs text-emerald-400">
              <span className="flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Aranıyor...</span>
              <button type="button" onClick={() => { seqRef.current += 1; cancelActiveAiRequest(); setLoading(false); }} className="px-2 py-1 rounded-lg bg-rose-950 text-rose-300">
                <StopCircle className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          {error && <div className="p-2 bg-red-950/60 border border-red-800 rounded-2xl text-red-200 text-xs">{error}</div>}

          {activeEditor && (
            <div className="space-y-2.5 bg-zinc-900 p-3 rounded-2xl border-2 border-emerald-400 text-xs">
              <div className="flex items-center justify-between">
                <div className="font-bold text-white truncate">{activeEditor.name}</div>
                <button type="button" onClick={() => setActiveEditor(null)}><X className="w-4 h-4 text-zinc-400" /></button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {activeEditor.units.map((u) => (
                  <button
                    key={u.name}
                    type="button"
                    onClick={() => setActiveEditor(computeBasketItem({ ...activeEditor, unitName: u.name }))}
                    className={`px-2.5 py-1 rounded-full font-semibold ${activeEditor.unitName === u.name ? 'bg-emerald-400 text-black font-bold' : 'bg-zinc-950 text-zinc-300'}`}
                  >
                    {u.name}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min="0.5"
                  step="0.5"
                  value={activeEditor.quantity}
                  onChange={(e) => setActiveEditor(computeBasketItem({ ...activeEditor, quantity: Math.max(0.5, Number(e.target.value) || 1) }))}
                  className="w-24 bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-1.5 text-white font-bold"
                />
                <span className="text-emerald-400 font-bold">{activeEditor.kcal} kcal</span>
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={() => setActiveEditor(null)} className="flex-1 py-2 bg-zinc-800 rounded-xl">Vazgeç</button>
                <button type="button" onClick={() => addToBasket(activeEditor)} className="flex-[2] py-2 bg-emerald-400 text-black font-bold rounded-xl">
                  Eklenecekler'e Al
                </button>
              </div>
            </div>
          )}

          {mode === 'search' && (
            <div className="space-y-2.5">
              <form onSubmit={(e) => void handleDatabaseSearch(e)} className="relative flex items-center">
                <input
                  type="text"
                  placeholder="Yemek ara..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-2xl pl-3.5 pr-28 py-2.5 text-sm text-white"
                />
                <div className="absolute right-1.5 flex items-center gap-0.5">
                  <button type="button" onClick={() => photoInputRef.current?.click()} className="p-2 text-zinc-300"><Camera className="w-4 h-4" /></button>
                  <button type="button" onClick={() => void runAiSearch(null)} className="p-2 bg-emerald-400/20 text-emerald-300 rounded-xl"><Sparkles className="w-4 h-4" /></button>
                </div>
                <input
                  ref={photoInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    const c = await compressImageToBase64(f, 768);
                    await runAiSearch(c);
                  }}
                  className="hidden"
                />
              </form>
              {[...aiCards, ...searchResults.map((r) => buildBasketItemFromRaw(r, entryKind))].map((item) => (
                <div key={item.id} className="p-3 bg-zinc-900 border border-zinc-800 rounded-2xl flex justify-between items-center gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-semibold text-white truncate">{item.name}</div>
                    <div className="text-zinc-400">{item.grams}g • {item.kcal} kcal</div>
                  </div>
                  <div className="flex gap-1 shrink-0">
                    <button type="button" onClick={() => setActiveEditor(item)} className="px-2 py-1.5 bg-zinc-800 text-emerald-300 rounded-xl">Düzenle</button>
                    <button type="button" onClick={() => addToBasket(item)} className="px-2.5 py-1.5 bg-emerald-400 text-black font-bold rounded-xl">Ekle</button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {mode === 'drinks' && (
            <div className="space-y-2.5">
              <input
                type="text"
                placeholder="İçecek ara..."
                value={drinkQuery}
                onChange={(e) => setDrinkQuery(e.target.value)}
                className="w-full bg-zinc-900 border border-zinc-800 rounded-2xl px-3.5 py-2.5 text-sm text-white"
              />
              <div className="grid grid-cols-3 gap-2">
                {filteredDrinks.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() =>
                      setActiveEditor(
                        buildBasketItemFromRaw(
                          { name: d.name, grams: d.ml, per100g: d.per100, source: 'Veritabanı' },
                          'drink'
                        )
                      )
                    }
                    className="p-3 rounded-2xl bg-zinc-900 border border-zinc-800 flex flex-col items-center gap-1 text-center"
                  >
                    <span className="text-xl">{d.icon}</span>
                    <span className="text-xs font-semibold text-white truncate w-full">{d.name}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {mode === 'quick' && (
            <div className="space-y-2.5">
              {savedMeals.map((sm) => {
                const open = expandedMealId === sm.id;
                const items = templateDrafts[sm.id] || [];
                return (
                  <div key={sm.id} className="bg-zinc-900 border border-zinc-800 rounded-2xl overflow-hidden text-xs">
                    <div className="p-3 flex items-center justify-between gap-2">
                      <button type="button" onClick={() => setExpandedMealId(open ? null : sm.id)} className="flex-1 text-left flex items-center gap-2 min-w-0">
                        {open ? <ChevronDown className="w-4 h-4 text-emerald-400" /> : <ChevronRight className="w-4 h-4 text-zinc-400" />}
                        <span className="font-semibold text-white truncate">{sm.name} ({items.length})</span>
                      </button>
                      <button type="button" onClick={() => { for (const it of items) addToBasket(it); }} className="px-2.5 py-1.5 bg-emerald-400 text-black font-bold rounded-xl">
                        Öğünü ekle
                      </button>
                    </div>
                    {open && (
                      <div className="border-t border-zinc-800 p-2.5 space-y-1.5">
                        {items.map((it, idx) => (
                          <div key={it.id} className="bg-zinc-950 rounded-xl p-2 flex items-center justify-between gap-2">
                            <span className="text-white truncate">{it.name} • {it.kcal} kcal</span>
                            <div className="flex gap-1">
                              <button type="button" onClick={() => addToBasket(it)} className="px-2 py-1 bg-emerald-400 text-black font-bold rounded-lg">Ekle</button>
                              <button type="button" onClick={() => setTemplateDrafts((p) => ({ ...p, [sm.id]: p[sm.id].filter((_, i) => i !== idx) }))} className="p-1 text-rose-400">
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="fixed bottom-0 inset-x-0 z-30 bg-zinc-900/95 backdrop-blur border-t border-zinc-800 pb-safe max-w-[393px] mx-auto">
          {basketOpen && basket.length > 0 && (
            <div className="max-h-48 overflow-y-auto p-3 space-y-1.5 border-b border-zinc-800 bg-zinc-950">
              {basket.map((b) => (
                <div key={b.id} className="p-2 rounded-xl bg-zinc-900 border border-zinc-800 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-white truncate">{b.name}</div>
                    <div className="text-zinc-400">{b.quantity} {b.unitName} ({b.grams}{b.entryKind === 'drink' ? 'ml' : 'g'}) • {b.kcal} kcal</div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button type="button" onClick={() => { setActiveEditor(b); setBasketOpen(false); }} className="px-2 py-1 bg-zinc-800 text-emerald-300 rounded-lg">Düzenle</button>
                    <button type="button" onClick={() => setBasket((p) => p.filter((x) => x.id !== b.id))} className="text-rose-400 p-1"><Trash2 className="w-4 h-4" /></button>
                  </div>
                </div>
              ))}
            </div>
          )}
          <div className="px-4 py-2.5 flex items-center justify-between gap-3">
            <button type="button" onClick={() => setBasketOpen((o) => !o)} className="flex items-center gap-2 text-left min-w-0">
              <ShoppingBag className="w-4 h-4 text-emerald-400 shrink-0" />
              <span className="text-xs font-bold text-white truncate">Eklenecekler: {basket.length} • {totalBasketKcal} kcal</span>
            </button>
            <button type="button" disabled={basket.length === 0} onClick={() => void saveBasketToDiary()} className="px-4 py-2.5 bg-emerald-400 disabled:opacity-40 text-black font-extrabold rounded-xl text-xs flex items-center gap-1.5 shrink-0">
              <Check className="w-4 h-4" /> Kaydet
            </button>
          </div>
        </div>

        {confirmClose && (
          <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
            <div className="bg-zinc-900 border border-zinc-700 rounded-2xl p-4 max-w-sm w-full space-y-3 text-xs">
              <div className="font-bold text-white">Kaydedilmemiş ürünler var ({basket.length})</div>
              <div className="flex gap-2">
                <button type="button" onClick={() => setConfirmClose(false)} className="flex-1 py-2.5 bg-zinc-800 text-white font-semibold rounded-xl">Kal</button>
                <button type="button" onClick={() => { setBasket([]); onClose(); }} className="flex-1 py-2.5 bg-rose-500 text-white font-bold rounded-xl">Kapat</button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};