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
  // Sıvı ekle (yalnızca toz/karışım ürünlerde)
  supportsLiquidAdd?: boolean;
  includeLiquid?: boolean;
  liquidKind?: 'water' | 'milk';
  milkVariant?: string;
  liquidUnit?: string;
  liquidAmount?: number;
  liquidKcal?: number;
  // Yağ ekle (önce çeşit, sonra miktar)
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
  per100mlFallback: { kcal: number; protein: number; carbs: number; fat: number };
}

interface AiIngredient {
  name: string;
  grams: number;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
}

const MILK_OPTIONS: Record<string, { label: string; presetKey: any }> = {
  whole: { label: 'Tam yağlı', presetKey: 'whole' },
  semi: { label: 'Yarım yağlı', presetKey: 'semi_skimmed' },
  skim: { label: 'Yağsız', presetKey: 'skim' },
  lactose_free: { label: 'Laktozsuz', presetKey: 'lactose_free' },
  almond: { label: 'Badem', presetKey: 'almond' },
  oat: { label: 'Yulaf', presetKey: 'oat' },
  soy: { label: 'Soya', presetKey: 'soy' }
};

const LIQUID_OILS: Record<string, { label: string; kcalPer100g: number; fatPer100g: number; density: number }> = {
  olive_oil: { label: 'Zeytinyağı', kcalPer100g: 884, fatPer100g: 100, density: 0.92 },
  sunflower_oil: { label: 'Ayçiçek Yağı', kcalPer100g: 884, fatPer100g: 100, density: 0.92 },
  corn_oil: { label: 'Mısırözü Yağı', kcalPer100g: 884, fatPer100g: 100, density: 0.92 },
  coconut_oil: { label: 'Hindistan Cevizi Yağı', kcalPer100g: 862, fatPer100g: 100, density: 0.92 }
};

const SOLID_FATS: Record<string, { label: string; kcalPer100g: number; fatPer100g: number }> = {
  butter: { label: 'Tereyağı', kcalPer100g: 717, fatPer100g: 81 },
  margarine: { label: 'Margarin', kcalPer100g: 717, fatPer100g: 80 }
};

