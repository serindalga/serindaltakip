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
  isReadyDrink?: boolean;
  volumeMl?: number;
  basePer100g: { kcal: number | null; protein: number | null; carbs: number | null; fat: number | null };
  isProteinPowderFlow?: boolean;
  scoopGrams?: number;
  scoopGramsEstimated?: boolean;
  liquidChoiceMade?: boolean;
  liquidKind?: 'water' | 'milk';
  milkVariant?: string;
  liquidUnit?: 'su bardağı' | 'çay bardağı' | 'ml';
  liquidAmount?: number;
  liquidKcal?: number;
  liquidProtein?: number;
  liquidCarbs?: number;
  liquidFat?: number;
  includeOil?: boolean;
  oilKind?: 'liquid' | 'solid';
  oilVariant?: string;
  oilUnit?: string;
  oilAmount?: number;
  oilKcal?: number;
}

interface Props {
  date: string;
  mealId: string;
  initialMeal: string;
  initialMode?: 'search' | 'drinks' | 'quick';
  isSnackFlow?: boolean;
  existingMealLogs?: FoodLogEntry[];
  onClose: () => void;
  onSaved: () => void;
  onCommitEntry: (item: BasketItem, targetDate: string, targetMeal: string) => Promise<{ kind: 'food' | 'liquid'; id: string }>;
  onEditExistingLog?: (entry: FoodLogEntry) => void;
  onDeleteExistingLog?: (id: string) => Promise<void>;
}

interface DrinkVariantOption {
  id: string;
  label: string;
  per100ml: { kcal: number; protein: number; carbs: number; fat: number };
}

interface DrinkCatalogItem {
  id: string;
  name: string;
  icon: string;
  aliases: string[];
  defaultUnitName: string;
  defaultMl: number;
  kind: 'water' | 'tea' | 'coffee' | 'can' | 'bottle' | 'glass' | 'powder';
  per100mlFallback: { kcal: number; protein: number; carbs: number; fat: number };
  variants?: DrinkVariantOption[];
}

interface AiIngredient {
  name: string;
  grams: number;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
}

export function isDrinkEntryItem(item: Pick<BasketItem, 'name' | 'isLiquid' | 'isProteinPowderFlow'>): boolean {
  if (item.isProteinPowderFlow) return false;
  const n = normalizeSearchText(item.name || '');
  if (
    n.includes('protein tozu') ||
    n.includes('whey') ||
    n.includes('high pro') ||
    n.includes('shake') ||
    n.includes('toz icecek') ||
    n.includes('cream of rice') ||
    n.includes('rice of cream')
  ) {
    return false;
  }
  if (item.isLiquid) return true;
  return (
    n === 'su' ||
    n.startsWith('su ') ||
    n.includes('kahve') ||
    n.includes('coffee') ||
    n.includes('cay') ||
    n.includes('tea') ||
    n.includes('kola') ||
    n.includes('cola') ||
    n.includes('ayran') ||
    n.includes('kefir') ||
    n.includes('limonata') ||
    n.includes('maden suyu') ||
    n.includes('soda') ||
    n.includes('salgam') ||
    n.includes('meyve suyu')
  );
}

const SCOOP_CACHE_KEY = 'makrotakip_scoop_grams_v1';

function readCachedScoopGrams(name: string): number | null {
  try {
    const map = JSON.parse(localStorage.getItem(SCOOP_CACHE_KEY) || '{}');
    const v = Number(map[normalizeSearchText(name)]);
    return v > 0 ? v : null;
  } catch {
    return null;
  }
}

function writeCachedScoopGrams(name: string, grams: number) {
  try {
    const map = JSON.parse(localStorage.getItem(SCOOP_CACHE_KEY) || '{}');
    map[normalizeSearchText(name)] = grams;
    localStorage.setItem(SCOOP_CACHE_KEY, JSON.stringify(map));
  } catch {}
}

function isCreamOfRiceProduct(name: string): boolean {
  const n = normalizeSearchText(name || '');
  return n.includes('cream of rice') || n.includes('rice of cream') || n.includes('pirinc kremasi');
}

function isProteinPowderProduct(name: string, isLiquid?: boolean): boolean {
  if (isLiquid) return false;
  const n = normalizeSearchText(name || '');
  return (
    n.includes('protein tozu') ||
    n.includes('whey') ||
    n.includes('high pro') ||
    n.includes('iso pro') ||
    n.includes('casein') ||
    n.includes('kazein') ||
    n.includes('gainer') ||
    n.includes('protein shake')
  );
}

