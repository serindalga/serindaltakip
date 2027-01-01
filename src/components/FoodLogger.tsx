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
  ChevronLeft,
  ChevronDown,
  ChevronRight,
  Loader2,
  Trash2,
  StopCircle,
  ShoppingBag,
  AlertTriangle,
  Edit3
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
  missingNutrition?: boolean;
  categoryHint?: string;
  ingredients?: AiIngredient[];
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
  initialMode?: 'search' | 'drinks' | 'quick';
  existingMealLogs?: FoodLogEntry[];
  onClose: () => void;
  onSaved: () => void;
  onEditExistingLog?: (entry: FoodLogEntry) => void;
  onDeleteExistingLog?: (id: string) => Promise<void>;
}

interface DrinkCatalogItem {
  id: string;
  name: string;
  icon: string;
  aliases: string[];
  queryEn: string;
  isZeroOrDiet?: boolean;
  defaultUnitName: string;
  defaultMl: number;
  kind: 'water' | 'tea' | 'coffee' | 'espresso' | 'can' | 'bottle' | 'glass' | 'other';
  estimatedOnly?: boolean;
}

interface AiIngredient {
  name: string;
  grams: number;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
}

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

const DRINK_CATALOG: DrinkCatalogItem[] = [
  { id: 'd_su', name: 'Su', icon: '💧', aliases: ['icme suyu'], queryEn: 'water tap', defaultUnitName: 'su bardağı', defaultMl: 200, kind: 'water' },
  { id: 'd_maden', name: 'Maden Suyu', icon: '🫧', aliases: ['soda'], queryEn: 'carbonated water mineral', defaultUnitName: 'küçük şişe', defaultMl: 200, kind: 'bottle' },
  { id: 'd_kola', name: 'Kola', icon: '🥤', aliases: ['cola'], queryEn: 'cola carbonated beverage', defaultUnitName: 'kutu', defaultMl: 330, kind: 'can' },
  { id: 'd_kola_zero', name: 'Kola Zero', icon: '🥤', aliases: ['cola zero', 'diyet kola'], queryEn: 'cola diet zero calorie', isZeroOrDiet: true, defaultUnitName: 'kutu', defaultMl: 330, kind: 'can' },
  { id: 'd_limonata', name: 'Limonata', icon: '🍋', aliases: ['lemonade'], queryEn: 'lemonade', defaultUnitName: 'su bardağı', defaultMl: 250, kind: 'glass', estimatedOnly: true },
  { id: 'd_ayran', name: 'Ayran', icon: '🥛', aliases: ['yayik ayran'], queryEn: 'ayran yogurt drink', defaultUnitName: 'su bardağı', defaultMl: 200, kind: 'glass' },
  { id: 'd_kefir', name: 'Kefir', icon: '🥛', aliases: ['sade kefir'], queryEn: 'kefir plain', defaultUnitName: 'su bardağı', defaultMl: 200, kind: 'glass' },
  { id: 'd_sut', name: 'Süt', icon: '🥛', aliases: ['tam yagli sut', 'laktozsuz sut'], queryEn: 'milk whole', defaultUnitName: 'su bardağı', defaultMl: 200, kind: 'glass' },
  { id: 'd_cay', name: 'Siyah Çay', icon: '🫖', aliases: ['cay'], queryEn: 'tea black brewed', defaultUnitName: 'çay bardağı', defaultMl: 100, kind: 'tea' },
  { id: 'd_turk_kahvesi', name: 'Türk Kahvesi', icon: '☕', aliases: ['turk kahvesi'], queryEn: 'coffee turkish', defaultUnitName: 'fincan', defaultMl: 70, kind: 'coffee' },
  { id: 'd_filtre', name: 'Filtre Kahve', icon: '☕', aliases: ['americano'], queryEn: 'coffee brewed black', defaultUnitName: 'su bardağı', defaultMl: 250, kind: 'coffee' },
  { id: 'd_latte', name: 'Latte', icon: '☕', aliases: ['caffe latte'], queryEn: 'coffee latte milk', defaultUnitName: 'su bardağı', defaultMl: 250, kind: 'coffee' },
  { id: 'd_portakal', name: 'Portakal Suyu', icon: '🍊', aliases: ['orange juice'], queryEn: 'orange juice', defaultUnitName: 'su bardağı', defaultMl: 200, kind: 'glass' },
  { id: 'd_salgam', name: 'Şalgam', icon: '🧃', aliases: ['salgam'], queryEn: 'turnip juice', defaultUnitName: 'su bardağı', defaultMl: 200, kind: 'glass', estimatedOnly: true },
  { id: 'd_protein_shake', name: 'Protein Shake', icon: '🏋️', aliases: ['protein icecek'], queryEn: 'protein drink ready to drink', defaultUnitName: 'küçük şişe', defaultMl: 330, kind: 'bottle' }
];

function isZeroQuery(q: string): boolean {
  const n = normalizeSearchText(q);
  return n.includes('zero') || n.includes('sekersiz') || n.includes('diet') || n.includes('light');
}