function computeLiquidAdd(item: BasketItem): { ml: number; kcal: number; protein: number; carbs: number; fat: number } {
  if (!item.includeLiquid) return { ml: 0, kcal: 0, protein: 0, carbs: 0, fat: 0 };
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

function computeOilCaloriesAndFat(item: BasketItem): { kcal: number; fat: number; grams: number } {
  if (!item.includeOil || !item.oilAmount || item.oilAmount <= 0) return { kcal: 0, fat: 0, grams: 0 };
  const kind = item.oilKind || 'liquid';
  const unit = item.oilUnit || (kind === 'liquid' ? 'yemek kaşığı' : 'gram');
  const amt = Math.max(0, item.oilAmount);

  if (kind === 'liquid') {
    const preset = LIQUID_OILS[item.oilVariant || 'olive_oil'] || LIQUID_OILS.olive_oil;
    let ml = amt;
    if (unit === 'yemek kaşığı') ml = amt * 15;
    else if (unit === 'çay kaşığı') ml = amt * 5;
    const grams = ml * preset.density;
    return {
      grams: Math.round(grams * 10) / 10,
      kcal: (grams / 100) * preset.kcalPer100g,
      fat: (grams / 100) * preset.fatPer100g
    };
  } else {
    const preset = SOLID_FATS[item.oilVariant || 'butter'] || SOLID_FATS.butter;
    let grams = amt;
    if (unit === 'yemek kaşığı') grams = amt * 14;
    else if (unit === 'çay kaşığı') grams = amt * 5;
    return {
      grams: Math.round(grams * 10) / 10,
      kcal: (grams / 100) * preset.kcalPer100g,
      fat: (grams / 100) * preset.fatPer100g
    };
  }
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
  { id: 'd_su', name: 'Su', icon: '💧', aliases: ['icme suyu'], queryEn: 'water tap', defaultUnitName: 'su bardağı', defaultMl: 200, kind: 'water', per100mlFallback: { kcal: 0, protein: 0, carbs: 0, fat: 0 } },
  { id: 'd_maden', name: 'Maden Suyu', icon: '🫧', aliases: ['soda'], queryEn: 'carbonated water mineral', defaultUnitName: 'küçük şişe', defaultMl: 200, kind: 'bottle', per100mlFallback: { kcal: 0, protein: 0, carbs: 0, fat: 0 } },
  { id: 'd_kola', name: 'Kola', icon: '🥤', aliases: ['cola'], queryEn: 'cola carbonated beverage', defaultUnitName: 'kutu', defaultMl: 330, kind: 'can', per100mlFallback: { kcal: 42, protein: 0, carbs: 10.6, fat: 0 } },
  { id: 'd_kola_zero', name: 'Kola Zero', icon: '🥤', aliases: ['cola zero', 'diyet kola'], queryEn: 'cola diet zero calorie', isZeroOrDiet: true, defaultUnitName: 'kutu', defaultMl: 330, kind: 'can', per100mlFallback: { kcal: 0, protein: 0, carbs: 0, fat: 0 } },
  { id: 'd_limonata', name: 'Limonata', icon: '🍋', aliases: ['lemonade'], queryEn: 'lemonade', defaultUnitName: 'su bardağı', defaultMl: 250, kind: 'glass', per100mlFallback: { kcal: 40, protein: 0.1, carbs: 10.5, fat: 0 } },
  { id: 'd_ayran', name: 'Ayran', icon: '🥛', aliases: ['yayik ayran'], queryEn: 'ayran yogurt drink', defaultUnitName: 'su bardağı', defaultMl: 200, kind: 'glass', per100mlFallback: { kcal: 37, protein: 2.0, carbs: 2.8, fat: 1.9 } },
  { id: 'd_kefir', name: 'Kefir', icon: '🥛', aliases: ['sade kefir'], queryEn: 'kefir plain', defaultUnitName: 'su bardağı', defaultMl: 200, kind: 'glass', per100mlFallback: { kcal: 52, protein: 3.2, carbs: 4.5, fat: 2.5 } },
  { id: 'd_sut', name: 'Süt', icon: '🥛', aliases: ['tam yagli sut', 'laktozsuz sut'], queryEn: 'milk whole', defaultUnitName: 'su bardağı', defaultMl: 200, kind: 'glass', per100mlFallback: { kcal: 61, protein: 3.2, carbs: 4.8, fat: 3.3 } },
  { id: 'd_cay', name: 'Siyah Çay', icon: '🫖', aliases: ['cay'], queryEn: 'tea black brewed', defaultUnitName: 'çay bardağı', defaultMl: 100, kind: 'tea', per100mlFallback: { kcal: 1, protein: 0, carbs: 0.2, fat: 0 } },
  { id: 'd_turk_kahvesi', name: 'Türk Kahvesi', icon: '☕', aliases: ['turk kahvesi'], queryEn: 'coffee turkish', defaultUnitName: 'fincan', defaultMl: 70, kind: 'coffee', per100mlFallback: { kcal: 3, protein: 0.2, carbs: 0.4, fat: 0.1 } },
  { id: 'd_filtre', name: 'Filtre Kahve', icon: '☕', aliases: ['americano'], queryEn: 'coffee brewed black', defaultUnitName: 'su bardağı', defaultMl: 250, kind: 'coffee', per100mlFallback: { kcal: 2, protein: 0.1, carbs: 0, fat: 0 } },
  { id: 'd_latte', name: 'Latte', icon: '☕', aliases: ['caffe latte'], queryEn: 'coffee latte milk', defaultUnitName: 'su bardağı', defaultMl: 250, kind: 'coffee', per100mlFallback: { kcal: 42, protein: 2.4, carbs: 3.8, fat: 1.9 } },
  { id: 'd_portakal', name: 'Portakal Suyu', icon: '🍊', aliases: ['orange juice'], queryEn: 'orange juice', defaultUnitName: 'su bardağı', defaultMl: 200, kind: 'glass', per100mlFallback: { kcal: 45, protein: 0.7, carbs: 10.4, fat: 0.2 } },
  { id: 'd_salgam', name: 'Şalgam', icon: '🧃', aliases: ['salgam'], queryEn: 'turnip juice', defaultUnitName: 'su bardağı', defaultMl: 200, kind: 'glass', per100mlFallback: { kcal: 12, protein: 0.4, carbs: 2.5, fat: 0 } },
  { id: 'd_protein_shake', name: 'Protein Shake', icon: '🏋️', aliases: ['protein icecek'], queryEn: 'protein drink ready to drink', defaultUnitName: 'küçük şişe', defaultMl: 330, kind: 'bottle', per100mlFallback: { kcal: 62, protein: 9.5, carbs: 3.5, fat: 1.0 } }
];

export function lookupDrinkPer100Ml(name: string): { kcal: number; protein: number; carbs: number; fat: number } | null {
  const n = normalizeSearchText(name || '');
  if (!n) return null;
  const hit = DRINK_CATALOG.find(
    (d) => normalizeSearchText(d.name) === n || n.includes(normalizeSearchText(d.name)) || d.aliases.some((a) => n.includes(normalizeSearchText(a)))
  );
  return hit ? hit.per100mlFallback : null;
}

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

async function searchDrinksOnline(query: string): Promise<any[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const wantZero = isZeroQuery(q);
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
          per100ml: {
            kcal: hasKcal ? Math.round(kcalRaw) : 0,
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
const AUTO_SAVED_KEY = 'makrotakip_auto_saved_ids_v1';
const MEAL_ADD_COUNT_KEY = 'makrotakip_meal_add_counts_v1';
const HIQ_PRODUCTS = ['HIQ Whey Protein', 'HIQ High Pro+', 'HIQ Iso Pro', 'HIQ Vegan Protein'];
const HIQ_FLAVORS = ['Çikolata', 'Bisküvi', 'Çilek', 'Muz', 'Vanilya', 'Salted Caramel', 'White Chocolate'];
const HIQ_PREF_KEY = 'makrotakip_hiq_pref_v1';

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

function detectPowderOrMix(name: string, isLiquid?: boolean): boolean {
  if (isLiquid) return false;
  const n = normalizeSearchText(name || '');
  return (
    n.includes('protein tozu') ||
    n.includes('whey') ||
    n.includes('high pro') ||
    n.includes('protein kahve') ||
    n.includes('protein coffee') ||
    n.includes('protein shake') ||
    n.includes('toz') ||
    n.includes('yulaf') ||
    n.includes('rice of cream') ||
    n.includes('cream of rice')
  );
}

export function computeBasketItem(item: BasketItem): BasketItem {
  const unitObj = item.units.find((u) => u.name === item.unitName) || item.units[item.units.length - 1];
  const total = Math.round(Math.max(0, item.quantity) * Math.max(0, unitObj.gramsOrMl) * 10) / 10;
  const ratio = total / 100;

  const baseKcal = item.basePer100g.kcal === null ? 0 : item.basePer100g.kcal * ratio;
  const basePro = item.basePer100g.protein === null ? 0 : item.basePer100g.protein * ratio;
  const baseCarb = item.basePer100g.carbs === null ? 0 : item.basePer100g.carbs * ratio;
  const baseFat = item.basePer100g.fat === null ? 0 : item.basePer100g.fat * ratio;

  const liq = item.supportsLiquidAdd ? computeLiquidAdd(item) : { ml: 0, kcal: 0, protein: 0, carbs: 0, fat: 0 };
  const oil = item.includeOil ? computeOilCaloriesAndFat(item) : { kcal: 0, fat: 0, grams: 0 };

  return {
    ...item,
    missingNutrition: Boolean(item.missingNutrition),
    unitName: unitObj.name,
    grams: total,
    volumeMl: item.isLiquid ? total : item.volumeMl,
    liquidKcal: Math.round(liq.kcal),
    oilKcal: Math.round(oil.kcal),
    kcal: Math.round(baseKcal + liq.kcal + oil.kcal),
    protein: Number((basePro + liq.protein).toFixed(1)),
    carbs: Number((baseCarb + liq.carbs).toFixed(1)),
    fat: Number((baseFat + liq.fat + oil.fat).toFixed(1))
  };
}

export function buildBasketItemFromRaw(raw: any): BasketItem {
  const cName = cleanFoodName(raw.name);
  const norm = normalizeSearchText(cName);
  const isLiquid = Boolean(raw.isLiquid);
  const isPowder = detectPowderOrMix(cName, isLiquid);
  const scoopG = Number(raw.scoopGrams || raw.servingSizeGrams) || 30;
  const g = Math.max(1, Number(raw.defaultVolumeMl || raw.grams || scoopG) || 100);

  let units: PortionUnit[];
  if (isLiquid) {
    units = Array.isArray(raw.units) && raw.units.length > 0 ? raw.units : resolveDrinkUnits(raw);
  } else if (norm.includes('protein tozu') || norm.includes('whey') || norm.includes('high pro')) {
    units = [
      { name: 'ölçek', gramsOrMl: scoopG },
      { name: 'gram', gramsOrMl: 1 }
    ];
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
    isReadyDrink: isLiquid,
    basePer100g: per100g,
    supportsLiquidAdd: isPowder,
    includeLiquid: false,
    liquidKind: 'milk',
    milkVariant: 'lactose_free',
    liquidUnit: 'su bardağı',
    liquidAmount: 1,
    includeOil: false,
    oilKind: 'liquid',
    oilVariant: 'olive_oil',
    oilUnit: 'yemek kaşığı',
    oilAmount: 1
  });
}

function saveLastPortion(item: BasketItem) {
  try {
    const map = JSON.parse(localStorage.getItem(LAST_PORTION_KEY) || '{}');
    map[normalizeSearchText(item.name)] = { unitName: item.unitName, quantity: item.quantity };
    localStorage.setItem(LAST_PORTION_KEY, JSON.stringify(map));
  } catch {}
}

function splitMultiFoodQuery(q: string): string[] {
  return q
    .split(/,| ve | ile |\n/i)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2);
}

function detectExplicitBrand(normQuery: string): string | null {
  const brands = [
    ['proteinocean', 'Proteinocean'],
    ['hiq', 'HIQ'],
    ['bigjoy', 'BigJoy'],
    ['big joy', 'BigJoy'],
    ['hardline', 'Hardline'],
    ['multipower', 'Multipower'],
    ['optimum', 'Optimum Nutrition'],
    ['scitec', 'Scitec Nutrition'],
    ['supplementler', 'Supplementler.com'],
    ['ssn', 'SSN'],
    ['grizzone', 'Grizzone'],
    ['torq', 'Torq Nutrition']
  ] as const;
  for (const [key, label] of brands) {
    if (normQuery.includes(key)) return label;
  }
  return null;
}

export const FoodLogger: React.FC<Props> = ({
  date,
  initialMeal,
  initialMode = 'search',
  isSnackFlow = false,
  existingMealLogs = [],
  onClose,
  onSaved,
  onEditExistingLog,
  onDeleteExistingLog
}) => {
  const [mealName, setMealName] = useState(isSnackFlow ? 'Ara Öğün / Atıştırmalık' : initialMeal);
  const [mode, setMode] = useState<'search' | 'drinks' | 'quick'>(initialMode);
  const [sheetFull, setSheetFull] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [aiCards, setAiCards] = useState<BasketItem[]>([]);
  const [openDetailId, setOpenDetailId] = useState<string | null>(null);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, string>>({});

  const [hiqPickerOpen, setHiqPickerOpen] = useState(false);
  const [hiqProductChoice, setHiqProductChoice] = useState(HIQ_PRODUCTS[0]);
  const [hiqFlavorChoice, setHiqFlavorChoice] = useState(HIQ_FLAVORS[0]);

  const [drinkQuery, setDrinkQuery] = useState('');
  const [drinkResults, setDrinkResults] = useState<any[]>(DRINK_CATALOG);
  const [addedDrinkId, setAddedDrinkId] = useState<string | null>(null);
  const [selectedDrinkToConfigure, setSelectedDrinkToConfigure] = useState<{
    item: DrinkCatalogItem;
    unitName: string;
    count: number;
    customMl: string;
  } | null>(null);

  const [pendingLabel, setPendingLabel] = useState<any>(null);
  const [customProducts, setCustomProducts] = useState<any[]>([]);
  const [autoSavedIds, setAutoSavedIds] = useState<Set<string>>(new Set());
  const [selectedAutoIds, setSelectedAutoIds] = useState<Set<string>>(new Set());
  const [editingCustomProd, setEditingCustomProd] = useState<any | null>(null);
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
    try {
      const ids: string[] = JSON.parse(localStorage.getItem(AUTO_SAVED_KEY) || '[]');
      setAutoSavedIds(new Set(ids));
    } catch {}
    const drafts: Record<string, BasketItem[]> = {};
    for (const sm of meals || []) drafts[sm.id] = (sm.items || []).map((it: any) => buildBasketItemFromRaw(it));
    setTemplateDrafts(drafts);
  }

  async function bookmarkProduct(item: BasketItem, isAuto = false) {
    const norm = normalizeSearchText(item.name);
    const existing = customProducts.find((cp) => normalizeSearchText(cp.name) === norm);
    const id = existing?.id || crypto.randomUUID();
    await dbService.saveCustomProduct({
      id,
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
      createdAt: existing?.createdAt || Date.now()
    });
    if (isAuto && !existing) {
      const next = new Set(autoSavedIds);
      next.add(id);
      setAutoSavedIds(next);
      localStorage.setItem(AUTO_SAVED_KEY, JSON.stringify(Array.from(next)));
    }
    await loadLocalLists();
    if (!isAuto) showToast('Kayıtlılara eklendi.');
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

  function resolveSupplementBrandQuery(rawText: string): string {
    const norm = normalizeSearchText(rawText);
    const explicitBrand = detectExplicitBrand(norm);

    if (norm.includes('protein kahve') || norm.includes('protein coffee')) {
      return explicitBrand ? rawText : `Proteinocean Protein Coffee (${rawText})`;
    }
    if (norm.includes('rice of cream') || norm.includes('cream of rice') || norm.includes('pirinc kremasi')) {
      return explicitBrand ? rawText : `Proteinocean Cream of Rice (${rawText})`;
    }
    if (norm.includes('protein tozu') || norm.includes('whey')) {
      if (explicitBrand) return rawText;
      try {
        const saved = JSON.parse(localStorage.getItem(HIQ_PREF_KEY) || 'null');
        if (saved?.product && saved?.flavor) {
          return `${saved.product} (${saved.flavor}) - ${rawText}`;
        }
      } catch {}
      setHiqPickerOpen(true);
      return `HIQ Whey Protein - ${rawText}`;
    }
    return rawText;
  }

  async function runAiSearch(
    media?: { base64: string; mimeType: string } | null,
    overrideQuery?: string,
    answersOverride?: Record<string, string>
  ) {
    const baseText = (overrideQuery ?? searchQuery).trim();
    const resolvedQuery = baseText ? resolveSupplementBrandQuery(baseText) : '';
    const activeAnswers = answersOverride ?? selectedAnswers;
    const answerSuffix = Object.values(activeAnswers).filter(Boolean).join(', ');
    const finalPromptText = resolvedQuery
      ? `${resolvedQuery}${answerSuffix ? ` [${answerSuffix}]` : ''}. Google Search grounding ile güncel/resmi besin değerlerini ara, bulamazsan tahmin et. Her ürünü ayrı kart olarak döndür.`
      : undefined;

    const seq = ++seqRef.current;
    const signal = startPhotoAnalysisSignal();
    setLoading(true);
    setError('');

    try {
      const res = await callAiApi(
        {
          action: 'analyze_food',
          text: finalPromptText,
          mediaBase64: media?.base64,
          mimeType: media?.mimeType,
          useGoogleSearch: true
        } as any,
        { signal, timeoutMs: 20000, maxRetries: 0 }
      );
      if (seq !== seqRef.current) return;
      const rawItems = Array.isArray(res.items) ? res.items : [];
      const parts = resolvedQuery ? splitMultiFoodQuery(resolvedQuery) : [];

      const cards: BasketItem[] = rawItems
        .map((it: any, idx: number) => {
          const grams = Math.max(1, Number(it.grams) || 100);
          const kcal = Math.max(0, Math.round(Number(it.kcal) || 0));
          const pro = Math.max(0, Number((Number(it.protein) || 0).toFixed(1)));
          const carb = Math.max(0, Number((Number(it.carbs) || 0).toFixed(1)));
          const fat = Math.max(0, Number((Number(it.fat) || 0).toFixed(1)));
          const shortTitle = cleanFoodName(it.name || parts[idx] || resolvedQuery || 'Ürün');
          const grounded = Boolean(it.grounded || it.sourceUrl);
          const ing: AiIngredient[] = Array.isArray(it.ingredients) ? it.ingredients : [];
          return buildBasketItemFromRaw({
            name: shortTitle,
            brand: grounded ? 'Web' : 'AI',
            estimated: !grounded,
            source: grounded ? 'Veritabanı' : 'AI Tahmini',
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

      if (cards.length === 0 && resolvedQuery) {
        const fallbackCards = (parts.length > 0 ? parts : [resolvedQuery]).map((p) =>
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
    const resolvedQ = resolveSupplementBrandQuery(q);
    const localHits = searchOfflineFoods(resolvedQ).slice(0, 30);
    setSearchResults(localHits);
    setAiCards([]);
    setError('');
    if (!navigator.onLine) {
      await runAiSearch(null, resolvedQ);
      return;
    }
    setLoading(true);
    try {
      const offRemote = await searchFoodDatabase({ query: resolvedQ });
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
        await runAiSearch(null, resolvedQ);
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

  async function saveConfiguredDrink(d: DrinkCatalogItem, volumeMl: number) {
    const onlineHits = navigator.onLine ? await searchDrinksOnline(d.name) : [];
    const matched = onlineHits.find((h) => h.per100ml && typeof h.per100ml.kcal === 'number' && h.per100ml.kcal > 0);
    const per100 = matched?.per100ml || d.per100mlFallback;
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
    setSelectedDrinkToConfigure(null);
    showToast(`${d.name} (${volumeMl} ml) eklendi.`);
    onSaved();
  }

  async function saveBasketToDiary() {
    if (basket.length === 0) return;
    const activeMeal = isSnackFlow ? 'Ara Öğün / Atıştırmalık' : mealName.trim() || initialMeal;

    let addCounts: Record<string, string[]> = {};
    try {
      addCounts = JSON.parse(localStorage.getItem(MEAL_ADD_COUNT_KEY) || '{}');
    } catch {}

    for (const item of basket) {
      const tag = item.estimated ? ' [tahmini]' : '';
      const liq = item.supportsLiquidAdd ? computeLiquidAdd(item) : { ml: 0, kcal: 0, protein: 0, carbs: 0, fat: 0 };
      const liqNote =
        item.includeLiquid && liq.ml > 0
          ? ` + ${liq.ml}ml ${item.liquidKind === 'water' ? 'su' : MILK_OPTIONS[item.milkVariant || 'lactose_free']?.label || 'süt'}`
          : '';

      await dbService.addFoodLog({
        id: crypto.randomUUID(),
        date,
        meal: activeMeal,
        name: `${cleanFoodName(item.name)}${liqNote} — ${formatPortion(item.quantity, item.unitName, item.grams, item.isLiquid)}${tag}`,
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

      if (item.includeLiquid && liq.ml > 0) {
        await dbService.addLiquidLog({
          id: crypto.randomUUID(),
          date,
          type: item.liquidKind === 'water' ? 'water' : 'other',
          name: item.liquidKind === 'water' ? 'Su' : `Süt (${MILK_OPTIONS[item.milkVariant || 'lactose_free']?.label || 'Laktozsuz'})`,
          volumeMl: liq.ml,
          kcal: Math.round(liq.kcal),
          protein: Number(liq.protein.toFixed(1)),
          carbs: Number(liq.carbs.toFixed(1)),
          fat: Number(liq.fat.toFixed(1)),
          timestamp: Date.now()
        });
      }

      // 3 ayrı öğüne eklenirse otomatik kaydet
      const key = normalizeSearchText(item.name);
      const setForKey = new Set(addCounts[key] || []);
      setForKey.add(activeMeal);
      addCounts[key] = Array.from(setForKey);
      if (setForKey.size >= 3) {
        await bookmarkProduct(item, true);
      }
    }

    localStorage.setItem(MEAL_ADD_COUNT_KEY, JSON.stringify(addCounts));
    setBasket([]);
    onSaved();
    onClose();
  }

  const basketKeys = new Set(basket.map((b) => normalizeSearchText(b.name)));
  const totalBasketKcal = Math.round(basket.reduce((s, x) => s + x.kcal, 0));

  const questionGroups = [
    { key: 'cook', options: ['Pişmiş', 'Çiğ'] },
    { key: 'fat', options: ['Yağlı', 'Yağsız'] }
  ];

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
              {isSnackFlow ? (
                <span className="bg-amber-500/15 border border-amber-500/40 text-amber-300 text-xs font-bold px-2.5 py-1.5 rounded-xl">
                  Atıştırmalık / Ara Öğün
                </span>
              ) : (
                <select
                  value={mealName}
                  onChange={(e) => setMealName(e.target.value)}
                  className="bg-zinc-950 border border-zinc-700 text-emerald-400 text-xs font-semibold px-2.5 py-1.5 rounded-xl outline-none"
                >
                  {DEFAULT_MEALS.filter((m) => !m.includes('Ara Öğün')).map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              )}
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

          {hiqPickerOpen && (
            <div className="bg-zinc-900 border border-emerald-400/60 rounded-2xl p-3 space-y-2 text-xs">
              <div className="font-bold text-emerald-300">Hangi HIQ ürünü ve aroması? (Sonraki aramalarda hatırlanır)</div>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={hiqProductChoice}
                  onChange={(e) => setHiqProductChoice(e.target.value)}
                  className="bg-zinc-950 border border-zinc-800 rounded-xl px-2 py-2 text-white"
                >
                  {HIQ_PRODUCTS.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
                <select
                  value={hiqFlavorChoice}
                  onChange={(e) => setHiqFlavorChoice(e.target.value)}
                  className="bg-zinc-950 border border-zinc-800 rounded-xl px-2 py-2 text-white"
                >
                  {HIQ_FLAVORS.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={() => setHiqPickerOpen(false)} className="flex-1 py-2 bg-zinc-800 rounded-xl">
                  Vazgeç
                </button>
                <button
                  type="button"
                  onClick={() => {
                    localStorage.setItem(HIQ_PREF_KEY, JSON.stringify({ product: hiqProductChoice, flavor: hiqFlavorChoice }));
                    setHiqPickerOpen(false);
                    void runAiSearch(null, `${hiqProductChoice} (${hiqFlavorChoice})`);
                  }}
                  className="flex-1 py-2 bg-emerald-400 text-black font-bold rounded-xl"
                >
                  Kaydet ve Ara
                </button>
              </div>
            </div>
          )}

          {pendingLabel && (
            <div className="bg-zinc-900 border border-emerald-400/50 rounded-2xl p-3 space-y-2 text-xs">
              <div className="font-bold text-emerald-400">Etiketten Okunan Değerler</div>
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

          {activeEditor && (() => {
            const productOnlyKcal = Math.max(0, activeEditor.kcal - (activeEditor.liquidKcal || 0) - (activeEditor.oilKcal || 0));
            return (
              <div className="space-y-3 bg-zinc-900 p-3.5 rounded-2xl border border-emerald-400/60 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-bold text-white text-sm truncate">
                      {activeEditor.name} {activeEditor.estimated ? '[tahmini]' : ''}
                    </div>
                    <div className="text-[11px] text-emerald-400 font-semibold">
                      Toplam: {activeEditor.kcal} kcal • <span className="text-purple-400">P:{activeEditor.protein}g</span> •{' '}
                      <span className="text-amber-400">K:{activeEditor.carbs}g</span> •{' '}
                      <span className="text-pink-400">Y:{activeEditor.fat}g</span>
                    </div>
                    {(activeEditor.supportsLiquidAdd || activeEditor.includeOil) && (
                      <div className="text-[10px] text-zinc-400 mt-0.5">
                        Ürün: {productOnlyKcal} kcal
                        {activeEditor.includeLiquid ? ` • Sıvı: ${activeEditor.liquidKcal || 0} kcal` : ''}
                        {activeEditor.includeOil ? ` • Yağ: ${activeEditor.oilKcal || 0} kcal` : ''}
                      </div>
                    )}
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
                  <span className="text-zinc-400">{activeEditor.unitName === 'gram' ? 'Gram:' : 'Ölçek / Adet:'}</span>
                  <input
                    type="number"
                    step={activeEditor.unitName === 'gram' ? '5' : '0.5'}
                    min={activeEditor.unitName === 'gram' ? '1' : '0.5'}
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

                {activeEditor.supportsLiquidAdd && (
                  <div className="space-y-2 bg-zinc-950 border border-zinc-800 rounded-xl p-2.5">
                    <label className="flex items-center gap-1.5 text-sky-300 font-semibold">
                      <input
                        type="checkbox"
                        checked={Boolean(activeEditor.includeLiquid)}
                        onChange={(e) => setActiveEditor(computeBasketItem({ ...activeEditor, includeLiquid: e.target.checked }))}
                        className="accent-sky-400"
                      />
                      Sıvı Ekle (Su / Süt)
                    </label>
                    {activeEditor.includeLiquid && (
                      <div className="space-y-2">
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => setActiveEditor(computeBasketItem({ ...activeEditor, liquidKind: 'water' }))}
                            className={`flex-1 py-1.5 rounded-lg font-bold ${
                              activeEditor.liquidKind === 'water' ? 'bg-sky-400 text-slate-950' : 'bg-zinc-900 text-zinc-300'
                            }`}
                          >
                            Su (0 kcal)
                          </button>
                          <button
                            type="button"
                            onClick={() => setActiveEditor(computeBasketItem({ ...activeEditor, liquidKind: 'milk' }))}
                            className={`flex-1 py-1.5 rounded-lg font-bold ${
                              activeEditor.liquidKind !== 'water' ? 'bg-sky-400 text-slate-950' : 'bg-zinc-900 text-zinc-300'
                            }`}
                          >
                            Süt
                          </button>
                        </div>
                        {activeEditor.liquidKind !== 'water' && (
                          <select
                            value={activeEditor.milkVariant || 'lactose_free'}
                            onChange={(e) => setActiveEditor(computeBasketItem({ ...activeEditor, milkVariant: e.target.value }))}
                            className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-white"
                          >
                            {Object.entries(MILK_OPTIONS).map(([k, v]) => (
                              <option key={k} value={k}>
                                {v.label}
                              </option>
                            ))}
                          </select>
                        )}
                        <div className="flex gap-1.5">
                          {['su bardağı', 'çay bardağı', 'ml'].map((u) => (
                            <button
                              key={u}
                              type="button"
                              onClick={() =>
                                setActiveEditor(
                                  computeBasketItem({
                                    ...activeEditor,
                                    liquidUnit: u,
                                    liquidAmount: u === 'ml' ? 200 : 1
                                  })
                                )
                              }
                              className={`px-2 py-1 rounded-lg font-semibold ${
                                activeEditor.liquidUnit === u ? 'bg-sky-400 text-slate-950' : 'bg-zinc-900 text-zinc-300'
                              }`}
                            >
                              {u}
                            </button>
                          ))}
                        </div>
                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            min="0.5"
                            step={activeEditor.liquidUnit === 'ml' ? '25' : '0.5'}
                            value={activeEditor.liquidAmount ?? 1}
                            onChange={(e) =>
                              setActiveEditor(
                                computeBasketItem({ ...activeEditor, liquidAmount: Math.max(0.5, Number(e.target.value) || 1) })
                              )
                            }
                            className="w-24 bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1 text-white font-bold"
                          />
                          <span className="text-sky-300 font-semibold">Sıvı: {activeEditor.liquidKcal || 0} kcal</span>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {!activeEditor.isReadyDrink && !activeEditor.supportsLiquidAdd && (
                  <div className="space-y-2 bg-zinc-950 border border-zinc-800 rounded-xl p-2.5">
                    <label className="flex items-center gap-1.5 text-zinc-200 font-semibold">
                      <input
                        type="checkbox"
                        checked={Boolean(activeEditor.includeOil)}
                        onChange={(e) => setActiveEditor(computeBasketItem({ ...activeEditor, includeOil: e.target.checked }))}
                        className="accent-emerald-400"
                      />
                      Yağ Ekle (Çeşit & Miktar)
                    </label>
                    {activeEditor.includeOil && (
                      <div className="space-y-2">
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setActiveEditor(
                                computeBasketItem({
                                  ...activeEditor,
                                  oilKind: 'liquid',
                                  oilVariant: 'olive_oil',
                                  oilUnit: 'yemek kaşığı',
                                  oilAmount: 1
                                })
                              )
                            }
                            className={`flex-1 py-1.5 rounded-lg font-bold ${
                              activeEditor.oilKind !== 'solid' ? 'bg-emerald-400 text-black' : 'bg-zinc-900 text-zinc-300'
                            }`}
                          >
                            Sıvı Yağ
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setActiveEditor(
                                computeBasketItem({
                                  ...activeEditor,
                                  oilKind: 'solid',
                                  oilVariant: 'butter',
                                  oilUnit: 'gram',
                                  oilAmount: 10
                                })
                              )
                            }
                            className={`flex-1 py-1.5 rounded-lg font-bold ${
                              activeEditor.oilKind === 'solid' ? 'bg-emerald-400 text-black' : 'bg-zinc-900 text-zinc-300'
                            }`}
                          >
                            Tereyağı / Margarin
                          </button>
                        </div>

                        <select
                          value={activeEditor.oilVariant || (activeEditor.oilKind === 'solid' ? 'butter' : 'olive_oil')}
                          onChange={(e) => setActiveEditor(computeBasketItem({ ...activeEditor, oilVariant: e.target.value }))}
                          className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-white"
                        >
                          {Object.entries(activeEditor.oilKind === 'solid' ? SOLID_FATS : LIQUID_OILS).map(([k, v]) => (
                            <option key={k} value={k}>
                              {v.label}
                            </option>
                          ))}
                        </select>

                        <div className="flex gap-1.5">
                          {(activeEditor.oilKind === 'solid'
                            ? ['gram', 'yemek kaşığı', 'çay kaşığı']
                            : ['yemek kaşığı', 'çay kaşığı', 'ml']
                          ).map((u) => (
                            <button
                              key={u}
                              type="button"
                              onClick={() => setActiveEditor(computeBasketItem({ ...activeEditor, oilUnit: u }))}
                              className={`px-2 py-1 rounded-lg font-semibold ${
                                activeEditor.oilUnit === u ? 'bg-emerald-400 text-black' : 'bg-zinc-900 text-zinc-300'
                              }`}
                            >
                              {u}
                            </button>
                          ))}
                        </div>

                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            min="0.5"
                            step="0.5"
                            value={activeEditor.oilAmount ?? 1}
                            onChange={(e) =>
                              setActiveEditor(
                                computeBasketItem({ ...activeEditor, oilAmount: Math.max(0.5, Number(e.target.value) || 1) })
                              )
                            }
                            className="w-24 bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1 text-white font-bold"
                          />
                          <span className="text-emerald-300 font-semibold">Yağ: {activeEditor.oilKcal || 0} kcal</span>
                        </div>
                      </div>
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
                    onClick={() => addToBasketWithCheck(activeEditor)}
                    className="flex-[2] py-2.5 bg-emerald-400 text-black font-bold rounded-xl flex items-center justify-center gap-1.5"
                  >
                    <Plus className="w-4 h-4" /> Ekle
                  </button>
                </div>
              </div>
            );
          })()}

          {mode === 'search' && (
            <div className="space-y-3">
              <form onSubmit={(e) => void handleDatabaseSearch(e)} className="relative flex items-center">
                <input
                  type="text"
                  placeholder="Yemek, protein tozu, rice of cream..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-2xl pl-4 pr-36 py-3 text-sm text-white outline-none focus:border-emerald-400"
                />
                <div className="absolute right-2 flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => labelInputRef.current?.click()}
                    aria-label="Etiket tara"
                    title="Etiket"
                    className="p-2 rounded-xl text-zinc-300 hover:text-emerald-400"
                  >
                    <Tag className="w-4 h-4" />
                  </button>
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
                <input
                  ref={labelInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={(e) => void handlePhotoUpload(e, 'label')}
                  className="hidden"
                />
              </form>

              {(searchQuery.trim().length > 0 || aiCards.length > 0) && (
                <div className="flex flex-wrap gap-2">
                  {questionGroups.map((grp) => (
                    <div key={grp.key} className="flex gap-1 bg-zinc-900 border border-zinc-800 rounded-full p-0.5">
                      {grp.options.map((opt) => {
                        const active = selectedAnswers[grp.key] === opt;
                        return (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => {
                              const next = { ...selectedAnswers, [grp.key]: active ? '' : opt };
                              setSelectedAnswers(next);
                              if (searchQuery.trim()) void runAiSearch(null, searchQuery, next);
                            }}
                            className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition ${
                              active ? 'bg-emerald-400 text-black font-bold' : 'text-zinc-300'
                            }`}
                          >
                            {opt}
                          </button>
                        );
                      })}
                    </div>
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
                          {card.name} {card.estimated && <span className="text-[11px] font-semibold text-emerald-400">[tahmini]</span>}
                        </div>
                        <div className="text-zinc-300">
                          {card.kcal} kcal • <span className="text-purple-400">P:{card.protein}g</span> •{' '}
                          <span className="text-amber-400">K:{card.carbs}g</span> •{' '}
                          <span className="text-pink-400">Y:{card.fat}g</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => void bookmarkProduct(card, false)}
                          aria-label="Kaydet"
                          className="p-1.5 bg-zinc-800 text-zinc-200 rounded-xl hover:text-emerald-400"
                        >
                          <Bookmark className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveEditor(card)}
                          className="px-2 py-1.5 bg-zinc-800 text-zinc-200 rounded-xl font-semibold"
                        >
                          Düzenle
                        </button>
                        <button
                          type="button"
                          onClick={() => addToBasketWithCheck(card)}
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

              {searchResults.map((item) => {
                const draft = buildBasketItemFromRaw(item);
                return (
                  <div
                    key={item.id}
                    className="p-3 bg-zinc-900 border border-zinc-800 rounded-2xl flex justify-between items-center gap-2"
                  >
                    <button
                      type="button"
                      onClick={() => setActiveEditor(draft)}
                      className="flex-1 text-left min-w-0"
                    >
                      <div className="font-semibold text-sm text-white truncate">{cleanFoodName(item.name)}</div>
                      <div className="text-xs text-zinc-400 truncate">
                        {item.brand} • 100g: {item.per100g.kcal} kcal
                      </div>
                    </button>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void bookmarkProduct(draft, false)}
                        aria-label="Kaydet"
                        className="p-1.5 bg-zinc-800 text-zinc-300 rounded-xl hover:text-emerald-400"
                      >
                        <Bookmark className="w-3.5 h-3.5" />
                      </button>
                      {basketKeys.has(normalizeSearchText(item.name)) && (
                        <span className="text-[11px] font-bold text-emerald-400">✓</span>
                      )}
                    </div>
                  </div>
                );
              })}

              {!loading && aiCards.length === 0 && searchResults.length === 0 && (
                <div className="py-6 text-center text-xs text-zinc-400">
                  Yemek adı yaz, sesle söyle veya kamera/etiket ikonuyla fotoğraf seç.
                </div>
              )}
            </div>
          )}

          {mode === 'drinks' && (
            <div className="space-y-3">
              <input
                type="text"
                placeholder="İçecek filtrele (kola, ayran, protein shake...)"
                value={drinkQuery}
                onChange={(e) => {
                  const val = e.target.value;
                  setDrinkQuery(val);
                  setDrinkResults(searchDrinkCatalogInstant(val));
                }}
                className="w-full bg-zinc-900 border border-zinc-800 rounded-2xl px-4 py-2.5 text-sm text-white outline-none focus:border-sky-400"
              />

              {selectedDrinkToConfigure && (() => {
                const { item, unitName, count, customMl } = selectedDrinkToConfigure;
                const uObj = DRINK_UNITS.find((u) => u.name === unitName) || DRINK_UNITS[3];
                const finalMl = unitName === 'ml' ? Math.max(1, Number(customMl) || 1) : Math.round(count * uObj.gramsOrMl);
                const estKcal = Math.round((item.per100mlFallback.kcal * finalMl) / 100);
                return (
                  <div className="bg-zinc-900 border border-sky-400/60 rounded-2xl p-3 space-y-2.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-white text-sm">
                        {item.icon} {item.name}
                      </span>
                      <button
                        type="button"
                        onClick={() => setSelectedDrinkToConfigure(null)}
                        className="p-1 text-zinc-400"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {DRINK_UNITS.map((u) => (
                        <button
                          key={u.name}
                          type="button"
                          onClick={() =>
                            setSelectedDrinkToConfigure({
                              ...selectedDrinkToConfigure,
                              unitName: u.name,
                              customMl: String(finalMl)
                            })
                          }
                          className={`px-2.5 py-1 rounded-full font-semibold ${
                            unitName === u.name ? 'bg-sky-400 text-slate-950' : 'bg-zinc-950 text-zinc-300 border border-zinc-800'
                          }`}
                        >
                          {u.name}
                        </button>
                      ))}
                    </div>

                    {unitName === 'ml' ? (
                      <div className="flex items-center gap-2">
                        <span className="text-zinc-400">Özel ml:</span>
                        <input
                          type="number"
                          min="1"
                          value={customMl}
                          onChange={(e) =>
                            setSelectedDrinkToConfigure({ ...selectedDrinkToConfigure, customMl: e.target.value })
                          }
                          className="w-28 bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-1.5 text-white font-bold"
                        />
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        <span className="text-zinc-400">Adet:</span>
                        <input
                          type="number"
                          min="0.5"
                          step="0.5"
                          value={count}
                          onChange={(e) =>
                            setSelectedDrinkToConfigure({
                              ...selectedDrinkToConfigure,
                              count: Math.max(0.5, Number(e.target.value) || 1)
                            })
                          }
                          className="w-24 bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-1.5 text-white font-bold"
                        />
                        <span className="text-sky-300 font-semibold">
                          = {finalMl} ml ({estKcal} kcal)
                        </span>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => void saveConfiguredDrink(item, finalMl)}
                      className="w-full py-2.5 bg-sky-400 text-slate-950 font-bold rounded-xl"
                    >
                      Ekle ({finalMl} ml)
                    </button>
                  </div>
                );
              })()}

              <div className="grid grid-cols-3 gap-2">
                {drinkResults.map((d: DrinkCatalogItem) => {
                  const isAdded = addedDrinkId === d.id;
                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() =>
                        setSelectedDrinkToConfigure({
                          item: d,
                          unitName: d.defaultUnitName,
                          count: 1,
                          customMl: String(d.defaultMl)
                        })
                      }
                      className={`p-3 rounded-2xl border flex flex-col items-center justify-center gap-1 text-center transition ${
                        isAdded
                          ? 'bg-sky-500/20 border-sky-400 text-sky-200'
                          : 'bg-zinc-900 border-zinc-800 hover:border-sky-400/60 text-white'
                      }`}
                    >
                      <span className="text-2xl">{isAdded ? '✓' : d.icon}</span>
                      <span className="text-xs font-semibold truncate w-full">{d.name}</span>
                      <span className="text-[10px] text-zinc-400">Ölçü seç</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {mode === 'quick' && (
            <div className="space-y-2.5">
              {autoSavedIds.size > 0 && (
                <div className="flex items-center justify-between gap-2 bg-zinc-900/80 border border-zinc-800 rounded-2xl px-3 py-2 text-[11px]">
                  <button
                    type="button"
                    onClick={() => {
                      if (selectedAutoIds.size === autoSavedIds.size) setSelectedAutoIds(new Set());
                      else setSelectedAutoIds(new Set(autoSavedIds));
                    }}
                    className="text-zinc-300 font-semibold"
                  >
                    Otomatik kayıtlıları seç ({selectedAutoIds.size}/{autoSavedIds.size})
                  </button>
                  {selectedAutoIds.size > 0 && (
                    <button
                      type="button"
                      onClick={async () => {
                        for (const id of selectedAutoIds) await dbService.deleteCustomProduct(id);
                        const rem = Array.from(autoSavedIds).filter((id) => !selectedAutoIds.has(id));
                        localStorage.setItem(AUTO_SAVED_KEY, JSON.stringify(rem));
                        setSelectedAutoIds(new Set());
                        await loadLocalLists();
                        showToast('Seçili otomatik kayıtlar silindi.');
                      }}
                      className="px-2.5 py-1 bg-rose-950 text-rose-300 rounded-lg font-bold"
                    >
                      Toplu Sil
                    </button>
                  )}
                </div>
              )}

              {editingCustomProd && (
                <div className="p-3 bg-zinc-900 border border-emerald-400/60 rounded-2xl space-y-2 text-xs">
                  <div className="font-bold text-emerald-300">Kayıtlı Ürünü Düzenle</div>
                  <input
                    type="text"
                    value={editingCustomProd.name}
                    onChange={(e) => setEditingCustomProd({ ...editingCustomProd, name: e.target.value })}
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-1.5 text-white"
                  />
                  <div className="grid grid-cols-4 gap-1.5">
                    {(['kcal', 'protein', 'carbs', 'fat'] as const).map((k) => (
                      <div key={k}>
                        <label className="text-[10px] text-zinc-400 block">{k}</label>
                        <input
                          type="number"
                          value={editingCustomProd.per100g[k]}
                          onChange={(e) =>
                            setEditingCustomProd({
                              ...editingCustomProd,
                              per100g: { ...editingCustomProd.per100g, [k]: Number(e.target.value) || 0 }
                            })
                          }
                          className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1 text-white text-center"
                        />
                      </div>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingCustomProd(null)}
                      className="flex-1 py-2 bg-zinc-800 rounded-xl"
                    >
                      Vazgeç
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await dbService.saveCustomProduct(editingCustomProd);
                        setEditingCustomProd(null);
                        await loadLocalLists();
                        showToast('Kayıtlı ürün güncellendi.');
                      }}
                      className="flex-1 py-2 bg-emerald-400 text-black font-bold rounded-xl"
                    >
                      Kaydet
                    </button>
                  </div>
                </div>
              )}

              {customProducts.map((cp) => {
                const isAuto = autoSavedIds.has(cp.id);
                return (
                  <div
                    key={cp.id}
                    className="p-3 bg-zinc-900 border border-zinc-800 rounded-2xl flex justify-between items-center gap-2"
                  >
                    {isAuto && (
                      <input
                        type="checkbox"
                        checked={selectedAutoIds.has(cp.id)}
                        onChange={(e) => {
                          const next = new Set(selectedAutoIds);
                          if (e.target.checked) next.add(cp.id);
                          else next.delete(cp.id);
                          setSelectedAutoIds(next);
                        }}
                        className="accent-rose-400"
                      />
                    )}
                    <button
                      type="button"
                      onClick={() => setActiveEditor(buildBasketItemFromRaw(cp))}
                      className="flex-1 text-left min-w-0"
                    >
                      <div className="text-sm font-semibold text-white truncate">
                        {cleanFoodName(cp.name)} {isAuto && <span className="text-[10px] text-zinc-400">(oto)</span>}
                      </div>
                      <div className="text-[11px] text-zinc-400">100g: {cp.per100g.kcal} kcal</div>
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => setEditingCustomProd(cp)}
                        className="px-2 py-1 bg-zinc-800 text-emerald-300 rounded-lg text-[11px] font-semibold"
                      >
                        Düzenle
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
                  </div>
                );
              })}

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
                        className="px-2 py-1 bg-zinc-800 text-emerald-300 font-semibold rounded-lg flex items-center gap-1"
                      >
                        <Edit3 className="w-3.5 h-3.5" /> Düzenle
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
                  <div className="text-left min-w-0 flex-1">
                    <div className="font-semibold text-white truncate">{b.name}</div>
                    <div className="text-zinc-400">
                      {formatPortion(b.quantity, b.unitName, b.grams, b.isLiquid)} • {b.kcal} kcal
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveEditor(b);
                        setBasketOpen(false);
                      }}
                      className="px-2 py-1 bg-zinc-800 text-emerald-300 font-semibold rounded-lg"
                    >
                      Düzenle
                    </button>
                    <button
                      type="button"
                      onClick={() => setBasket((p) => p.filter((x) => x.id !== b.id))}
                      className="text-rose-400 p-1"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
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