function resolveScoopGrams(name: string, explicitScoop?: number): { grams: number; estimated: boolean } {
  if (explicitScoop && explicitScoop > 0) {
    writeCachedScoopGrams(name, explicitScoop);
    return { grams: explicitScoop, estimated: false };
  }
  const cached = readCachedScoopGrams(name);
  if (cached) return { grams: cached, estimated: false };
  if (isCreamOfRiceProduct(name)) return { grams: 50, estimated: true };
  return { grams: 30, estimated: true };
}

function isAllowedDrinkResult(name: string, categoriesText = ''): boolean {
  const n = normalizeSearchText(`${name} ${categoriesText}`);
  const forbidden = ['sutlac', 'pudding', 'cake', 'pasta', 'cookie', 'biscuit', 'chocolate', 'bread', 'cheese', 'meat', 'chicken', 'sauce'];
  if (forbidden.some((f) => n.includes(f))) return false;
  if (n.includes('protein tozu') || n.includes('whey') || n.includes('high pro') || n.includes('shake') || n.includes('toz icecek')) {
    return true;
  }
  const drinkTokens = ['su', 'water', 'kola', 'cola', 'soda', 'maden suyu', 'ayran', 'kefir', 'sut', 'milk', 'cay', 'tea', 'kahve', 'coffee', 'meyve suyu', 'juice', 'limonata', 'salgam', 'drink'];
  return drinkTokens.some((t) => n.includes(t));
}

const MILK_OPTIONS: Record<string, { label: string; presetKey: any; per100ml: { kcal: number; protein: number; carbs: number; fat: number } }> = {
  whole: { label: 'Tam yağlı', presetKey: 'whole', per100ml: { kcal: 61, protein: 3.2, carbs: 4.8, fat: 3.3 } },
  semi: { label: 'Yarım yağlı', presetKey: 'semi_skimmed', per100ml: { kcal: 47, protein: 3.3, carbs: 4.8, fat: 1.5 } },
  skim: { label: 'Yağsız', presetKey: 'skim', per100ml: { kcal: 34, protein: 3.4, carbs: 5.0, fat: 0.1 } },
  lactose_free: { label: 'Laktozsuz', presetKey: 'lactose_free', per100ml: { kcal: 47, protein: 3.3, carbs: 4.8, fat: 1.5 } },
  almond: { label: 'Badem', presetKey: 'almond', per100ml: { kcal: 15, protein: 0.5, carbs: 0.3, fat: 1.2 } },
  oat: { label: 'Yulaf', presetKey: 'oat', per100ml: { kcal: 45, protein: 1.0, carbs: 6.7, fat: 1.5 } },
  soy: { label: 'Soya', presetKey: 'soy', per100ml: { kcal: 33, protein: 3.3, carbs: 0.5, fat: 1.8 } }
};