function resolveDrinkUnits(entry?: Partial<DrinkCatalogItem>): PortionUnit[] {
  if (entry?.kind === 'espresso') return [DRINK_UNITS[0], DRINK_UNITS[7]];
  if (entry?.kind === 'coffee') return [DRINK_UNITS[1], DRINK_UNITS[2], DRINK_UNITS[3], DRINK_UNITS[7]];
  if (entry?.kind === 'tea') return [DRINK_UNITS[2], DRINK_UNITS[3], DRINK_UNITS[7]];
  if (entry?.kind === 'can') return [DRINK_UNITS[4], DRINK_UNITS[3], DRINK_UNITS[7]];
  if (entry?.kind === 'bottle') return [DRINK_UNITS[5], DRINK_UNITS[6], DRINK_UNITS[4], DRINK_UNITS[7]];
  return [DRINK_UNITS[2], DRINK_UNITS[3], DRINK_UNITS[4], DRINK_UNITS[5], DRINK_UNITS[6], DRINK_UNITS[7]];
}

function searchDrinkCatalogInstant(query: string): DrinkCatalogItem[] {
  const n = normalizeSearchText(query.trim());
  if (!n) return DRINK_CATALOG;
  const wantZero = isZeroQuery(n);
  return DRINK_CATALOG.filter((d) => {
    const hay = [d.name, ...d.aliases].map(normalizeSearchText).join(' ');
    if (!hay.includes(n) && !n.split(/\s+/).every((tok) => hay.includes(tok))) return false;
    if (wantZero && !d.isZeroOrDiet) return false;
    if (!wantZero && (n === 'kola' || n === 'cola') && d.isZeroOrDiet) return false;
    return true;
  });
}

async function searchUsdaSurvey(queryEn: string): Promise<any[]> {
  const usdaKey = (import.meta as any).env?.VITE_USDA_API_KEY || '';
  if (!usdaKey) return [];
  try {
    const params = new URLSearchParams({
      api_key: usdaKey,
      query: queryEn,
      dataType: 'Survey (FNDDS),Foundation,SR Legacy',
      pageSize: '6'
    });
    const res = await fetch(`https://api.nal.usda.gov/fdc/v1/foods/search?${params.toString()}`);
    if (!res.ok) return [];
    const data = await res.json();
    return (data.foods || []).map((f: any) => {
      const findNut = (num: string) => {
        const found = (f.foodNutrients || []).find((x: any) => String(x.nutrientNumber) === num);
        return typeof found?.value === 'number' ? found.value : 0;
      };
      return {
        id: `usda_${f.fdcId}`,
        name: String(f.description || queryEn),
        brand: `USDA ${f.dataType || 'FNDDS'}`.trim(),
        servingSizeGrams: 100,
        per100g: {
          kcal: Math.round(findNut('208')),
          protein: Number(findNut('203').toFixed(1)),
          carbs: Number(findNut('205').toFixed(1)),
          fat: Number(findNut('204').toFixed(1))
        }
      };
    });
  } catch {
    return [];
  }
}

async function searchDrinksOnline(query: string): Promise<any[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const wantZero = isZeroQuery(q);
  const catalogMatch = searchDrinkCatalogInstant(q)[0];
  const results: any[] = [];
  try {
    const offUrl = `https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(q)}&search_simple=1&action=process&json=1&page_size=6`;
    const res = await fetch(offUrl);
    if (res.ok) {
      const data = await res.json();
      for (const p of data.products || []) {
        const name = String(p.product_name_tr || p.product_name || '').trim();
        if (!name || wantZero !== isZeroQuery(name)) continue;
        const n = p.nutriments || {};
        const kcalRaw = n['energy-kcal_100g'];
        const hasKcal = typeof kcalRaw === 'number' && !Number.isNaN(kcalRaw);
        results.push({
          id: `off_${p.code || name}`,
          name,
          brand: p.brands || 'Open Food Facts',
          isLiquid: true,
          source: 'Veritabanı',
          missingNutrition: !hasKcal,
          defaultUnitName: 'kutu',
          defaultVolumeMl: 330,
          per100ml: {
            kcal: hasKcal ? Math.round(kcalRaw) : null,
            protein: typeof n.proteins_100g === 'number' ? Number(n.proteins_100g.toFixed(1)) : null,
            carbs: typeof n.carbohydrates_100g === 'number' ? Number(n.carbohydrates_100g.toFixed(1)) : null,
            fat: typeof n.fat_100g === 'number' ? Number(n.fat_100g.toFixed(1)) : null
          }
        });
      }
    }
  } catch {}

  const usdaHits = await searchUsdaSurvey(catalogMatch?.queryEn || q);
  for (const u of usdaHits) {
    results.push({
      ...u,
      name: catalogMatch?.name || u.name,
      isLiquid: true,
      source: 'Veritabanı',
      defaultUnitName: catalogMatch?.defaultUnitName || 'su bardağı',
      defaultVolumeMl: catalogMatch?.defaultMl || 200,
      per100ml: u.per100g
    });
  }
  return results;
}

const DEFAULT_MEALS = [
  'Kahvaltı',
  'Öğle',
  'Akşam',
  'Ara Öğün / Atıştırmalık',
  'Öğün 1',
  'Öğün 2',
  'Öğün 3',
  'Öğün 4',
  'Öğün 5'
];
const LAST_PORTION_KEY = 'makrotakip_last_portion_v1';
const RECENT_FOODS_KEY = 'makrotakip_recent_foods_v1';

