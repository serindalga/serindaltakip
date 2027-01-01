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
  initialMode?: 'search' | 'drinks' | 'ai_search' | 'photo' | 'label' | 'quick';
  existingMealLogs?: FoodLogEntry[];
  onClose: () => void;
  onSaved: () => void;
  onEditExistingLog?: (entry: FoodLogEntry) => void;
  onDeleteExistingLog?: (id: string) => Promise<void>;
}

interface DrinkCatalogItem {
  id: string;
  name: string;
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

const TURKISH_DISH_SYNONYMS: Record<
  string,
  { queryEn: string; kcal: number; protein: number; carbs: number; fat: number; grams: number }
> = {
  sufle: { queryEn: 'chocolate souffle dessert', kcal: 290, protein: 6.5, carbs: 34, fat: 14.5, grams: 120 },
  kunefe: { queryEn: 'kunefe turkish cheese pastry', kcal: 365, protein: 7, carbs: 42, fat: 19, grams: 140 },
  baklava: { queryEn: 'baklava pastry', kcal: 420, protein: 6.5, carbs: 48, fat: 23, grams: 80 },
  sutlac: { queryEn: 'rice pudding', kcal: 125, protein: 3.4, carbs: 21, fat: 3.2, grams: 180 },
  iskender: { queryEn: 'doner kebab yogurt tomato sauce', kcal: 175, protein: 12, carbs: 11, fat: 9.5, grams: 320 },
  manti: { queryEn: 'dumplings yogurt garlic', kcal: 185, protein: 8.5, carbs: 24, fat: 6.2, grams: 250 },
  karniyarik: { queryEn: 'stuffed eggplant ground beef', kcal: 135, protein: 7.5, carbs: 8, fat: 8.2, grams: 220 },
  lahmacun: { queryEn: 'lahmacun flatbread meat', kcal: 210, protein: 10.5, carbs: 23, fat: 8.1, grams: 140 },
  menemen: { queryEn: 'scrambled eggs tomatoes peppers', kcal: 140, protein: 7.8, carbs: 5.5, fat: 9.6, grams: 220 }
};

const DRINK_UNITS: PortionUnit[] = [
  { name: 'shot', gramsOrMl: 30 },
  { name: 'fincan', gramsOrMl: 70 },
  { name: 'çay bardağı', gramsOrMl: 100 },
  { name: 'su bardağı', gramsOrMl: 200 },
  { name: 'kupa', gramsOrMl: 300 },
  { name: 'kutu', gramsOrMl: 330 },
  { name: 'küçük şişe', gramsOrMl: 500 },
  { name: 'büyük şişe', gramsOrMl: 1000 },
  { name: 'ml', gramsOrMl: 1 }
];

const DRINK_CATALOG: DrinkCatalogItem[] = [
  { id: 'd_su', name: 'Su', aliases: ['icme suyu', 'dogal su'], queryEn: 'water tap', defaultUnitName: 'su bardağı', defaultMl: 200, kind: 'water' },
  { id: 'd_maden', name: 'Sade Maden Suyu', aliases: ['soda', 'sade soda'], queryEn: 'carbonated water mineral', defaultUnitName: 'küçük şişe', defaultMl: 200, kind: 'bottle' },
  { id: 'd_kola', name: 'Kola', aliases: ['cola', 'klasik kola'], queryEn: 'cola carbonated beverage', defaultUnitName: 'kutu', defaultMl: 330, kind: 'can' },
  { id: 'd_kola_zero', name: 'Kola Zero', aliases: ['cola zero', 'sekersiz kola', 'cola light', 'diyet kola'], queryEn: 'cola diet zero calorie', isZeroOrDiet: true, defaultUnitName: 'kutu', defaultMl: 330, kind: 'can' },
  { id: 'd_ayran', name: 'Ayran', aliases: ['yayik ayran'], queryEn: 'ayran yogurt drink', defaultUnitName: 'su bardağı', defaultMl: 200, kind: 'glass' },
  { id: 'd_kefir', name: 'Kefir', aliases: ['sade kefir'], queryEn: 'kefir plain', defaultUnitName: 'su bardağı', defaultMl: 200, kind: 'glass' },
  { id: 'd_sut_tam', name: 'Tam Yağlı Süt', aliases: ['sut'], queryEn: 'milk whole', defaultUnitName: 'su bardağı', defaultMl: 200, kind: 'glass' },
  { id: 'd_sut_laktozsuz', name: 'Laktozsuz Süt', aliases: ['laktozsuz'], queryEn: 'lactose free milk', defaultUnitName: 'su bardağı', defaultMl: 200, kind: 'glass' },
  { id: 'd_cay', name: 'Siyah Çay', aliases: ['cay', 'demli cay'], queryEn: 'tea black brewed', defaultUnitName: 'çay bardağı', defaultMl: 100, kind: 'tea' },
  { id: 'd_turk_kahvesi', name: 'Türk Kahvesi', aliases: ['turk kahvesi'], queryEn: 'coffee turkish', defaultUnitName: 'fincan', defaultMl: 70, kind: 'coffee' },
  { id: 'd_filtre_kahve', name: 'Filtre Kahve', aliases: ['americano'], queryEn: 'coffee brewed black', defaultUnitName: 'kupa', defaultMl: 300, kind: 'coffee' },
  { id: 'd_espresso', name: 'Espresso', aliases: ['single espresso'], queryEn: 'espresso', defaultUnitName: 'shot', defaultMl: 30, kind: 'espresso' },
  { id: 'd_latte', name: 'Latte', aliases: ['caffe latte'], queryEn: 'coffee latte milk', defaultUnitName: 'kupa', defaultMl: 300, kind: 'coffee' },
  { id: 'd_portakal_suyu', name: 'Portakal Suyu', aliases: ['taze portakal suyu'], queryEn: 'orange juice', defaultUnitName: 'su bardağı', defaultMl: 200, kind: 'glass' },
  { id: 'd_salgam', name: 'Şalgam Suyu', aliases: ['salgam'], queryEn: 'turnip juice', defaultUnitName: 'su bardağı', defaultMl: 200, kind: 'glass', estimatedOnly: true },
  { id: 'd_enerji_zero', name: 'Şekersiz Enerji İçeceği', aliases: ['redbull sugarfree', 'monster zero'], queryEn: 'energy drink sugar free', isZeroOrDiet: true, defaultUnitName: 'kutu', defaultMl: 250, kind: 'can' },
  { id: 'd_protein_shake', name: 'Hazır Protein İçecek', aliases: ['protein shake'], queryEn: 'protein drink ready to drink', defaultUnitName: 'küçük şişe', defaultMl: 330, kind: 'bottle' }
];

function isZeroQuery(q: string): boolean {
  const n = normalizeSearchText(q);
  return n.includes('zero') || n.includes('sekersiz') || n.includes('diet') || n.includes('light');
}

function resolveDrinkUnits(entry?: Partial<DrinkCatalogItem>): PortionUnit[] {
  if (entry?.kind === 'espresso') return [DRINK_UNITS[0], DRINK_UNITS[8]];
  if (entry?.kind === 'coffee') return [DRINK_UNITS[1], DRINK_UNITS[2], DRINK_UNITS[3], DRINK_UNITS[4], DRINK_UNITS[8]];
  if (entry?.kind === 'tea') return [DRINK_UNITS[2], DRINK_UNITS[3], DRINK_UNITS[4], DRINK_UNITS[8]];
  if (entry?.kind === 'can') return [DRINK_UNITS[5], DRINK_UNITS[3], DRINK_UNITS[4], DRINK_UNITS[8]];
  if (entry?.kind === 'bottle') return [DRINK_UNITS[6], DRINK_UNITS[7], DRINK_UNITS[5], DRINK_UNITS[3], DRINK_UNITS[8]];
  return [DRINK_UNITS[2], DRINK_UNITS[3], DRINK_UNITS[4], DRINK_UNITS[5], DRINK_UNITS[6], DRINK_UNITS[7], DRINK_UNITS[8]];
}

function searchDrinkCatalogInstant(query: string): DrinkCatalogItem[] {
  const n = normalizeSearchText(query.trim());
  if (n.length < 2) return [];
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

  const missing = Boolean(item.missingNutrition);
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
    missingNutrition: missing,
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
  const [mode, setMode] = useState<'search' | 'drinks' | 'ai_search' | 'photo' | 'label' | 'quick'>(initialMode);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [drinkQuery, setDrinkQuery] = useState('');
  const [drinkResults, setDrinkResults] = useState<any[]>([]);

  const [aiText, setAiText] = useState('');
  const [aiQuestion, setAiQuestion] = useState('');
  const [aiIngredients, setAiIngredients] = useState<AiIngredient[]>([]);
  const [aiResults, setAiResults] = useState<BasketItem[]>([]);
  const [photoResults, setPhotoResults] = useState<BasketItem[]>([]);
  const [understoodText, setUnderstoodText] = useState('');
  const [pendingLabel, setPendingLabel] = useState<any>(null);

  const [recentFoods, setRecentFoods] = useState<any[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(RECENT_FOODS_KEY) || '[]');
    } catch {
      return [];
    }
  });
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
  const [recordingTarget, setRecordingTarget] = useState<'search' | 'ai_search' | null>(null);

  const sheetTouchYRef = useRef<number | null>(null);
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

  function showToast(msg: string) {
    setToast(msg);
    window.setTimeout(() => setToast(''), 2500);
  }

  async function loadLocalLists() {
    const [prods, meals] = await Promise.all([dbService.getCustomProducts(), dbService.getSavedMeals()]);
    setCustomProducts(prods || []);
    setSavedMeals(meals || []);
    const drafts: Record<string, BasketItem[]> = {};
    for (const sm of meals || []) drafts[sm.id] = (sm.items || []).map((it: any) => buildBasketItemFromRaw(it));
    setTemplateDrafts(drafts);
  }

  function addToBasketWithCheck(item: BasketItem) {
    const computed = computeBasketItem(item);
    if (computed.kcal < 0 || computed.kcal > 4000 || computed.grams <= 0) {
      setError('Mantıksız besin sonucu algılandı, kaydedilmedi.');
      return;
    }
    saveLastPortion(computed);
    try {
      setRecentFoods(JSON.parse(localStorage.getItem(RECENT_FOODS_KEY) || '[]'));
    } catch {}
    const key = normalizeSearchText(computed.name);
    const exists = basket.some((b) => normalizeSearchText(b.name) === key);
    const commit = () => {
      setBasket((prev) => [...prev, { ...computed, id: crypto.randomUUID() }]);
      setActiveEditor(null);
      setDuplicateWarning(null);
      showToast(`"${computed.name}" öğüne eklendi.`);
    };
    if (exists) {
      setDuplicateWarning({ item: computed, onConfirm: commit });
      return;
    }
    commit();
  }

  async function handleDatabaseSearch(e?: React.FormEvent) {
    if (e) e.preventDefault();
    const q = searchQuery.trim();
    if (q.length < 2) {
      setSearchResults([]);
      setError('Aramak için en az 2 harf yaz.');
      return;
    }
    const norm = normalizeSearchText(q);
    const syn = TURKISH_DISH_SYNONYMS[norm];
    const localHits = searchOfflineFoods(q).slice(0, 40);
    const synHits = syn
      ? [
          {
            id: `syn_${norm}`,
            name: cleanFoodName(q),
            brand: 'Türk Mutfağı',
            servingSizeGrams: syn.grams,
            per100g: {
              kcal: Math.round((syn.kcal / syn.grams) * 100),
              protein: Number(((syn.protein / syn.grams) * 100).toFixed(1)),
              carbs: Number(((syn.carbs / syn.grams) * 100).toFixed(1)),
              fat: Number(((syn.fat / syn.grams) * 100).toFixed(1))
            }
          }
        ]
      : [];
    setSearchResults([...synHits, ...localHits]);
    setError('');
    if (!navigator.onLine) return;
    setLoading(true);
    try {
      const [offRemote, usdaRemote] = await Promise.all([
        searchFoodDatabase({ query: q }),
        searchUsdaSurvey(syn?.queryEn || q)
      ]);
      const combined = [...synHits, ...localHits, ...(offRemote || []), ...usdaRemote].map((x: any) => ({
        ...x,
        name: cleanFoodName(x.name),
        source: 'Veritabanı' as DataSourceType
      }));
      if (combined.length > 0) saveFoodsToCache(combined);
      if (combined.length === 0) {
        await runAiFoodAnalysis(null, `${q} tarifinin tahmini malzemeleri ve gramajı`);
      } else {
        setSearchResults(combined.slice(0, 60));
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleDrinkSearch(e?: React.FormEvent) {
    if (e) e.preventDefault();
    const q = drinkQuery.trim();
    if (q.length < 2) {
      setDrinkResults([]);
      return;
    }
    const instant = searchDrinkCatalogInstant(q);
    setDrinkResults(instant);
    if (!navigator.onLine) return;
    setLoading(true);
    try {
      const online = await searchDrinksOnline(q);
      setDrinkResults([...online, ...instant]);
    } finally {
      setLoading(false);
    }
  }

  async function runAiFoodAnalysis(media?: { base64: string; mimeType: string } | null, overrideText?: string) {
    const textVal = (overrideText ?? aiText).trim();
    const seq = ++seqRef.current;
    const signal = startPhotoAnalysisSignal();
    setLoading(true);
    setError('');
    setAiQuestion('');
    const targetMedia = media !== undefined ? media : lastMediaRef.current;

    const lower = normalizeSearchText(textVal);
    if (!targetMedia && lower.includes('omlet') && !/\b\d+\s*(yumurta|adet)\b/.test(lower)) {
      setAiQuestion('Kaç yumurta kullanıldı? (Örn: 2 yumurta + az yağ)');
    }

    try {
      const res = await callAiApi(
        {
          action: 'analyze_food',
          text: textVal ? `${textVal}. Malzemeleri gramıyla ayrı ayrı ver; yalnızca yağ döndürme.` : undefined,
          mediaBase64: targetMedia?.base64,
          mimeType: targetMedia?.mimeType
        },
        { signal, timeoutMs: 20000, maxRetries: 0 }
      );
      if (seq !== seqRef.current) return;
      setUnderstoodText(res.understoodText || '');
      const rawItems = Array.isArray(res.items) ? res.items : [];
      const validIngredients: AiIngredient[] = rawItems
        .map(
          (it: any): AiIngredient => ({
            name: cleanFoodName(it.name || 'Malzeme'),
            grams: Math.max(1, Number(it.grams) || 100),
            kcal: Math.max(0, Math.round(Number(it.kcal) || 0)),
            protein: Math.max(0, Number((Number(it.protein) || 0).toFixed(1))),
            carbs: Math.max(0, Number((Number(it.carbs) || 0).toFixed(1))),
            fat: Math.max(0, Number((Number(it.fat) || 0).toFixed(1)))
          })
        )
        .filter((x: AiIngredient) => x.kcal <= 3000);

      setAiIngredients(validIngredients);

      if (validIngredients.length > 0) {
        const totalGrams = validIngredients.reduce((s: number, x: AiIngredient) => s + x.grams, 0);
        const totalKcal = Math.round(validIngredients.reduce((s: number, x: AiIngredient) => s + x.kcal, 0));
        const totalPro = Number(
          validIngredients.reduce((s: number, x: AiIngredient) => s + x.protein, 0).toFixed(1)
        );
        const totalCarb = Number(
          validIngredients.reduce((s: number, x: AiIngredient) => s + x.carbs, 0).toFixed(1)
        );
        const totalFat = Number(validIngredients.reduce((s: number, x: AiIngredient) => s + x.fat, 0).toFixed(1));

        const totalItem = buildBasketItemFromRaw({
          name: `${cleanFoodName(textVal || res.understoodText || 'AI Öğün')} [tahmini]`,
          brand: 'AI Tarif',
          estimated: true,
          source: 'AI Tahmini',
          grams: totalGrams,
          kcal: totalKcal,
          protein: totalPro,
          carbs: totalCarb,
          fat: totalFat,
          per100g: {
            kcal: Math.round((totalKcal / Math.max(1, totalGrams)) * 100),
            protein: Number(((totalPro / Math.max(1, totalGrams)) * 100).toFixed(1)),
            carbs: Number(((totalCarb / Math.max(1, totalGrams)) * 100).toFixed(1)),
            fat: Number(((totalFat / Math.max(1, totalGrams)) * 100).toFixed(1))
          }
        });
        void saveToCustom(totalItem);

        if (targetMedia) setPhotoResults([totalItem]);
        else setAiResults([totalItem]);
      } else {
        setError('Mantıklı bir malzeme listesi çıkarılamadı, kaydedilmedi.');
      }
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
        protein: 0,
        carbs: 0,
        fat: 0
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
      if (target === 'search') setSearchQuery(t);
      else setAiText((p) => (p ? `${p} ${t}` : t));
    };
    rec.onend = () => setRecordingTarget(null);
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

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex flex-col justify-end max-w-full">
      <div
        onTouchStart={(e) => {
          sheetTouchYRef.current = e.touches[0].clientY;
        }}
        onTouchEnd={(e) => {
          if (sheetTouchYRef.current !== null && e.changedTouches[0].clientY - sheetTouchYRef.current > 140) {
            if (basket.length > 0) setConfirmClose(true);
            else onClose();
          }
          sheetTouchYRef.current = null;
        }}
        className="bg-zinc-950 border-t border-zinc-800 rounded-t-3xl flex flex-col h-[92vh] overflow-y-auto overflow-x-hidden"
      >
        <div className="flex flex-col border-b border-zinc-800 bg-zinc-900/95 sticky top-0 z-20">
          <div className="w-10 h-1 rounded-full bg-zinc-700 mx-auto mt-2" />
          <div className="flex items-center justify-between px-4 py-2.5 gap-2">
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <h2 className="font-bold text-base text-white shrink-0">Besin Ekle</h2>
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
            </div>
            <button
              type="button"
              onClick={() => (basket.length > 0 ? setConfirmClose(true) : onClose())}
              className="p-2 bg-zinc-800 border border-zinc-700 rounded-full text-zinc-200 shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex gap-1.5 px-3 py-2 bg-zinc-900 border-b border-zinc-800 overflow-x-auto no-scrollbar">
          {(
            [
              ['search', 'Ara', Search],
              ['drinks', 'İçecek', Sparkles],
              ['ai_search', 'AI', Sparkles],
              ['photo', 'Foto', Camera],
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
              className={`flex items-center gap-1 px-3 py-1.5 rounded-full text-[11px] whitespace-nowrap shrink-0 ${
                mode === key ? 'bg-emerald-400 text-black font-bold' : 'bg-zinc-800 text-zinc-300'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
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
                <Loader2 className="w-4 h-4 animate-spin" /> Aranıyor...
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
            <div className="p-3 bg-red-950/60 border border-red-800 rounded-2xl text-red-200 text-xs">{error}</div>
          )}
          {aiQuestion && (
            <div className="p-3 bg-zinc-900 border border-emerald-400/60 rounded-2xl text-xs text-emerald-300 font-semibold">
              {aiQuestion}
            </div>
          )}
          {understoodText && (
            <div className="p-3 bg-zinc-900 border border-zinc-800 rounded-2xl text-xs text-zinc-200">
              &quot;{understoodText}&quot;
            </div>
          )}

          {aiIngredients.length > 0 && (
            <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-3 space-y-1.5 text-xs">
              <div className="font-bold text-emerald-400">
                Malzemeler (Toplam: {Math.round(aiIngredients.reduce((s, x) => s + x.kcal, 0))} kcal)
              </div>
              {aiIngredients.map((ing, idx) => (
                <div key={idx} className="flex justify-between text-zinc-200">
                  <span>
                    {ing.name} ({ing.grams}g)
                  </span>
                  <span className="text-zinc-400">{ing.kcal} kcal</span>
                </div>
              ))}
            </div>
          )}

          {activeEditor && (
            <div className="space-y-3 bg-zinc-900 p-4 rounded-2xl border border-emerald-400/60">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="font-bold text-white text-sm truncate">
                    {activeEditor.name} {activeEditor.estimated ? '[tahmini]' : ''}
                  </h3>
                  <span className="text-[11px] text-emerald-400 font-semibold block">
                    {formatPortion(activeEditor.quantity, activeEditor.unitName, activeEditor.grams, activeEditor.isLiquid)}{' '}
                    •{' '}
                    {activeEditor.missingNutrition
                      ? 'değer yok'
                      : `${activeEditor.kcal} kcal • P:${activeEditor.protein}g K:${activeEditor.carbs}g Y:${activeEditor.fat}g`}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    void saveToCustom(activeEditor);
                    showToast('Kaydedildi');
                  }}
                  className="px-2.5 py-1.5 rounded-xl bg-zinc-950 border border-zinc-800 text-[11px] text-emerald-400 flex items-center gap-1 shrink-0"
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
                        computeBasketItem({ ...activeEditor, quantity: Math.max(0, Number(e.target.value) || 0) })
                      )
                    }
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2.5 text-sm font-bold text-white"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-zinc-400 block mb-1">Ölçü</label>
                  <select
                    value={activeEditor.unitName}
                    onChange={(e) => setActiveEditor(computeBasketItem({ ...activeEditor, unitName: e.target.value }))}
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2.5 text-sm font-bold text-white"
                  >
                    {activeEditor.units.map((u) => (
                      <option key={u.name} value={u.name}>
                        {u.name} ({u.gramsOrMl} {activeEditor.isLiquid ? 'ml' : 'g'})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {!activeEditor.isLiquid && (
                <div className="bg-zinc-950/80 border border-zinc-800 rounded-xl p-2.5 space-y-2 text-xs">
                  <div className="flex flex-wrap gap-4">
                    <label className="flex items-center gap-1.5 text-zinc-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(activeEditor.includeMilk)}
                        onChange={(e) =>
                          setActiveEditor(computeBasketItem({ ...activeEditor, includeMilk: e.target.checked }))
                        }
                        className="accent-emerald-400"
                      />
                      Süt eşliği
                    </label>
                    <label className="flex items-center gap-1.5 text-zinc-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(activeEditor.includeOil)}
                        onChange={(e) =>
                          setActiveEditor(computeBasketItem({ ...activeEditor, includeOil: e.target.checked }))
                        }
                        className="accent-emerald-400"
                      />
                      Yağ eşliği
                    </label>
                  </div>
                  {activeEditor.includeMilk && (
                    <div className="flex gap-2">
                      <select
                        value={activeEditor.milkType || 'lactose_free'}
                        onChange={(e) =>
                          setActiveEditor(computeBasketItem({ ...activeEditor, milkType: e.target.value }))
                        }
                        className="flex-1 bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1 text-white"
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
                            computeBasketItem({ ...activeEditor, milkVolumeMl: Number(e.target.value) || 0 })
                          )
                        }
                        className="w-20 bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1 text-white text-center"
                      />
                    </div>
                  )}
                  {activeEditor.includeOil && (
                    <div className="flex gap-2">
                      <select
                        value={activeEditor.oilType || 'olive_oil'}
                        onChange={(e) =>
                          setActiveEditor(computeBasketItem({ ...activeEditor, oilType: e.target.value as any }))
                        }
                        className="flex-1 bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1 text-white"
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
                            computeBasketItem({ ...activeEditor, oilGrams: Number(e.target.value) || 0 })
                          )
                        }
                        className="w-20 bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1 text-white text-center"
                      />
                    </div>
                  )}
                </div>
              )}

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
                  <Plus className="w-4 h-4" /> Öğüne ekle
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
                    placeholder="Besin ara (en az 2 harf)..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full bg-zinc-900 border border-zinc-800 rounded-2xl px-4 py-3.5 pr-11 text-sm text-white outline-none focus:border-emerald-400"
                  />
                  <button
                    type="button"
                    onClick={() => toggleSpeech('search')}
                    className={`absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-xl ${
                      recordingTarget === 'search' ? 'bg-rose-500 text-white' : 'text-emerald-400'
                    }`}
                  >
                    {recordingTarget === 'search' ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                  </button>
                </div>
                <button type="submit" className="px-4 bg-emerald-400 text-black font-bold rounded-2xl text-sm shrink-0">
                  Ara
                </button>
              </form>
              {searchResults.map((item) => (
                <div
                  key={item.id}
                  className="p-3 bg-zinc-900 border border-zinc-800 rounded-2xl flex justify-between items-center gap-2"
                >
                  <button type="button" onClick={() => setActiveEditor(buildBasketItemFromRaw(item))} className="flex-1 text-left min-w-0">
                    <div className="font-semibold text-sm text-white truncate">{cleanFoodName(item.name)}</div>
                    <div className="text-xs text-zinc-400 truncate">
                      {item.brand} • 100g: {item.per100g.kcal} kcal
                    </div>
                  </button>
                  {basketKeys.has(normalizeSearchText(item.name)) && (
                    <span className="text-[11px] font-bold text-emerald-400">✓ Eklendi</span>
                  )}
                </div>
              ))}
              {recentFoods.length > 0 && (
                <div className="space-y-2 pt-2">
                  <div className="text-xs font-bold text-zinc-400">Son ve Sık Yediklerim</div>
                  {recentFoods.slice(0, 6).map((rf) => (
                    <button
                      key={rf.id}
                      type="button"
                      onClick={() => setActiveEditor(buildBasketItemFromRaw(rf))}
                      className="w-full p-3 bg-zinc-900/70 border border-zinc-800 rounded-2xl flex justify-between items-center text-left text-xs"
                    >
                      <span className="text-white font-medium truncate">{rf.name}</span>
                      <span className="text-emerald-400 font-semibold shrink-0 ml-2">{rf.kcal} kcal</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {mode === 'drinks' && (
            <div className="space-y-3">
              <form onSubmit={(e) => void handleDrinkSearch(e)} className="flex gap-2">
                <input
                  type="text"
                  placeholder="En az 2 harf yaz (kola, ayran, süt...)"
                  value={drinkQuery}
                  onChange={(e) => {
                    const val = e.target.value;
                    setDrinkQuery(val);
                    setDrinkResults(val.trim().length >= 2 ? searchDrinkCatalogInstant(val) : []);
                  }}
                  className="flex-1 bg-zinc-900 border border-zinc-800 rounded-2xl px-4 py-3 text-sm text-white outline-none focus:border-emerald-400"
                />
                <button type="submit" className="px-4 bg-emerald-400 text-black font-bold rounded-2xl text-sm shrink-0">
                  Ara
                </button>
              </form>
              {drinkQuery.trim().length < 2 && (
                <div className="text-xs text-zinc-400 px-1">Tahmin listesini görmek için en az 2 harf gir.</div>
              )}
              {drinkResults.map((d: any) => {
                const units = resolveDrinkUnits(d);
                const defUnit = units.find((u: PortionUnit) => u.name === d.defaultUnitName) || units[3];
                const kcalPreview = d.per100ml
                  ? d.per100ml.kcal === null
                    ? 'değer yok'
                    : `${Math.round((d.per100ml.kcal * defUnit.gramsOrMl) / 100)} kcal`
                  : 'ölçü seç';
                return (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() =>
                      setActiveEditor(
                        buildBasketItemFromRaw({
                          ...d,
                          isLiquid: true,
                          units,
                          defaultUnitName: defUnit.name,
                          defaultVolumeMl: defUnit.gramsOrMl,
                          estimated: d.estimatedOnly
                        })
                      )
                    }
                    className="w-full p-3 bg-zinc-900 border border-zinc-800 rounded-2xl flex justify-between items-center text-left gap-2"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-sm text-white truncate">
                        {d.name} {d.estimatedOnly ? '[tahmini]' : ''}
                      </div>
                      <div className="text-xs text-zinc-400 truncate">
                        {defUnit.name} ({defUnit.gramsOrMl} ml) • {d.brand || 'Katalog'}
                      </div>
                    </div>
                    <span className="text-xs font-bold text-emerald-400 shrink-0">{kcalPreview}</span>
                  </button>
                );
              })}
            </div>
          )}

          {mode === 'ai_search' && (
            <div className="space-y-3">
              <div className="relative">
                <textarea
                  rows={3}
                  placeholder="Örn: az yağlı omlet, 1 kase çilek..."
                  value={aiText}
                  onChange={(e) => setAiText(e.target.value)}
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-2xl p-3.5 pr-12 text-sm text-white outline-none focus:border-emerald-400"
                />
                <button
                  type="button"
                  onClick={() => toggleSpeech('ai_search')}
                  className={`absolute right-2.5 top-2.5 p-2 rounded-xl border ${
                    recordingTarget === 'ai_search'
                      ? 'bg-rose-500 text-white border-rose-400'
                      : 'bg-zinc-950 text-emerald-400 border-zinc-800'
                  }`}
                >
                  {recordingTarget === 'ai_search' ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                </button>
              </div>
              <button
                type="button"
                disabled={loading || !aiText.trim()}
                onClick={() => void runAiFoodAnalysis(null)}
                className="w-full py-3.5 bg-emerald-400 disabled:opacity-50 text-black font-bold rounded-2xl flex items-center justify-center gap-2"
              >
                <Sparkles className="w-5 h-5" /> AI ile Hesapla
              </button>
              {aiResults.map((it) => (
                <div
                  key={it.id}
                  className="p-3 bg-zinc-900 border border-zinc-800 rounded-2xl flex justify-between items-center gap-2"
                >
                  <button type="button" onClick={() => setActiveEditor(it)} className="flex-1 text-left min-w-0">
                    <div className="font-semibold text-sm text-white truncate">{it.name}</div>
                    <div className="text-xs text-zinc-400">
                      {formatPortion(it.quantity, it.unitName, it.grams, it.isLiquid)} • {it.kcal} kcal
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
              <label className="block border-2 border-dashed border-zinc-800 rounded-2xl p-6 bg-zinc-900 text-center cursor-pointer hover:border-emerald-400">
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
              {photoResults.map((it) => (
                <div
                  key={it.id}
                  className="p-3 bg-zinc-900 border border-zinc-800 rounded-2xl flex justify-between items-center gap-2"
                >
                  <button type="button" onClick={() => setActiveEditor(it)} className="flex-1 text-left min-w-0">
                    <div className="font-semibold text-sm text-white truncate">{it.name}</div>
                    <div className="text-xs text-zinc-400">
                      {formatPortion(it.quantity, it.unitName, it.grams, it.isLiquid)} • {it.kcal} kcal
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => addToBasketWithCheck(it)}
                    className="px-3 py-1.5 bg-emerald-400 text-black font-bold rounded-xl text-xs"
                  >
                    Ekle
                  </button>
                </div>
              ))}
            </div>
          )}

          {mode === 'label' && (
            <div className="space-y-3">
              {!pendingLabel ? (
                <label className="block border-2 border-dashed border-zinc-800 rounded-2xl p-8 bg-zinc-900 text-center cursor-pointer hover:border-emerald-400">
                  <Tag className="w-10 h-10 text-emerald-400 mx-auto mb-2" />
                  <span className="font-semibold text-sm text-white block">Etiketten ekle (Fotoğraf Seç)</span>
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
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-sm text-white"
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
                        const item = buildBasketItemFromRaw(pendingLabel);
                        void saveToCustom(item);
                        addToBasketWithCheck(item);
                        setPendingLabel(null);
                      }}
                      className="flex-[2] py-3 bg-emerald-400 text-black font-bold rounded-2xl text-sm"
                    >
                      Kalıcı Kaydet ve Öğüne ekle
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
                        Bütün Ekle
                      </button>
                    </div>
                    {open && (
                      <div className="divide-y divide-zinc-800/70 border-t border-zinc-800 bg-zinc-950/50">
                        {items.map((it, idx) => (
                          <div key={it.id} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                            <span className="text-zinc-200 truncate flex-1">{it.name}</span>
                            <input
                              type="number"
                              value={it.grams}
                              onChange={(e) => {
                                const nextGrams = Math.max(1, Number(e.target.value) || 1);
                                setTemplateDrafts((p) => ({
                                  ...p,
                                  [sm.id]: p[sm.id].map((row, i) =>
                                    i === idx ? computeBasketItem({ ...row, unitName: 'gram', quantity: nextGrams }) : row
                                  )
                                }));
                              }}
                              className="w-20 bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1 text-white text-right"
                            />
                            <span className="text-zinc-400">g</span>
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
              <div className="text-xs font-bold text-zinc-300">Öğünde Zaten Olan Ürünler ({existingMealLogs.length})</div>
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
              <Check className="w-4 h-4" /> Öğünü Kaydet
            </button>
          </div>
        </div>

        {duplicateWarning && (
          <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
            <div className="bg-zinc-900 border border-zinc-700 rounded-2xl p-4 max-w-sm w-full space-y-3 text-xs">
              <div className="flex items-center gap-2 font-bold text-emerald-300">
                <AlertTriangle className="w-4 h-4" /> Aynı ürün eklenecek
              </div>
              <p className="text-zinc-300">
                &quot;{duplicateWarning.item.name}&quot; zaten eklendi. Yine de eklemek istiyor musun?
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
              <p className="text-zinc-400">Ekranı kapatırsan eklenmemiş ürünler silinir.</p>
              <div className="flex gap-2">
                <button type="button" onClick={() => setConfirmClose(false)} className="flex-1 py-2.5 bg-zinc-800 rounded-xl text-zinc-200">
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