function computeLiquidAdd(item: BasketItem): { ml: number; kcal: number; protein: number; carbs: number; fat: number } {
  if (!item.isProteinPowderFlow || !item.liquidChoiceMade) return { ml: 0, kcal: 0, protein: 0, carbs: 0, fat: 0 };
  const unit = item.liquidUnit || 'su bardağı';
  const amt = Math.max(0, item.liquidAmount || 0);
  let ml = amt;
  if (unit === 'su bardağı') ml = amt * 200;
  else if (unit === 'çay bardağı') ml = amt * 100;
  if (item.liquidKind === 'water' || ml <= 0) return { ml, kcal: 0, protein: 0, carbs: 0, fat: 0 };
  const opt = MILK_OPTIONS[item.milkVariant || 'lactose_free'] || MILK_OPTIONS.lactose_free;
  const m = computeMilkMacros(opt.presetKey, ml);
  return { ml, kcal: m.kcal, protein: m.protein, carbs: m.carbs, fat: m.fat };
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
  { id: 'd_su', name: 'Su', icon: '💧', aliases: ['icme suyu'], defaultUnitName: 'su bardağı', defaultMl: 200, kind: 'water', per100mlFallback: { kcal: 0, protein: 0, carbs: 0, fat: 0 } },
  {
    id: 'd_maden',
    name: 'Maden Suyu',
    icon: '🫧',
    aliases: ['soda'],
    defaultUnitName: 'küçük şişe',
    defaultMl: 200,
    kind: 'bottle',
    per100mlFallback: { kcal: 0, protein: 0, carbs: 0, fat: 0 },
    variants: [
      { id: 'plain', label: 'Sade', per100ml: { kcal: 0, protein: 0, carbs: 0, fat: 0 } },
      { id: 'fruity', label: 'Meyveli', per100ml: { kcal: 36, protein: 0, carbs: 9.0, fat: 0 } }
    ]
  },
  {
    id: 'd_kola',
    name: 'Kola',
    icon: '🥤',
    aliases: ['cola', 'zero'],
    defaultUnitName: 'kutu',
    defaultMl: 330,
    kind: 'can',
    per100mlFallback: { kcal: 42, protein: 0, carbs: 10.6, fat: 0 },
    variants: [
      { id: 'regular', label: 'Normal', per100ml: { kcal: 42, protein: 0, carbs: 10.6, fat: 0 } },
      { id: 'zero', label: 'Zero', per100ml: { kcal: 0, protein: 0, carbs: 0, fat: 0 } }
    ]
  },
  {
    id: 'd_sut',
    name: 'Süt',
    icon: '🥛',
    aliases: ['sut'],
    defaultUnitName: 'su bardağı',
    defaultMl: 200,
    kind: 'glass',
    per100mlFallback: { kcal: 61, protein: 3.2, carbs: 4.8, fat: 3.3 },
    variants: Object.entries(MILK_OPTIONS).map(([k, v]) => ({ id: k, label: v.label, per100ml: v.per100ml }))
  },
  { id: 'd_meyve_suyu', name: 'Meyve Suyu', icon: '🍊', aliases: ['portakal', 'elma'], defaultUnitName: 'su bardağı', defaultMl: 200, kind: 'glass', per100mlFallback: { kcal: 45, protein: 0.5, carbs: 10.4, fat: 0.1 } },
  { id: 'd_cay', name: 'Çay', icon: '🫖', aliases: ['cay'], defaultUnitName: 'çay bardağı', defaultMl: 100, kind: 'tea', per100mlFallback: { kcal: 1, protein: 0, carbs: 0.2, fat: 0 } },
  { id: 'd_turk_kahvesi', name: 'Türk Kahvesi', icon: '☕', aliases: ['turk kahvesi'], defaultUnitName: 'fincan', defaultMl: 70, kind: 'coffee', per100mlFallback: { kcal: 3, protein: 0.2, carbs: 0.4, fat: 0.1 } },
  { id: 'd_filtre', name: 'Filtre Kahve', icon: '☕', aliases: ['americano', 'kahve'], defaultUnitName: 'su bardağı', defaultMl: 250, kind: 'coffee', per100mlFallback: { kcal: 2, protein: 0.1, carbs: 0, fat: 0 } },
  { id: 'd_ayran', name: 'Ayran', icon: '🥛', aliases: ['ayran'], defaultUnitName: 'su bardağı', defaultMl: 200, kind: 'glass', per100mlFallback: { kcal: 37, protein: 2.0, carbs: 2.8, fat: 1.9 } },
  { id: 'd_kefir', name: 'Kefir', icon: '🥛', aliases: ['kefir'], defaultUnitName: 'su bardağı', defaultMl: 200, kind: 'glass', per100mlFallback: { kcal: 52, protein: 3.2, carbs: 4.5, fat: 2.5 } },
  { id: 'd_whey_toz', name: 'Protein Tozu (Whey)', icon: '🏋️', aliases: ['whey', 'shake'], defaultUnitName: '1 ölçek', defaultMl: 30, kind: 'powder', per100mlFallback: { kcal: 390, protein: 78, carbs: 7, fat: 6 } }
];

export function lookupDrinkPer100Ml(name: string): { kcal: number; protein: number; carbs: number; fat: number } | null {
  const n = normalizeSearchText(name || '');
  const hit = DRINK_CATALOG.find((d) => normalizeSearchText(d.name) === n || d.aliases.some((a) => n.includes(normalizeSearchText(a))));
  return hit ? hit.per100mlFallback : null;
}

function searchDrinkCatalogInstant(query: string): DrinkCatalogItem[] {
  const n = normalizeSearchText(query.trim());
  if (!n) return DRINK_CATALOG;
  return DRINK_CATALOG.filter((d) => {
    const hay = [d.name, ...d.aliases].map(normalizeSearchText).join(' ');
    return (hay.includes(n) || n.split(/\s+/).every((tok) => hay.includes(tok))) && isAllowedDrinkResult(d.name, d.kind);
  });
}