function normalizeSource(raw: unknown): DataSourceType {
  const allowed: DataSourceType[] = ['Veritabanı', 'AI Tahmini', 'Etiket'];
  if (typeof raw === 'string' && (allowed as string[]).includes(raw)) return raw as DataSourceType;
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
  const unitObj = item.units.find((u) => u.name === item.unitName) || item.units[item.units.length - 1];
  const total = Math.round(Math.max(0, item.quantity) * Math.max(0, unitObj.gramsOrMl) * 10) / 10;
  const ratio = total / 100;

  let kcal = item.basePer100g.kcal === null ? 0 : item.basePer100g.kcal * ratio;
  let protein = item.basePer100g.protein === null ? 0 : item.basePer100g.protein * ratio;
  let carbs = item.basePer100g.carbs === null ? 0 : item.basePer100g.carbs * ratio;
  let fat = item.basePer100g.fat === null ? 0 : item.basePer100g.fat * ratio;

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
    missingNutrition: Boolean(item.missingNutrition),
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
  const isLiquid = Boolean(raw.isLiquid);
  const g = Math.max(1, Number(raw.defaultVolumeMl || raw.grams || raw.servingSizeGrams) || 100);

  let units: PortionUnit[];
  if (isLiquid) {
    units = Array.isArray(raw.units) && raw.units.length > 0 ? raw.units : resolveDrinkUnits(raw);
  } else {
    units = resolveFoodPortions({
      name: cName,
      categoryHint: raw.categoryHint,
      pieceGrams: raw.pieceGrams,
      servingGrams: g,
      isLiquid: false
    }).units;
  }

  const per100g = raw.per100ml || raw.per100g || {
    kcal: raw.kcal === null ? null : Math.round(((Number(raw.kcal) || 0) / g) * 100),
    protein: raw.protein === null ? null : Number((((Number(raw.protein) || 0) / g) * 100).toFixed(1)),
    carbs: raw.carbs === null ? null : Number((((Number(raw.carbs) || 0) / g) * 100).toFixed(1)),
    fat: raw.fat === null ? null : Number((((Number(raw.fat) || 0) / g) * 100).toFixed(1))
  };

  let lastMap: Record<string, { unitName: string; quantity: number }> = {};
  try {
    lastMap = JSON.parse(localStorage.getItem(LAST_PORTION_KEY) || '{}');
  } catch {}
  const saved = lastMap[normalizeSearchText(cName)];
  const matchedUnit = saved ? units.find((u) => u.name === saved.unitName) : undefined;
  const preferredUnit = raw.defaultUnitName ? units.find((u) => u.name === raw.defaultUnitName) : undefined;
  const defaultUnit = matchedUnit || preferredUnit || units[0];
  const defaultQty = matchedUnit && saved ? saved.quantity : 1;

  return computeBasketItem({
    id: crypto.randomUUID(),
    name: cName,
    brand: raw.brand || '',
    imageUrl: raw.imageUrl || '',
    estimated: Boolean(raw.estimated),
    missingNutrition: Boolean(raw.missingNutrition) || per100g.kcal === null,
    categoryHint: raw.categoryHint,
    ingredients: Array.isArray(raw.ingredients) ? raw.ingredients : undefined,
    units,
    unitName: defaultUnit.name,
    quantity: defaultQty,
    grams: defaultUnit.gramsOrMl,
    kcal: Math.round(Number(raw.kcal) || 0),
    protein: Number(raw.protein) || 0,
    carbs: Number(raw.carbs) || 0,
    fat: Number(raw.fat) || 0,
    source: normalizeSource(raw.source),
    isLiquid,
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

    const recent: any[] = JSON.parse(localStorage.getItem(RECENT_FOODS_KEY) || '[]');
    const filtered = recent.filter((r) => normalizeSearchText(r.name) !== normalizeSearchText(item.name));
    filtered.unshift({
      id: item.id,
      name: item.name,
      brand: item.brand,
      isLiquid: item.isLiquid,
      grams: item.grams,
      kcal: item.kcal,
      protein: item.protein,
      carbs: item.carbs,
      fat: item.fat,
      source: item.source,
      per100g: item.basePer100g
    });
    localStorage.setItem(RECENT_FOODS_KEY, JSON.stringify(filtered.slice(0, 12)));
  } catch {}
}

function splitMultiFoodQuery(q: string): string[] {
  return q
    .split(/,| ve | ile |\n/i)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2);
}

export const FoodLogger: React.FC<Props> = ({
  date,
  initialMeal,
  initialMode = 'search',
  existingMealLogs = [],
  onClose,
  onSaved,
  onEditExistingLog,
  onDeleteExistingLog
}) => {
  const [mealName, setMealName] = useState(initialMeal);
  const [mode, setMode] = useState<'search' | 'drinks' | 'quick'>(initialMode);
  const [sheetFull, setSheetFull] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [aiCards, setAiCards] = useState<BasketItem[]>([]);
  const [openDetailId, setOpenDetailId] = useState<string | null>(null);
  const [clarifyPrompts, setClarifyPrompts] = useState<string[]>([]);

  const [drinkQuery, setDrinkQuery] = useState('');
  const [drinkResults, setDrinkResults] = useState<any[]>(DRINK_CATALOG);
  const [addedDrinkId, setAddedDrinkId] = useState<string | null>(null);

  const [pendingLabel, setPendingLabel] = useState<any>(null);
  const [customProducts, setCustomProducts] = useState<any[]>([]);
  const [savedMeals, setSavedMeals] = useState<any[]>([]);
  const [expandedMealId, setExpandedMealId] = useState<string | null>(null);
  const [templateDrafts, setTemplateDrafts] = useState<Record<string, BasketItem[]>>({});

  const [activeEditor, setActiveEditor] = useState<BasketItem | null>(null);
  const [basket, setBasket] = useState<BasketItem[]>([]);
  const [basketOpen, setBasketOpen] = useState(false);
  const [duplicateWarning, setDuplicateWarning] = useState<{ item: BasketItem; onConfirm: () => void } | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [recording, setRecording] = useState(false);

  const sheetTouchYRef = useRef<number | null>(null);
  const seqRef = useRef(0);
  const speechRef = useRef<any>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const labelInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    void loadLocalLists();
    return () => {
      cancelActiveAiRequest();
      speechRef.current?.stop?.();
    };
  }, []);

  function showToast(msg: string) {
    setToast(msg);
    window.setTimeout(() => setToast(''), 2200);
  }

  async function loadLocalLists() {
    const [prods, meals] = await Promise.all([dbService.getCustomProducts(), dbService.getSavedMeals()]);
    setCustomProducts(prods || []);
    setSavedMeals(meals || []);
    const drafts: Record<string, BasketItem[]> = {};
    for (const sm of meals || []) drafts[sm.id] = (sm.items || []).map((it: any) => buildBasketItemFromRaw(it));
    setTemplateDrafts(drafts);
  }

  async function saveToCustomOnce(item: BasketItem) {
    const norm = normalizeSearchText(item.name);
    const exists = customProducts.some((cp) => normalizeSearchText(cp.name) === norm);
    if (exists) return;
    await dbService.saveCustomProduct({
      id: crypto.randomUUID(),
      name: cleanFoodName(item.name),
      brand: item.brand || '',
      source: normalizeSource(item.source),
      servingSizeGrams: Math.max(1, item.grams || 100),
      per100g: {
        kcal: item.basePer100g.kcal ?? 0,
        protein: item.basePer100g.protein ?? 0,
        carbs: item.basePer100g.carbs ?? 0,
        fat: item.basePer100g.fat ?? 0
      },
      createdAt: Date.now()
    });
    await loadLocalLists();
  }

  function addToBasketWithCheck(item: BasketItem) {
    const computed = computeBasketItem(item);
    if (computed.kcal < 0 || computed.kcal > 4000 || computed.grams <= 0) {
      setError('Geçersiz besin değeri.');
      return;
    }
    saveLastPortion(computed);
    const key = normalizeSearchText(computed.name);
    const exists = basket.some((b) => normalizeSearchText(b.name) === key);
    const commit = () => {
      setBasket((prev) => [...prev, { ...computed, id: crypto.randomUUID() }]);
      setActiveEditor(null);
      setDuplicateWarning(null);
      showToast(`"${computed.name}" eklendi.`);
    };
    if (exists) {
      setDuplicateWarning({ item: computed, onConfirm: commit });
      return;
    }
    commit();
  }

  async function runAiSearch(media?: { base64: string; mimeType: string } | null, overrideQuery?: string) {
    const textVal = (overrideQuery ?? searchQuery).trim();
    const seq = ++seqRef.current;
    const signal = startPhotoAnalysisSignal();
    setLoading(true);
    setError('');

    const prompts: string[] = [];
    const norm = normalizeSearchText(textVal);
    if (norm.includes('omlet') && !/\b\d+\b/.test(norm)) prompts.push('Kaç adet yumurta?');
    if (norm && !norm.includes('yag') && !norm.includes('yağ')) prompts.push('Yağlı mı?');
    if (norm && !norm.includes('pismis') && !norm.includes('çiğ')) prompts.push('Pişmiş mi?');
    setClarifyPrompts(prompts);

    try {
      const res = await callAiApi(
        {
          action: 'analyze_food',
          text: textVal ? `${textVal}. Her yiyecek veya içeceği ayrı kart olarak döndür.` : undefined,
          mediaBase64: media?.base64,
          mimeType: media?.mimeType
        },
        { signal, timeoutMs: 20000, maxRetries: 0 }
      );
      if (seq !== seqRef.current) return;
      const rawItems = Array.isArray(res.items) ? res.items : [];
      const parts = textVal ? splitMultiFoodQuery(textVal) : [];

      const cards: BasketItem[] = rawItems
        .map((it: any, idx: number) => {
          const grams = Math.max(1, Number(it.grams) || 100);
          const kcal = Math.max(0, Math.round(Number(it.kcal) || 0));
          const pro = Math.max(0, Number((Number(it.protein) || 0).toFixed(1)));
          const carb = Math.max(0, Number((Number(it.carbs) || 0).toFixed(1)));
          const fat = Math.max(0, Number((Number(it.fat) || 0).toFixed(1)));
          const shortTitle = cleanFoodName(it.name || parts[idx] || textVal || 'Ürün');
          const ing: AiIngredient[] = Array.isArray(it.ingredients) ? it.ingredients : [];
          return buildBasketItemFromRaw({
            name: shortTitle,
            brand: 'AI',
            estimated: true,
            source: 'AI Tahmini',
            ingredients: ing,
            grams,
            kcal,
            protein: pro,
            carbs: carb,
            fat,
            per100g: {
              kcal: Math.round((kcal / grams) * 100),
              protein: Number(((pro / grams) * 100).toFixed(1)),
              carbs: Number(((carb / grams) * 100).toFixed(1)),
              fat: Number(((fat / grams) * 100).toFixed(1))
            }
          });
        })
        .filter((x: BasketItem) => x.kcal <= 3500);

      if (cards.length === 0 && textVal) {
        const fallbackCards = (parts.length > 0 ? parts : [textVal]).map((p) =>
          buildBasketItemFromRaw({
            name: cleanFoodName(p),
            brand: 'AI',
            estimated: true,
            source: 'AI Tahmini',
            grams: 150,
            kcal: 220,
            protein: 6,
            carbs: 28,
            fat: 9,
            per100g: { kcal: 147, protein: 4, carbs: 19, fat: 6 }
          })
        );
        setAiCards(fallbackCards);
      } else {
        setAiCards(cards);
      }
    } catch (err: any) {
      if (seq === seqRef.current) setError(err.message || 'AI araması başarısız.');
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }

  async function handleDatabaseSearch(e?: React.FormEvent) {
    if (e) e.preventDefault();
    const q = searchQuery.trim();
    if (q.length < 2) {
      setSearchResults([]);
      setAiCards([]);
      setError('En az 2 harf yaz.');
      return;
    }
    const localHits = searchOfflineFoods(q).slice(0, 30);
    setSearchResults(localHits);
    setAiCards([]);
    setError('');
    if (!navigator.onLine) {
      await runAiSearch(null, q);
      return;
    }
    setLoading(true);
    try {
      const offRemote = await searchFoodDatabase({ query: q });
      const combined = [...localHits, ...(offRemote || [])].map((x: any) => ({
        ...x,
        name: cleanFoodName(x.name),
        source: 'Veritabanı' as DataSourceType
      }));
      if (combined.length > 0) {
        saveFoodsToCache(combined);
        setSearchResults(combined.slice(0, 40));
      } else {
        setSearchResults([]);
        await runAiSearch(null, q);
      }
    } finally {
      setLoading(false);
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
        await runAiSearch(compressed);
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

  function toggleSpeech() {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (recording) {
      speechRef.current?.stop?.();
      setRecording(false);
      return;
    }
    if (!SR) {
      setError('Sesli arama desteklenmiyor.');
      return;
    }
    const rec = new SR();
    rec.lang = 'tr-TR';
    rec.onresult = (ev: any) => {
      const t = ev.results?.[0]?.[0]?.transcript || '';
      if (!t) return;
      setSearchQuery(t);
      void runAiSearch(null, t);
    };
    rec.onend = () => setRecording(false);
    speechRef.current = rec;
    setRecording(true);
    rec.start();
  }

  async function quickAddDrinkDirect(d: DrinkCatalogItem) {
    const units = resolveDrinkUnits(d);
    const defUnit = units.find((u) => u.name === d.defaultUnitName) || units[1];
    const volumeMl = defUnit.gramsOrMl;
    const onlineHits = navigator.onLine ? await searchDrinksOnline(d.name) : [];
    const matched = onlineHits.find((h) => h.per100ml && typeof h.per100ml.kcal === 'number');
    const per100 = matched?.per100ml || {
      kcal: d.kind === 'water' ? 0 : d.isZeroOrDiet ? 0 : 42,
      protein: 0,
      carbs: d.kind === 'water' || d.isZeroOrDiet ? 0 : 10,
      fat: 0
    };
    const ratio = volumeMl / 100;
    await dbService.addLiquidLog({
      id: crypto.randomUUID(),
      date,
      type: d.kind === 'water' ? 'water' : 'other',
      name: d.name,
      volumeMl,
      kcal: Math.round((per100.kcal || 0) * ratio),
      protein: Number(((per100.protein || 0) * ratio).toFixed(1)),
      carbs: Number(((per100.carbs || 0) * ratio).toFixed(1)),
      fat: Number(((per100.fat || 0) * ratio).toFixed(1)),
      timestamp: Date.now()
    });
    setAddedDrinkId(d.id);
    window.setTimeout(() => setAddedDrinkId(null), 900);
    showToast(`${d.name} (${volumeMl} ml) eklendi.`);
    onSaved();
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

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex flex-col justify-end max-w-full">
      <div
        onTouchStart={(e) => {
          sheetTouchYRef.current = e.touches[0].clientY;
        }}
        onTouchEnd={(e) => {
          if (sheetTouchYRef.current === null) return;
          const dy = e.changedTouches[0].clientY - sheetTouchYRef.current;
          if (dy < -80) setSheetFull(true);
          else if (dy > 130) {
            if (basket.length > 0) setConfirmClose(true);
            else onClose();
          }
          sheetTouchYRef.current = null;
        }}
        className={`bg-zinc-950 border-t border-zinc-800 rounded-t-3xl flex flex-col overflow-y-auto overflow-x-hidden transition-all duration-200 ${
          sheetFull ? 'h-[95vh]' : 'h-[62vh]'
        }`}
      >
        <div className="flex flex-col border-b border-zinc-800 bg-zinc-900/95 sticky top-0 z-20">
          <button type="button" onClick={() => setSheetFull((f) => !f)} className="w-10 h-1 rounded-full bg-zinc-700 mx-auto mt-2" />
          <div className="flex items-center justify-between px-4 py-2 gap-2">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <button
                type="button"
                onClick={() => (basket.length > 0 ? setConfirmClose(true) : onClose())}
                className="p-1.5 bg-zinc-800 rounded-xl text-zinc-200 shrink-0"
                aria-label="Geri"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <select
                value={mealName}
                onChange={(e) => setMealName(e.target.value)}
                className="bg-zinc-950 border border-zinc-700 text-emerald-400 text-xs font-semibold px-2 py-1.5 rounded-xl outline-none max-w-[140px]"
              >
                {DEFAULT_MEALS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => labelInputRef.current?.click()}
                className="px-2 py-1.5 bg-zinc-800 border border-zinc-700 rounded-xl text-[11px] text-zinc-200 flex items-center gap-1 shrink-0"
              >
                <Tag className="w-3.5 h-3.5 text-emerald-400" /> Etiket
              </button>
              <input
                ref={labelInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={(e) => void handlePhotoUpload(e, 'label')}
                className="hidden"
              />
            </div>
            <button
              type="button"
              onClick={() => (basket.length > 0 ? setConfirmClose(true) : onClose())}
              className="p-1.5 bg-zinc-800 border border-zinc-700 rounded-full text-zinc-200 shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-3 gap-1.5 px-3 pb-2.5">
            {(
              [
                ['search', 'Yemek', Search],
                ['drinks', 'İçecek', Sparkles],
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
                className={`flex items-center justify-center gap-1.5 py-2 rounded-full text-xs whitespace-nowrap ${
                  mode === key ? 'bg-emerald-400 text-black font-bold' : 'bg-zinc-800 text-zinc-300'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="p-3.5 pb-24 flex-1 space-y-3 min-w-0">
          {toast && (
            <div className="p-2.5 bg-emerald-950 border border-emerald-700 text-emerald-300 rounded-2xl text-xs font-semibold flex items-center gap-1.5">
              <Check className="w-4 h-4" /> {toast}
            </div>
          )}
          {loading && (
            <div className="p-2.5 bg-zinc-900 border border-emerald-400/50 rounded-2xl flex items-center justify-between text-xs text-emerald-400">
              <span className="flex items-center gap-2 font-semibold">
                <Loader2 className="w-4 h-4 animate-spin" /> Aranıyor...
              </span>
              <button
                type="button"
                onClick={() => {
                  seqRef.current += 1;
                  cancelActiveAiRequest();
                  setLoading(false);
                }}
                className="px-2 py-1 rounded-xl bg-rose-950 text-rose-300 border border-rose-700 font-bold flex items-center gap-1"
              >
                <StopCircle className="w-3.5 h-3.5" /> Durdur
              </button>
            </div>
          )}
          {error && <div className="p-2.5 bg-red-950/60 border border-red-800 rounded-2xl text-red-200 text-xs">{error}</div>}

          {pendingLabel && (
            <div className="bg-zinc-900 border border-emerald-400/50 rounded-2xl p-3 space-y-2 text-xs">
              <input
                type="text"
                value={pendingLabel.name}
                onChange={(e) => setPendingLabel({ ...pendingLabel, name: e.target.value })}
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-white"
              />
              <div className="flex gap-2">
                <button type="button" onClick={() => setPendingLabel(null)} className="flex-1 py-2 bg-zinc-800 rounded-xl">
                  Vazgeç
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const item = buildBasketItemFromRaw(pendingLabel);
                    void saveToCustomOnce(item);
                    addToBasketWithCheck(item);
                    setPendingLabel(null);
                  }}
                  className="flex-[2] py-2 bg-emerald-400 text-black font-bold rounded-xl"
                >
                  Ekle
                </button>
              </div>
            </div>
          )}

          {activeEditor && (
            <div className="space-y-3 bg-zinc-900 p-3.5 rounded-2xl border border-emerald-400/60 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-bold text-white text-sm truncate">
                    {activeEditor.name} {activeEditor.estimated ? '[tahmini]' : ''}
                  </div>
                  <div className="text-[11px] text-emerald-400 font-semibold">
                    {activeEditor.kcal} kcal • <span className="text-purple-400">P:{activeEditor.protein}g</span> •{' '}
                    <span className="text-amber-400">K:{activeEditor.carbs}g</span> •{' '}
                    <span className="text-pink-400">Y:{activeEditor.fat}g</span>
                  </div>
                </div>
                <button type="button" onClick={() => setActiveEditor(null)} className="p-1 text-zinc-400">
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {activeEditor.units.map((u) => (
                  <button
                    key={u.name}
                    type="button"
                    onClick={() => setActiveEditor(computeBasketItem({ ...activeEditor, unitName: u.name }))}
                    className={`px-2.5 py-1 rounded-full font-semibold ${
                      activeEditor.unitName === u.name ? 'bg-emerald-400 text-black' : 'bg-zinc-950 text-zinc-300 border border-zinc-800'
                    }`}
                  >
                    {u.name}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <span className="text-zinc-400">Adet/Miktar:</span>
                <input
                  type="number"
                  step="0.5"
                  min="0.5"
                  value={activeEditor.quantity}
                  onChange={(e) =>
                    setActiveEditor(
                      computeBasketItem({ ...activeEditor, quantity: Math.max(0.5, Number(e.target.value) || 1) })
                    )
                  }
                  className="w-24 bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-1.5 text-white font-bold"
                />
                <span className="text-zinc-400">({Math.round(activeEditor.grams)}g)</span>
              </div>

              {!activeEditor.isLiquid && (
                <div className="flex gap-3 text-[11px]">
                  <label className="flex items-center gap-1 text-zinc-300">
                    <input
                      type="checkbox"
                      checked={Boolean(activeEditor.includeMilk)}
                      onChange={(e) => setActiveEditor(computeBasketItem({ ...activeEditor, includeMilk: e.target.checked }))}
                      className="accent-emerald-400"
                    />
                    Süt
                  </label>
                  <label className="flex items-center gap-1 text-zinc-300">
                    <input
                      type="checkbox"
                      checked={Boolean(activeEditor.includeOil)}
                      onChange={(e) => setActiveEditor(computeBasketItem({ ...activeEditor, includeOil: e.target.checked }))}
                      className="accent-emerald-400"
                    />
                    Yağ
                  </label>
                  {activeEditor.includeMilk && (
                    <select
                      value={activeEditor.milkType || 'lactose_free'}
                      onChange={(e) => setActiveEditor(computeBasketItem({ ...activeEditor, milkType: e.target.value }))}
                      className="bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-0.5 text-white"
                    >
                      {Object.entries(MILK_PRESETS).map(([k, v]: any) => (
                        <option key={k} value={k}>
                          {v.label}
                        </option>
                      ))}
                    </select>
                  )}
                  {activeEditor.includeOil && (
                    <select
                      value={activeEditor.oilType || 'olive_oil'}
                      onChange={(e) => setActiveEditor(computeBasketItem({ ...activeEditor, oilType: e.target.value as any }))}
                      className="bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-0.5 text-white"
                    >
                      {Object.entries(OIL_PRESETS).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v.label}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setActiveEditor(null)}
                  className="flex-1 py-2.5 bg-zinc-800 text-zinc-200 rounded-xl font-semibold"
                >
                  Vazgeç
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void saveToCustomOnce(activeEditor);
                    addToBasketWithCheck(activeEditor);
                  }}
                  className="flex-[2] py-2.5 bg-emerald-400 text-black font-bold rounded-xl flex items-center justify-center gap-1.5"
                >
                  <Plus className="w-4 h-4" /> Ekle
                </button>
              </div>
            </div>
          )}

          {mode === 'search' && (
            <div className="space-y-3">
              <form onSubmit={(e) => void handleDatabaseSearch(e)} className="relative flex items-center">
                <input
                  type="text"
                  placeholder="Yemek ara (örn: çörek, sufle, omlet)..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-2xl pl-4 pr-28 py-3 text-sm text-white outline-none focus:border-emerald-400"
                />
                <div className="absolute right-2 flex items-center gap-1">
                  <button
                    type="button"
                    onClick={toggleSpeech}
                    aria-label="Sesli ara"
                    className={`p-2 rounded-xl ${recording ? 'bg-rose-500 text-white' : 'text-zinc-300 hover:text-white'}`}
                  >
                    {recording ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => photoInputRef.current?.click()}
                    aria-label="Fotoğraf ile ara"
                    className="p-2 rounded-xl text-zinc-300 hover:text-white"
                  >
                    <Camera className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void runAiSearch(null)}
                    aria-label="AI ile ara"
                    className="p-2 rounded-xl bg-emerald-400/20 text-emerald-300"
                  >
                    <Sparkles className="w-4 h-4" />
                  </button>
                </div>
                <input
                  ref={photoInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={(e) => void handlePhotoUpload(e, 'food')}
                  className="hidden"
                />
              </form>

              {clarifyPrompts.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {clarifyPrompts.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => void runAiSearch(null, `${searchQuery} (${p})`)}
                      className="px-2.5 py-1 rounded-full bg-zinc-900 border border-emerald-500/40 text-[11px] text-emerald-300"
                    >
                      {p}
                    </button>
                  ))}
                </div>
              )}

              {aiCards.map((card) => {
                const detOpen = openDetailId === card.id;
                return (
                  <div key={card.id} className="p-3 bg-zinc-900 border border-zinc-800 rounded-2xl space-y-2 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-bold text-sm text-white truncate">
                          {card.name} <span className="text-[11px] font-semibold text-emerald-400">[tahmini]</span>
                        </div>
                        <div className="text-zinc-300">
                          {card.kcal} kcal • <span className="text-purple-400">P:{card.protein}g</span> •{' '}
                          <span className="text-amber-400">K:{card.carbs}g</span> •{' '}
                          <span className="text-pink-400">Y:{card.fat}g</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setActiveEditor(card)}
                          className="px-2.5 py-1.5 bg-zinc-800 text-zinc-200 rounded-xl font-semibold"
                        >
                          Ölçü
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            void saveToCustomOnce(card);
                            addToBasketWithCheck(card);
                          }}
                          className="px-3 py-1.5 bg-emerald-400 text-black font-bold rounded-xl"
                        >
                          Ekle
                        </button>
                      </div>
                    </div>
                    {card.ingredients && card.ingredients.length > 0 && (
                      <div>
                        <button
                          type="button"
                          onClick={() => setOpenDetailId(detOpen ? null : card.id)}
                          className="text-[11px] text-zinc-400 underline"
                        >
                          {detOpen ? 'Detayı gizle' : 'Detay'}
                        </button>
                        {detOpen && (
                          <div className="mt-1.5 space-y-1 text-[11px] text-zinc-300 bg-zinc-950 p-2 rounded-xl">
                            {card.ingredients.map((ing, i) => (
                              <div key={i} className="flex justify-between">
                                <span>
                                  {ing.name} ({ing.grams}g)
                                </span>
                                <span>{ing.kcal} kcal</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}

              {searchResults.map((item) => (
                <div
                  key={item.id}
                  className="p-3 bg-zinc-900 border border-zinc-800 rounded-2xl flex justify-between items-center gap-2"
                >
                  <button
                    type="button"
                    onClick={() => setActiveEditor(buildBasketItemFromRaw(item))}
                    className="flex-1 text-left min-w-0"
                  >
                    <div className="font-semibold text-sm text-white truncate">{cleanFoodName(item.name)}</div>
                    <div className="text-xs text-zinc-400 truncate">
                      {item.brand} • 100g: {item.per100g.kcal} kcal
                    </div>
                  </button>
                  {basketKeys.has(normalizeSearchText(item.name)) && (
                    <span className="text-[11px] font-bold text-emerald-400">✓</span>
                  )}
                </div>
              ))}

              {!loading && aiCards.length === 0 && searchResults.length === 0 && (
                <div className="py-6 text-center text-xs text-zinc-400">
                  Yemek adı yaz, sesle söyle veya kamera ile fotoğraf seç.
                </div>
              )}
            </div>
          )}

          {mode === 'drinks' && (
            <div className="space-y-3">
              <input
                type="text"
                placeholder="İçecek filtrele (kola, ayran, limonata...)"
                value={drinkQuery}
                onChange={(e) => {
                  const val = e.target.value;
                  setDrinkQuery(val);
                  setDrinkResults(searchDrinkCatalogInstant(val));
                }}
                className="w-full bg-zinc-900 border border-zinc-800 rounded-2xl px-4 py-2.5 text-sm text-white outline-none focus:border-sky-400"
              />
              <div className="grid grid-cols-3 gap-2">
                {drinkResults.map((d: DrinkCatalogItem) => {
                  const isAdded = addedDrinkId === d.id;
                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => void quickAddDrinkDirect(d)}
                      className={`p-3 rounded-2xl border flex flex-col items-center justify-center gap-1 text-center transition ${
                        isAdded
                          ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                          : 'bg-zinc-900 border-zinc-800 hover:border-sky-400/60 text-white'
                      }`}
                    >
                      <span className="text-2xl">{isAdded ? '✓' : d.icon}</span>
                      <span className="text-xs font-semibold truncate w-full">{d.name}</span>
                      <span className="text-[10px] text-zinc-400">{d.defaultMl} ml</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {mode === 'quick' && (
            <div className="space-y-2.5">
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
                    <div className="text-sm font-semibold text-white truncate">{cleanFoodName(cp.name)}</div>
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
                  <div key={sm.id} className="bg-zinc-900 border border-zinc-800 rounded-2xl overflow-hidden">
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
                        Ekle
                      </button>
                    </div>
                  </div>
                );
              })}
              {customProducts.length === 0 && savedMeals.length === 0 && (
                <div className="py-6 text-center text-xs text-zinc-400">Henüz kayıtlı ürün veya öğün yok.</div>
              )}
            </div>
          )}

          {existingMealLogs.length > 0 && (
            <section className="bg-zinc-900/70 border border-zinc-800 rounded-2xl p-3 space-y-2">
              <div className="text-xs font-bold text-zinc-300">Öğündeki Ürünler ({existingMealLogs.length})</div>
              {existingMealLogs.map((ex) => (
                <div key={ex.id} className="flex justify-between items-center gap-2 text-xs bg-zinc-950 px-3 py-2 rounded-xl">
                  <div className="min-w-0 flex-1">
                    <div className="text-zinc-200 truncate">{ex.name}</div>
                    <div className="text-emerald-400 font-semibold">{ex.kcal} kcal</div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {onEditExistingLog && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onEditExistingLog(ex);
                        }}
                        className="p-1.5 text-zinc-300 hover:text-emerald-400"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                    )}
                    {onDeleteExistingLog && (
                      <button type="button" onClick={() => void onDeleteExistingLog(ex.id)} className="p-1.5 text-rose-400">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </section>
          )}
        </div>

        <div className="fixed bottom-0 inset-x-0 z-30 bg-zinc-900/95 backdrop-blur border-t border-zinc-800 pb-safe max-w-md mx-auto">
          {basketOpen && basket.length > 0 && (
            <div className="max-h-60 overflow-y-auto p-3 space-y-2 border-b border-zinc-800 bg-zinc-950">
              {basket.map((b) => (
                <div
                  key={b.id}
                  className="p-2.5 rounded-xl bg-zinc-900 border border-zinc-800 flex items-center justify-between gap-2 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setActiveEditor(b);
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
            <button type="button" onClick={() => setBasketOpen((o) => !o)} className="flex items-center gap-2 text-left min-w-0">
              <ShoppingBag className="w-4 h-4 text-emerald-400 shrink-0" />
              <span className="text-xs font-bold text-white truncate">
                {basket.length} ürün, {totalBasketKcal} kcal
              </span>
            </button>
            <button
              type="button"
              disabled={basket.length === 0}
              onClick={() => void saveBasketToDiary()}
              className="px-4 py-2.5 bg-emerald-400 disabled:opacity-40 text-black font-extrabold rounded-xl text-xs flex items-center gap-1.5 shrink-0"
            >
              <Check className="w-4 h-4" /> Kaydet
            </button>
          </div>
        </div>

        {duplicateWarning && (
          <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
            <div className="bg-zinc-900 border border-zinc-700 rounded-2xl p-4 max-w-sm w-full space-y-3 text-xs">
              <div className="flex items-center gap-2 font-bold text-emerald-300">
                <AlertTriangle className="w-4 h-4" /> Aynı ürün eklenecek
              </div>
              <p className="text-zinc-300">&quot;{duplicateWarning.item.name}&quot; zaten eklendi.</p>
              <div className="flex gap-2">
                <button type="button" onClick={() => setDuplicateWarning(null)} className="flex-1 py-2.5 bg-zinc-800 rounded-xl">
                  Vazgeç
                </button>
                <button
                  type="button"
                  onClick={duplicateWarning.onConfirm}
                  className="flex-1 py-2.5 bg-emerald-400 text-black font-bold rounded-xl"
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
              <div className="font-bold text-white">Kaydedilmemiş ürünler var ({basket.length})</div>
              <div className="flex gap-2">
                <button type="button" onClick={() => setConfirmClose(false)} className="flex-1 py-2.5 bg-zinc-800 rounded-xl">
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
    </div>
  );
};