async function searchDrinkDatabases(query: string): Promise<any[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const results: any[] = [];
  try {
    const res = await fetch(`https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(q)}&search_simple=1&action=process&json=1&page_size=6`);
    if (res.ok) {
      const data = await res.json();
      for (const p of data.products || []) {
        const name = String(p.product_name_tr || p.product_name || '').trim();
        const cats = String(p.categories || '');
        if (!name || !isAllowedDrinkResult(name, cats)) continue;
        const n = p.nutriments || {};
        const isPowder = isProteinPowderProduct(name, false);
        results.push({
          id: `off_d_${p.code || name}`,
          name,
          brand: p.brands || 'Open Food Facts',
          isLiquid: !isPowder,
          source: 'Veritabanı',
          per100g: {
            kcal: typeof n['energy-kcal_100g'] === 'number' ? Math.round(n['energy-kcal_100g']) : 0,
            protein: typeof n.proteins_100g === 'number' ? Number(n.proteins_100g.toFixed(1)) : 0,
            carbs: typeof n.carbohydrates_100g === 'number' ? Number(n.carbohydrates_100g.toFixed(1)) : 0,
            fat: typeof n.fat_100g === 'number' ? Number(n.fat_100g.toFixed(1)) : 0
          }
        });
      }
    }
  } catch {}
  return results;
}

const DEFAULT_MEALS = ['Kahvaltı', 'Öğle', 'Akşam', 'Öğün 1', 'Öğün 2', 'Öğün 3', 'Öğün 4', 'Öğün 5'];
const AUTO_SAVED_KEY = 'makrotakip_auto_saved_ids_v1';
const MEAL_ADD_COUNT_KEY = 'makrotakip_meal_add_counts_v1';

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
  const unitObj = item.units.find((u) => u.name === item.unitName) || item.units[0];
  let total = Math.round(Math.max(0, item.quantity) * Math.max(0, unitObj.gramsOrMl) * 10) / 10;

  if (item.isProteinPowderFlow) {
    const scoopG = Math.max(1, item.scoopGrams || 30);
    if (item.unitName === '1 ölçek') total = scoopG;
    else if (item.unitName === '2 ölçek') total = scoopG * 2;
    else if (item.unitName === 'gram') total = Math.max(1, item.quantity);
  }

  const ratio = total / 100;
  const baseKcal = item.basePer100g.kcal === null ? 0 : item.basePer100g.kcal * ratio;
  const basePro = item.basePer100g.protein === null ? 0 : item.basePer100g.protein * ratio;
  const baseCarb = item.basePer100g.carbs === null ? 0 : item.basePer100g.carbs * ratio;
  const baseFat = item.basePer100g.fat === null ? 0 : item.basePer100g.fat * ratio;
  const liq = item.isProteinPowderFlow ? computeLiquidAdd(item) : { ml: 0, kcal: 0, protein: 0, carbs: 0, fat: 0 };

  return {
    ...item,
    unitName: unitObj.name,
    grams: total,
    volumeMl: item.isLiquid ? total : item.volumeMl,
    liquidKcal: Math.round(liq.kcal),
    liquidProtein: Number(liq.protein.toFixed(1)),
    liquidCarbs: Number(liq.carbs.toFixed(1)),
    liquidFat: Number(liq.fat.toFixed(1)),
    kcal: Math.round(baseKcal + liq.kcal),
    protein: Number((basePro + liq.protein).toFixed(1)),
    carbs: Number((baseCarb + liq.carbs).toFixed(1)),
    fat: Number((baseFat + liq.fat).toFixed(1))
  };
}

export function buildBasketItemFromRaw(raw: any): BasketItem {
  const cName = cleanFoodName(raw.name);
  const isLiquid = Boolean(raw.isLiquid) || isDrinkEntryItem({ name: cName, isLiquid: false, isProteinPowderFlow: false });
  const isPowder = isProteinPowderProduct(cName, false);
  const isCor = isCreamOfRiceProduct(cName);
  const isScalable = isPowder || isCor;
  const scoopInfo = resolveScoopGrams(cName, Number(raw.scoopGrams || raw.servingSizeGrams) || undefined);
  const g = Math.max(1, Number(raw.defaultVolumeMl || raw.grams || scoopInfo.grams) || 100);

  let units: PortionUnit[];
  if (isLiquid && !isPowder) {
    units = Array.isArray(raw.units) && raw.units.length > 0 ? raw.units : DRINK_UNITS;
  } else if (isScalable) {
    units = [
      { name: '1 ölçek', gramsOrMl: scoopInfo.grams },
      { name: '2 ölçek', gramsOrMl: scoopInfo.grams * 2 },
      { name: 'gram', gramsOrMl: 1 }
    ];
  } else {
    units =
      Array.isArray(raw.units) && raw.units.length > 0
        ? raw.units
        : resolveFoodPortions({ name: cName, servingGrams: g, isLiquid: false }).units;
  }

  const per100g = raw.per100ml || raw.per100g || {
    kcal: raw.kcal === null ? null : Math.round(((Number(raw.kcal) || 0) / g) * 100),
    protein: raw.protein === null ? null : Number((((Number(raw.protein) || 0) / g) * 100).toFixed(1)),
    carbs: raw.carbs === null ? null : Number((((Number(raw.carbs) || 0) / g) * 100).toFixed(1)),
    fat: raw.fat === null ? null : Number((((Number(raw.fat) || 0) / g) * 100).toFixed(1))
  };

  const defaultUnit = raw.defaultUnitName ? units.find((u) => u.name === raw.defaultUnitName) || units[0] : units[0];

  return computeBasketItem({
    id: crypto.randomUUID(),
    name: cName,
    brand: raw.brand || '',
    estimated: Boolean(raw.estimated) || (isScalable && scoopInfo.estimated),
    units,
    unitName: defaultUnit.name,
    quantity: 1,
    grams: defaultUnit.gramsOrMl,
    kcal: Math.round(Number(raw.kcal) || 0),
    protein: Number(raw.protein) || 0,
    carbs: Number(raw.carbs) || 0,
    fat: Number(raw.fat) || 0,
    source: normalizeSource(raw.source),
    isLiquid: isLiquid && !isPowder,
    isReadyDrink: isLiquid && !isPowder,
    basePer100g: per100g,
    isProteinPowderFlow: isPowder,
    scoopGrams: scoopInfo.grams,
    scoopGramsEstimated: scoopInfo.estimated,
    liquidChoiceMade: false,
    liquidKind: 'water',
    milkVariant: 'lactose_free',
    liquidUnit: 'su bardağı',
    liquidAmount: 1
  });
}

export const FoodLogger: React.FC<Props> = ({
  date,
  initialMeal,
  initialMode = 'search',
  isSnackFlow = false,
  existingMealLogs = [],
  onClose,
  onSaved,
  onCommitEntry,
  onEditExistingLog,
  onDeleteExistingLog
}) => {
  const [mealName, setMealName] = useState(isSnackFlow ? 'Ara Öğün / Atıştırmalık' : initialMeal);
  const [mode, setMode] = useState<'search' | 'drinks' | 'quick'>(initialMode);
  const [sheetFull, setSheetFull] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [aiCards, setAiCards] = useState<BasketItem[]>([]);

  const [drinkQuery, setDrinkQuery] = useState('');
  const [drinkCatalogMatches, setDrinkCatalogMatches] = useState<DrinkCatalogItem[]>(DRINK_CATALOG);
  const [drinkDbResults, setDrinkDbResults] = useState<any[]>([]);
  const [drinkAiResults, setDrinkAiResults] = useState<any[]>([]);
  const [selectedDrinkToConfigure, setSelectedDrinkToConfigure] = useState<{
    item: DrinkCatalogItem;
    variantId: string;
    unitName: string;
    count: number;
    customMl: string;
  } | null>(null);

  const [customProducts, setCustomProducts] = useState<any[]>([]);
  const [savedMeals, setSavedMeals] = useState<any[]>([]);
  const [expandedMealId, setExpandedMealId] = useState<string | null>(null);
  const [templateDrafts, setTemplateDrafts] = useState<Record<string, BasketItem[]>>({});
  const [confirmDeleteTemplateId, setConfirmDeleteTemplateId] = useState<string | null>(null);

  const [activeEditor, setActiveEditor] = useState<BasketItem | null>(null);
  const [basket, setBasket] = useState<BasketItem[]>([]);
  const [basketOpen, setBasketOpen] = useState(false);
  const [duplicateWarning, setDuplicateWarning] = useState<{ item: BasketItem; onConfirm: () => void } | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [recording, setRecording] = useState(false);

  const seqRef = useRef(0);
  const speechRef = useRef<any>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    void loadLocalLists();
    return () => {
      cancelActiveAiRequest();
      speechRef.current?.stop?.();
    };
  }, []);

  function showToast(msg: string) {
    setToast(msg);
    window.setTimeout(() => setToast(''), 1600);
  }

  async function loadLocalLists() {
    const [prods, meals] = await Promise.all([dbService.getCustomProducts(), dbService.getSavedMeals()]);
    setCustomProducts(prods || []);
    const allMeals = meals || [];
    setSavedMeals(allMeals);
    const drafts: Record<string, BasketItem[]> = {};
    for (const sm of allMeals) drafts[sm.id] = (sm.items || []).map((it: any) => buildBasketItemFromRaw(it));
    setTemplateDrafts(drafts);
  }

  function addToBasket(item: BasketItem) {
    const computed = computeBasketItem(item);
    if (computed.isProteinPowderFlow && !computed.liquidChoiceMade) {
      setActiveEditor(computed);
      return;
    }
    const key = normalizeSearchText(computed.name);
    const commit = () => {
      setBasket((prev) => [...prev, { ...computed, id: crypto.randomUUID() }]);
      setActiveEditor(null);
      setDuplicateWarning(null);
      setBasketOpen(true);
      showToast(`✓ "${computed.name}" ekleneceklerde.`);
    };
    if (basket.some((b) => normalizeSearchText(b.name) === key)) {
      setDuplicateWarning({ item: computed, onConfirm: commit });
      return;
    }
    commit();
  }

  function queueDrinkToBasket(d: DrinkCatalogItem, variantId: string, volumeMl: number) {
    const variant = d.variants?.find((v) => v.id === variantId);
    const per100 = variant ? variant.per100ml : d.per100mlFallback;
    const ratio = volumeMl / 100;
    const finalName = variant ? `${d.name} (${variant.label})` : d.name;
    const item = computeBasketItem({
      id: crypto.randomUUID(),
      name: finalName,
      source: 'Veritabanı',
      isLiquid: true,
      isReadyDrink: true,
      volumeMl,
      grams: volumeMl,
      quantity: volumeMl,
      unitName: 'ml',
      units: DRINK_UNITS,
      basePer100g: per100,
      kcal: Math.round((per100.kcal || 0) * ratio),
      protein: Number(((per100.protein || 0) * ratio).toFixed(1)),
      carbs: Number(((per100.carbs || 0) * ratio).toFixed(1)),
      fat: Number(((per100.fat || 0) * ratio).toFixed(1))
    });
    setSelectedDrinkToConfigure(null);
    addToBasket(item);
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
        buildBasketItemFromRaw({
          name: it.name || q || 'Ürün',
          grams: Number(it.grams) || 100,
          kcal: Number(it.kcal) || 0,
          protein: Number(it.protein) || 0,
          carbs: Number(it.carbs) || 0,
          fat: Number(it.fat) || 0,
          source: 'AI Tahmini',
          estimated: true,
          scoopGrams: Number(it.scoopGrams) || undefined
        })
      );
      setAiCards(cards);
    } catch (err: any) {
      if (seq === seqRef.current) setError(err.message || 'AI araması başarısız.');
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }

  async function handleDrinkSearch() {
    const q = drinkQuery.trim();
    if (q.length < 2) {
      setError('En az 2 harf yaz.');
      return;
    }
    setLoading(true);
    setError('');
    setDrinkDbResults([]);
    setDrinkAiResults([]);
    try {
      const dbHits = await searchDrinkDatabases(q);
      setDrinkDbResults(dbHits);
      if (dbHits.length === 0) {
        const res = await callAiApi(
          { action: 'analyze_food', text: `YALNIZCA içecek veya protein tozu döndür: ${q}`, useGoogleSearch: true } as any,
          { timeoutMs: 20000, maxRetries: 0 }
        );
        setDrinkAiResults(
          (Array.isArray(res.items) ? res.items : [])
            .filter((it: any) => isAllowedDrinkResult(it.name || q, 'drink'))
            .map((it: any, idx: number) => ({
              id: `ai_d_${idx}`,
              name: cleanFoodName(it.name || q),
              brand: 'AI',
              isLiquid: !isProteinPowderProduct(it.name || q, false),
              estimated: true,
              source: 'AI Tahmini',
              per100g: {
                kcal: Math.round(((Number(it.kcal) || 0) / Math.max(1, Number(it.grams) || 100)) * 100),
                protein: Number((((Number(it.protein) || 0) / Math.max(1, Number(it.grams) || 100)) * 100).toFixed(1)),
                carbs: Number((((Number(it.carbs) || 0) / Math.max(1, Number(it.grams) || 100)) * 100).toFixed(1)),
                fat: Number((((Number(it.fat) || 0) / Math.max(1, Number(it.grams) || 100)) * 100).toFixed(1))
              }
            }))
        );
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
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
    const activeMeal = isSnackFlow ? 'Ara Öğün / Atıştırmalık' : mealName.trim() || initialMeal;
    let addCounts: Record<string, string[]> = {};
    try {
      addCounts = JSON.parse(localStorage.getItem(MEAL_ADD_COUNT_KEY) || '{}');
    } catch {}

    for (const item of basket) {
      await onCommitEntry(item, date, activeMeal);
      const key = normalizeSearchText(item.name);
      const setForKey = new Set(addCounts[key] || []);
      setForKey.add(activeMeal);
      addCounts[key] = Array.from(setForKey);
      if (setForKey.size >= 3) {
        await dbService.saveCustomProduct({
          id: crypto.randomUUID(),
          name: cleanFoodName(item.name),
          brand: item.brand || '',
          source: normalizeSource(item.source),
          servingSizeGrams: item.scoopGrams || Math.max(1, item.grams || 100),
          per100g: {
            kcal: item.basePer100g.kcal ?? 0,
            protein: item.basePer100g.protein ?? 0,
            carbs: item.basePer100g.carbs ?? 0,
            fat: item.basePer100g.fat ?? 0
          },
          createdAt: Date.now()
        });
        const ids: string[] = JSON.parse(localStorage.getItem(AUTO_SAVED_KEY) || '[]');
        localStorage.setItem(AUTO_SAVED_KEY, JSON.stringify(Array.from(new Set([...ids, key]))));
      }
    }
    localStorage.setItem(MEAL_ADD_COUNT_KEY, JSON.stringify(addCounts));
    setBasket([]);
    onSaved();
    onClose();
  }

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
              <select value={mealName} onChange={(e) => setMealName(e.target.value)} className="bg-zinc-950 border border-zinc-700 text-emerald-400 text-xs font-semibold px-2.5 py-1.5 rounded-xl">
                {DEFAULT_MEALS.map((m) => <option key={m} value={m}>{m}</option>)}
                <option value="Ara Öğün / Atıştırmalık">Atıştırmalık</option>
              </select>
            </div>
            <button type="button" onClick={() => (basket.length > 0 ? setConfirmClose(true) : onClose())} className="p-1.5 bg-zinc-800 rounded-full text-zinc-200">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-3 gap-1.5 px-3 pb-2.5">
            {([['search', 'Yemek', Search], ['drinks', 'İçecek', Sparkles], ['quick', 'Kayıtlı', Bookmark]] as const).map(([key, label, Icon]) => (
              <button key={key} type="button" onClick={() => { setMode(key); setError(''); setActiveEditor(null); }} className={`flex items-center justify-center gap-1.5 py-2 rounded-full text-xs ${mode === key ? 'bg-emerald-400 text-black font-bold' : 'bg-zinc-800 text-zinc-300'}`}>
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
              {activeEditor.isProteinPowderFlow && (
                <div className="grid grid-cols-2 gap-1.5">
                  <button type="button" onClick={() => setActiveEditor(computeBasketItem({ ...activeEditor, liquidChoiceMade: true, liquidKind: 'water' }))} className={`py-2 rounded-xl font-bold ${activeEditor.liquidChoiceMade && activeEditor.liquidKind === 'water' ? 'bg-sky-400 text-slate-950' : 'bg-zinc-950 text-zinc-300'}`}>
                    Su (0 kcal)
                  </button>
                  <button type="button" onClick={() => setActiveEditor(computeBasketItem({ ...activeEditor, liquidChoiceMade: true, liquidKind: 'milk' }))} className={`py-2 rounded-xl font-bold ${activeEditor.liquidChoiceMade && activeEditor.liquidKind === 'milk' ? 'bg-sky-400 text-slate-950' : 'bg-zinc-950 text-zinc-300'}`}>
                    Süt
                  </button>
                </div>
              )}
              <div className="flex flex-wrap gap-1.5">
                {activeEditor.units.map((u) => (
                  <button key={u.name} type="button" onClick={() => setActiveEditor(computeBasketItem({ ...activeEditor, unitName: u.name }))} className={`px-2.5 py-1 rounded-full font-semibold ${activeEditor.unitName === u.name ? 'bg-emerald-400 text-black font-bold' : 'bg-zinc-950 text-zinc-300'}`}>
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
                <input ref={photoInputRef} type="file" accept="image/*" capture="environment" onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  const c = await compressImageToBase64(f, 768);
                  await runAiSearch(c);
                }} className="hidden" />
              </form>
              {[...aiCards, ...searchResults.map((r) => buildBasketItemFromRaw(r))].map((item) => (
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
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="İçecek ara..."
                  value={drinkQuery}
                  onChange={(e) => {
                    const v = e.target.value;
                    setDrinkQuery(v);
                    setDrinkCatalogMatches(v.trim().length >= 2 ? searchDrinkCatalogInstant(v) : DRINK_CATALOG);
                  }}
                  className="flex-1 bg-zinc-900 border border-zinc-800 rounded-2xl px-3.5 py-2.5 text-sm text-white"
                />
                <button type="button" onClick={() => void handleDrinkSearch()} className="px-4 py-2.5 bg-sky-400 text-slate-950 font-bold rounded-2xl text-xs">
                  Ara
                </button>
              </div>

              {selectedDrinkToConfigure && (() => {
                const { item, variantId, unitName, count, customMl } = selectedDrinkToConfigure;
                const uObj = DRINK_UNITS.find((u) => u.name === unitName) || DRINK_UNITS[3];
                const finalMl = unitName === 'ml' ? Math.max(1, Number(customMl) || 1) : Math.round(count * uObj.gramsOrMl);
                const variant = item.variants?.find((v) => v.id === variantId);
                const p100 = variant ? variant.per100ml : item.per100mlFallback;
                const estKcal = Math.round((p100.kcal * finalMl) / 100);
                return (
                  <div className="bg-zinc-900 border-2 border-sky-400 rounded-2xl p-3 space-y-2 text-xs">
                    <div className="flex justify-between font-bold text-white">
                      <span>{item.icon} {item.name}</span>
                      <button type="button" onClick={() => setSelectedDrinkToConfigure(null)}><X className="w-4 h-4" /></button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {DRINK_UNITS.map((u) => (
                        <button key={u.name} type="button" onClick={() => setSelectedDrinkToConfigure({ ...selectedDrinkToConfigure, unitName: u.name, customMl: String(finalMl) })} className={`px-2.5 py-1 rounded-full ${unitName === u.name ? 'bg-sky-400 text-slate-950 font-bold' : 'bg-zinc-950 text-zinc-300'}`}>
                          {u.name}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min="0.5"
                        step="0.5"
                        value={unitName === 'ml' ? customMl : count}
                        onChange={(e) =>
                          setSelectedDrinkToConfigure(
                            unitName === 'ml'
                              ? { ...selectedDrinkToConfigure, customMl: e.target.value }
                              : { ...selectedDrinkToConfigure, count: Math.max(0.5, Number(e.target.value) || 1) }
                          )
                        }
                        className="w-24 bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-1.5 text-white font-bold"
                      />
                      <span className="text-sky-300 font-bold">{finalMl} ml • {estKcal} kcal</span>
                    </div>
                    <button type="button" onClick={() => queueDrinkToBasket(item, variantId, finalMl)} className="w-full py-2 bg-sky-400 text-slate-950 font-bold rounded-xl">
                      Eklenecekler'e Ekle
                    </button>
                  </div>
                );
              })()}

              {[...drinkDbResults, ...drinkAiResults].map((r: any) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() =>
                    setSelectedDrinkToConfigure({
                      item: { id: r.id, name: r.name, icon: '🥤', aliases: [], defaultUnitName: 'su bardağı', defaultMl: 200, kind: 'glass', per100mlFallback: r.per100g },
                      variantId: '',
                      unitName: 'su bardağı',
                      count: 1,
                      customMl: '200'
                    })
                  }
                  className="w-full p-3 bg-zinc-900 border border-sky-500/30 rounded-2xl flex justify-between text-xs"
                >
                  <span className="text-white font-semibold truncate">{r.name}</span>
                  <span className="text-sky-400 font-bold">Seç</span>
                </button>
              ))}

              <div className="grid grid-cols-3 gap-2">
                {drinkCatalogMatches.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => {
                      if (d.kind === 'powder') {
                        setActiveEditor(buildBasketItemFromRaw({ name: d.name, grams: 30, kcal: 117, protein: 23.4, carbs: 2.1, fat: 1.8, per100g: d.per100mlFallback }));
                        return;
                      }
                      setSelectedDrinkToConfigure({ item: d, variantId: d.variants?.[0]?.id || '', unitName: d.defaultUnitName, count: 1, customMl: String(d.defaultMl) });
                    }}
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

        {/* EKLENECEKLER SEPETİ */}
        <div className="fixed bottom-0 inset-x-0 z-30 bg-zinc-900/95 backdrop-blur border-t border-zinc-800 pb-safe max-w-[393px] mx-auto">
          {basketOpen && basket.length > 0 && (
            <div className="max-h-48 overflow-y-auto p-3 space-y-1.5 border-b border-zinc-800 bg-zinc-950">
              {basket.map((b) => (
                <div key={b.id} className="p-2 rounded-xl bg-zinc-900 border border-zinc-800 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-white truncate">{b.name}</div>
                    <div className="text-zinc-400">{formatPortion(b.quantity, b.unitName, b.grams, b.isLiquid)} • {b.kcal} kcal</div>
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

        {/* KAPATMA ONAYI: KAL SOLDa, KAPAT SAĞDA */}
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