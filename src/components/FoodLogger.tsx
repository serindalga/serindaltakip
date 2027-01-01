import React, { useState, useEffect, useRef } from 'react';
import {
  Search,
  Sparkles,
  Camera,
  Mic,
  Square,
  Bookmark,
  ChevronLeft,
  ChevronDown,
  ChevronRight,
  Loader2,
  Trash2,
  StopCircle,
  ShoppingBag,
  Check,
  X,
  Tag,
  Plus,
  Globe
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
  isReadyToDrink?: boolean;
  volumeMl?: number;
  basePer100g: { kcal: number | null; protein: number | null; carbs: number | null; fat: number | null };
  macroEstimated?: boolean;
  macroSource?: string;
  isProteinProductFlow?: boolean;
  isProteinCoffeeFlow?: boolean;
  coffeeBaseKind?: 'water' | 'milk' | 'coffee';
  coffeeBaseUnit?: 'su bardağı' | 'çay bardağı' | 'fincan' | 'şişe' | 'ml';
  coffeeBaseAmount?: number;
  coffeeBaseKcal?: number;
  coffeeBaseProtein?: number;
  coffeeBaseCarbs?: number;
  coffeeBaseFat?: number;
  scoopGrams?: number;
  scoopGramsEstimated?: boolean;
  liquidChoiceMade?: boolean;
  includeLiquid?: boolean;
  liquidKind?: 'water' | 'milk';
  milkVariant?: string;
  liquidUnit?: 'su bardağı' | 'çay bardağı' | 'şişe' | 'ml';
  liquidAmount?: number;
  liquidKcal?: number;
  liquidProtein?: number;
  liquidCarbs?: number;
  liquidFat?: number;
  cookingState?: 'default' | 'cooked' | 'raw';
  fatPreference?: 'default' | 'oily' | 'lean';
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

interface NumericInputProps {
  value: string;
  onChangeValue: (nextRaw: string, parsed: number | null) => void;
  onCommitBlur?: (nextRaw: string, parsed: number | null) => void;
  placeholder?: string;
  className?: string;
}

const NumericInput: React.FC<NumericInputProps> = ({
  value,
  onChangeValue,
  onCommitBlur,
  placeholder,
  className
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);

  const placeCaretAtEnd = () => {
    const el = inputRef.current;
    if (!el) return;
    const len = el.value.length;
    requestAnimationFrame(() => {
      try {
        el.setSelectionRange(len, len);
      } catch {}
    });
  };

  return (
    <input
      ref={inputRef}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      placeholder={placeholder}
      value={value}
      onFocus={placeCaretAtEnd}
      onClick={placeCaretAtEnd}
      onChange={(e) => {
        const normalized = e.target.value.replace(',', '.');
        if (normalized !== '' && !/^\d*\.?\d*$/.test(normalized)) return;
        const parsed = normalized === '' || normalized === '.' ? null : Number(normalized);
        onChangeValue(normalized, parsed !== null && Number.isFinite(parsed) ? parsed : null);
      }}
      onBlur={() => {
        const parsed = value === '' || value === '.' ? null : Number(value);
        onCommitBlur?.(value, parsed !== null && Number.isFinite(parsed) ? parsed : null);
      }}
      className={className}
    />
  );
};

const DEFAULT_UNITS: PortionUnit[] = [
  { name: 'porsiyon', gramsOrMl: 100 },
  { name: 'gram', gramsOrMl: 1 },
  { name: 'adet', gramsOrMl: 50 }
];

const DRINK_UNITS: PortionUnit[] = [
  { name: 'su bardağı', gramsOrMl: 200 },
  { name: 'çay bardağı', gramsOrMl: 100 },
  { name: 'fincan', gramsOrMl: 70 },
  { name: 'şişe', gramsOrMl: 500 },
  { name: 'shot', gramsOrMl: 30 },
  { name: 'kutu', gramsOrMl: 330 },
  { name: 'büyük şişe', gramsOrMl: 1000 },
  { name: 'ml', gramsOrMl: 1 }
];

// Proteinocean Protein Coffee (Caramel Macchiato referansı): 1 ölçek = 25g, 100g = 302 kcal, 66.1g protein
// Diğer makrolar/aromalar Google Search doğrulanamadığı için tahmini işaretlenir.
const PROTEINOCEAN_COFFEE_PER_100 = { kcal: 302, protein: 66.1, carbs: 8.5, fat: 0.6 };
const HIQ_WHEY_PER_100 = { kcal: 390, protein: 76.0, carbs: 6.5, fat: 6.0 };
const HIQ_PUDDING_PER_100 = { kcal: 365, protein: 68.0, carbs: 11.0, fat: 4.5 };

const DRINK_CATALOG = [
  { id: 'd_su', name: 'Su', icon: '💧', ml: 200, brand: '', readyToDrink: true, per100: { kcal: 0, protein: 0, carbs: 0, fat: 0 } },
  { id: 'd_maden', name: 'Maden Suyu', icon: '🫧', ml: 200, brand: '', readyToDrink: true, per100: { kcal: 0, protein: 0, carbs: 0, fat: 0 } },
  { id: 'd_kola', name: 'Kola', icon: '🥤', ml: 330, brand: '', readyToDrink: true, per100: { kcal: 42, protein: 0, carbs: 10.6, fat: 0 } },
  { id: 'd_sut', name: 'Süt', icon: '🥛', ml: 200, brand: '', readyToDrink: true, per100: { kcal: 47, protein: 3.3, carbs: 4.8, fat: 1.5 } },
  { id: 'd_meyve_suyu', name: 'Meyve Suyu', icon: '🍊', ml: 200, brand: '', readyToDrink: true, per100: { kcal: 45, protein: 0.5, carbs: 10.4, fat: 0.1 } },
  { id: 'd_cay', name: 'Çay', icon: '🫖', ml: 100, brand: '', readyToDrink: true, per100: { kcal: 1, protein: 0, carbs: 0.2, fat: 0 } },
  { id: 'd_kahve', name: 'Kahve', icon: '☕', ml: 200, brand: '', readyToDrink: true, per100: { kcal: 2, protein: 0.1, carbs: 0, fat: 0 } },
  { id: 'd_protein_kahve', name: 'Protein Kahve (Caramel Macchiato)', icon: '☕', ml: 25, brand: 'Proteinocean', readyToDrink: false, per100: PROTEINOCEAN_COFFEE_PER_100 },
  { id: 'd_ayran', name: 'Ayran', icon: '🥛', ml: 200, brand: '', readyToDrink: true, per100: { kcal: 37, protein: 2.0, carbs: 2.8, fat: 1.9 } },
  { id: 'd_kefir', name: 'Kefir', icon: '🥛', ml: 200, brand: '', readyToDrink: true, per100: { kcal: 52, protein: 3.2, carbs: 4.5, fat: 2.5 } },
  { id: 'd_shake', name: 'Protein Shake', icon: '🏋️', ml: 30, brand: 'HIQ', readyToDrink: false, per100: HIQ_WHEY_PER_100 }
];

type MilkPresetKey = 'whole' | 'semi_skimmed' | 'skim' | 'lactose_free' | 'almond' | 'oat' | 'soy';

// USDA / etiket bazlı süt referansları (100 ml)
const MILK_OPTIONS: Record<string, { label: string; presetKey: MilkPresetKey; per100ml: { kcal: number; protein: number; carbs: number; fat: number } }> = {
  whole: { label: 'Tam yağlı', presetKey: 'whole', per100ml: { kcal: 61, protein: 3.2, carbs: 4.8, fat: 3.3 } },
  semi: { label: 'Yarım yağlı', presetKey: 'semi_skimmed', per100ml: { kcal: 47, protein: 3.3, carbs: 4.8, fat: 1.5 } },
  skim: { label: 'Yağsız', presetKey: 'skim', per100ml: { kcal: 34, protein: 3.4, carbs: 5.0, fat: 0.1 } },
  lactose_free: { label: 'Laktozsuz', presetKey: 'lactose_free', per100ml: { kcal: 47, protein: 3.3, carbs: 4.8, fat: 1.5 } },
  almond: { label: 'Badem', presetKey: 'almond', per100ml: { kcal: 17, protein: 0.6, carbs: 0.6, fat: 1.4 } },
  oat: { label: 'Yulaf', presetKey: 'oat', per100ml: { kcal: 45, protein: 1.0, carbs: 6.7, fat: 1.5 } },
  soy: { label: 'Soya', presetKey: 'soy', per100ml: { kcal: 44, protein: 3.3, carbs: 1.0, fat: 2.5 } }
};

const OIL_OPTIONS: Record<'liquid' | 'solid', { variants: string[]; units: { name: string; grams: number }[]; kcalPer100g: number }> = {
  liquid: {
    variants: ['Zeytinyağı', 'Ayçiçek yağı', 'Kanola yağı'],
    units: [
      { name: 'yemek kaşığı', grams: 12 },
      { name: 'çay kaşığı', grams: 4 },
      { name: 'ml', grams: 1 }
    ],
    kcalPer100g: 884
  },
  solid: {
    variants: ['Tereyağı'],
    units: [
      { name: 'gram', grams: 1 },
      { name: 'yemek kaşığı', grams: 14 },
      { name: 'tatlı kaşığı', grams: 7 }
    ],
    kcalPer100g: 717
  }
};

const SCOOP_CACHE_KEY = 'makrotakip_scoop_grams_v3';
const DEFAULT_MEALS = ['Öğün 1', 'Öğün 2', 'Öğün 3', 'Öğün 4', 'Öğün 5'];

function normalizeSource(raw: unknown): DataSourceType {
  const allowed: DataSourceType[] = ['Veritabanı', 'AI Tahmini', 'Etiket'];
  if (typeof raw === 'string' && (allowed as string[]).includes(raw)) return raw as DataSourceType;
  return 'Veritabanı';
}

function isCreamOfRice(name: string): boolean {
  const n = normalizeSearchText(name || '');
  return n.includes('cream of rice') || n.includes('rice of cream') || n.includes('pirinc kremasi');
}

function isOats(name: string): boolean {
  const n = normalizeSearchText(name || '');
  return n.includes('yulaf') || n.includes('oat') || n.includes('porridge');
}

function isProteinPudding(name: string): boolean {
  const n = normalizeSearchText(name || '');
  return n.includes('proteinli puding') || n.includes('protein puding') || n.includes('puding');
}

function isProteinCoffee(name: string): boolean {
  const n = normalizeSearchText(name || '');
  return n.includes('protein kahve') || n.includes('protein coffee') || n.includes('iced protein coffee');
}

function isProteinShake(name: string): boolean {
  const n = normalizeSearchText(name || '');
  return n.includes('protein shake') || n === 'shake' || n.includes('whey shake');
}

function isLiquidPreparedProduct(name: string, isLiquid?: boolean): boolean {
  if (isLiquid) {
    return isProteinCoffee(name) || isProteinShake(name) || normalizeSearchText(name).includes('protein tozu');
  }
  const n = normalizeSearchText(name || '');
  return (
    n.includes('protein tozu') ||
    n.includes('whey') ||
    n.includes('high pro') ||
    n.includes('casein') ||
    n.includes('kazein') ||
    isProteinCoffee(name) ||
    isProteinShake(name) ||
    isProteinPudding(name) ||
    isCreamOfRice(name) ||
    isOats(name)
  );
}

function unitToMl(unit: string | undefined, amount: number): number {
  const amt = Math.max(0, amount);
  if (unit === 'su bardağı') return amt * 200;
  if (unit === 'çay bardağı') return amt * 100;
  if (unit === 'fincan') return amt * 70;
  if (unit === 'şişe') return amt * 500;
  return amt;
}

function computeMilkFromRef(variantKey: string | undefined, ml: number) {
  const opt = MILK_OPTIONS[variantKey || 'whole'] || MILK_OPTIONS.whole;
  const ratio = ml / 100;
  const apiCalc = computeMilkMacros as unknown as ((k: string, v: number) => { kcal: number; protein: number; carbs: number; fat: number }) | undefined;
  if (typeof apiCalc === 'function' && variantKey === 'lactose_free') {
    const res = apiCalc(opt.presetKey, ml);
    if (res && typeof res.kcal === 'number') return res;
  }
  return {
    kcal: Math.round(opt.per100ml.kcal * ratio),
    protein: Number((opt.per100ml.protein * ratio).toFixed(1)),
    carbs: Number((opt.per100ml.carbs * ratio).toFixed(1)),
    fat: Number((opt.per100ml.fat * ratio).toFixed(1))
  };
}

function resolveBrandBenchmark(name: string, kind: EntryKind, rawBrand?: string) {
  const trimmed = (rawBrand || '').trim();
  if (isProteinCoffee(name)) {
    return {
      brand: trimmed || 'Proteinocean',
      per100: PROTEINOCEAN_COFFEE_PER_100,
      estimated: true,
      sourceNote: 'Referans: 100g=302 kcal, 66.1g protein (diğer makrolar/aromalar tahmini)'
    };
  }
  if (isProteinPudding(name)) {
    return { brand: trimmed || 'HIQ', per100: HIQ_PUDDING_PER_100, estimated: false, sourceNote: 'HIQ referans' };
  }
  if (isLiquidPreparedProduct(name, kind === 'drink') && !isOats(name) && !isCreamOfRice(name)) {
    return { brand: trimmed || 'HIQ', per100: HIQ_WHEY_PER_100, estimated: false, sourceNote: 'HIQ referans' };
  }
  return { brand: trimmed, per100: null, estimated: false, sourceNote: '' };
}

function getCachedScoopData(name: string): {
  grams?: number;
  per100?: { kcal: number; protein: number; carbs: number; fat: number };
  brand?: string;
  estimated?: boolean;
  sourceNote?: string;
} | null {
  try {
    localStorage.removeItem('makrotakip_scoop_grams_v1');
    localStorage.removeItem('makrotakip_scoop_grams_v2');
    const map = JSON.parse(localStorage.getItem(SCOOP_CACHE_KEY) || '{}');
    const key = normalizeSearchText(name);
    if (isProteinCoffee(name)) {
      const existing = map[key];
      if (existing && existing.grams === 30) {
        delete map[key];
        localStorage.setItem(SCOOP_CACHE_KEY, JSON.stringify(map));
        return null;
      }
    }
    return map[key] || null;
  } catch {
    return null;
  }
}

function saveCachedScoopData(
  name: string,
  data: {
    grams: number;
    per100?: { kcal: number; protein: number; carbs: number; fat: number };
    brand?: string;
    estimated?: boolean;
    sourceNote?: string;
  }
) {
  try {
    const map = JSON.parse(localStorage.getItem(SCOOP_CACHE_KEY) || '{}');
    map[normalizeSearchText(name)] = data;
    localStorage.setItem(SCOOP_CACHE_KEY, JSON.stringify(map));
  } catch {}
}

function resolveScoopGrams(name: string, explicit?: number): { grams: number; estimated: boolean } {
  if (explicit && explicit > 0) {
    saveCachedScoopData(name, { grams: explicit });
    return { grams: explicit, estimated: false };
  }
  const cached = getCachedScoopData(name);
  if (cached && cached.grams && cached.grams > 0) {
    return { grams: cached.grams, estimated: Boolean(cached.estimated) };
  }
  if (isProteinCoffee(name)) return { grams: 25, estimated: false };
  if (isCreamOfRice(name)) return { grams: 50, estimated: true };
  if (isOats(name)) return { grams: 40, estimated: true };
  return { grams: 30, estimated: true };
}

function computeLiquidAdd(item: BasketItem): { ml: number; kcal: number; protein: number; carbs: number; fat: number } {
  if (!item.includeLiquid) return { ml: 0, kcal: 0, protein: 0, carbs: 0, fat: 0 };
  const ml = unitToMl(item.liquidUnit, item.liquidAmount ?? 0);
  if (item.liquidKind === 'water' || ml <= 0) return { ml, kcal: 0, protein: 0, carbs: 0, fat: 0 };
  const m = computeMilkFromRef(item.milkVariant, ml);
  return { ml, kcal: m.kcal, protein: m.protein, carbs: m.carbs, fat: m.fat };
}

function computeCoffeeBaseAdd(item: BasketItem): { ml: number; kcal: number; protein: number; carbs: number; fat: number } {
  if (!item.isProteinCoffeeFlow) return { ml: 0, kcal: 0, protein: 0, carbs: 0, fat: 0 };
  const ml = unitToMl(item.coffeeBaseUnit, item.coffeeBaseAmount ?? 0);
  const kind = item.coffeeBaseKind || 'milk';
  if (kind === 'water' || ml <= 0) return { ml, kcal: 0, protein: 0, carbs: 0, fat: 0 };
  if (kind === 'coffee') {
    const ratio = ml / 100;
    return { ml, kcal: Math.round(1 * ratio), protein: Number((0.1 * ratio).toFixed(1)), carbs: 0, fat: 0 };
  }
  const m = computeMilkFromRef(item.milkVariant, ml);
  return { ml, kcal: m.kcal, protein: m.protein, carbs: m.carbs, fat: m.fat };
}

function computeOilAdd(item: BasketItem): { grams: number; kcal: number } {
  if (!item.includeOil) return { grams: 0, kcal: 0 };
  const kind: 'liquid' | 'solid' = item.oilKind || 'liquid';
  const cfg = OIL_OPTIONS[kind];
  const u = cfg.units.find((x) => x.name === item.oilUnit) || cfg.units[0];
  const amt = Math.max(0, item.oilAmount || 0);
  const grams = amt * u.grams;
  return { grams, kcal: Math.round((cfg.kcalPer100g * grams) / 100) };
}

export function computeBasketItem(item: BasketItem): BasketItem {
  const isPowderFlow = Boolean(item.isProteinProductFlow || item.isProteinCoffeeFlow);
  const defaultScoop = isProteinCoffee(item.name) ? 25 : isCreamOfRice(item.name) ? 50 : isOats(item.name) ? 40 : 30;
  const scoopG = Math.max(1, item.scoopGrams || defaultScoop);

  const units: PortionUnit[] = isPowderFlow
    ? [
        { name: '1 ölçek', gramsOrMl: scoopG },
        { name: '2 ölçek', gramsOrMl: scoopG * 2 },
        { name: 'gram', gramsOrMl: 1 }
      ]
    : item.units && item.units.length > 0
    ? item.units
    : item.entryKind === 'drink'
    ? DRINK_UNITS
    : DEFAULT_UNITS;

  const unitObj: PortionUnit = units.find((u: PortionUnit) => u.name === item.unitName) || units[0];
  const rawQty = Number(item.quantity);
  const qty = Number.isFinite(rawQty) && rawQty >= 0 ? rawQty : 0;

  let total = Math.round(qty * Math.max(1, unitObj.gramsOrMl) * 10) / 10;
  if (isPowderFlow) {
    if (unitObj.name === '1 ölçek') total = Math.round(qty * scoopG * 10) / 10;
    else if (unitObj.name === '2 ölçek') total = Math.round(qty * scoopG * 2 * 10) / 10;
    else if (unitObj.name === 'gram') total = Math.max(0, qty);
  }

  let factor = 1;
  if (!isPowderFlow) {
    if (item.cookingState === 'cooked') factor = 0.85;
    else if (item.cookingState === 'raw') factor = 1.15;
    if (item.fatPreference === 'oily') factor *= 1.18;
    else if (item.fatPreference === 'lean') factor *= 0.88;
  }

  const ratio = total / 100;
  const baseKcal = (item.basePer100g.kcal ?? 0) * ratio * factor;
  const basePro = (item.basePer100g.protein ?? 0) * ratio;
  const baseCarb = (item.basePer100g.carbs ?? 0) * ratio * factor;
  const baseFat = (item.basePer100g.fat ?? 0) * ratio * factor;

  const liq = item.includeLiquid ? computeLiquidAdd(item) : { ml: 0, kcal: 0, protein: 0, carbs: 0, fat: 0 };
  const coffeeBase = item.isProteinCoffeeFlow ? computeCoffeeBaseAdd(item) : { ml: 0, kcal: 0, protein: 0, carbs: 0, fat: 0 };
  const oil = computeOilAdd(item);

  const extraKcal = liq.kcal + coffeeBase.kcal + oil.kcal;
  const extraPro = liq.protein + coffeeBase.protein;
  const extraCarb = liq.carbs + coffeeBase.carbs;
  const extraFat = liq.fat + coffeeBase.fat + oil.grams;

  const resolvedVolumeMl =
    item.entryKind === 'drink'
      ? item.isProteinCoffeeFlow
        ? coffeeBase.ml
        : item.includeLiquid
        ? liq.ml
        : total
      : undefined;

  return {
    ...item,
    units,
    unitName: unitObj.name,
    quantity: qty,
    grams: total,
    volumeMl: resolvedVolumeMl,
    liquidKcal: Math.round(liq.kcal),
    liquidProtein: Number(liq.protein.toFixed(1)),
    liquidCarbs: Number(liq.carbs.toFixed(1)),
    liquidFat: Number(liq.fat.toFixed(1)),
    coffeeBaseKcal: Math.round(coffeeBase.kcal),
    coffeeBaseProtein: Number(coffeeBase.protein.toFixed(1)),
    coffeeBaseCarbs: Number(coffeeBase.carbs.toFixed(1)),
    coffeeBaseFat: Number(coffeeBase.fat.toFixed(1)),
    oilKcal: oil.kcal,
    kcal: Math.round(baseKcal + extraKcal),
    protein: Number((basePro + extraPro).toFixed(1)),
    carbs: Number((baseCarb + extraCarb).toFixed(1)),
    fat: Number((baseFat + extraFat).toFixed(1))
  };
}

export function buildBasketItemFromRaw(raw: any, forcedKind?: EntryKind): BasketItem {
  const kind: EntryKind = forcedKind || (raw.entryKind as EntryKind) || (raw.isLiquid ? 'drink' : 'food');
  const cName = cleanFoodName(raw.name);
  const isCoffee = isProteinCoffee(cName);
  const isReadyDrink = Boolean(raw.readyToDrink) || (kind === 'drink' && !isCoffee && !isProteinShake(cName) && !normalizeSearchText(cName).includes('protein tozu'));
  const isPrepared = !isReadyDrink && isLiquidPreparedProduct(cName, kind === 'drink');
  const isProtein = !isCoffee && isPrepared && !isOats(cName) && !isCreamOfRice(cName);
  const isPowderFlow = isCoffee || isProtein;

  const cachedScoop = getCachedScoopData(cName);
  const scoop = resolveScoopGrams(cName, Number(raw.scoopGrams) || cachedScoop?.grams || undefined);
  const g = Math.max(1, Number(raw.volumeMl || raw.grams) || (isPowderFlow ? scoop.grams : kind === 'drink' ? 200 : 100));

  const resolvedUnits = resolveFoodPortions({ name: cName, servingGrams: g, isLiquid: false }).units as PortionUnit[] | undefined;
  const units: PortionUnit[] = isPowderFlow
    ? [
        { name: '1 ölçek', gramsOrMl: scoop.grams },
        { name: '2 ölçek', gramsOrMl: scoop.grams * 2 },
        { name: 'gram', gramsOrMl: 1 }
      ]
    : kind === 'drink'
    ? DRINK_UNITS
    : Array.isArray(raw.units) && raw.units.length > 0
    ? (raw.units as PortionUnit[])
    : resolvedUnits && resolvedUnits.length > 0
    ? resolvedUnits
    : DEFAULT_UNITS;

  const benchmark = resolveBrandBenchmark(cName, kind, raw.brand || cachedScoop?.brand);
  const per100 =
    cachedScoop?.per100 ||
    benchmark.per100 ||
    raw.per100g || {
      kcal: Math.round(((Number(raw.kcal) || 0) / g) * 100),
      protein: Number((((Number(raw.protein) || 0) / g) * 100).toFixed(1)),
      carbs: Number((((Number(raw.carbs) || 0) / g) * 100).toFixed(1)),
      fat: Number((((Number(raw.fat) || 0) / g) * 100).toFixed(1))
    };

  const defaultUnit: PortionUnit = isPowderFlow
    ? units[0]
    : kind === 'drink'
    ? units.find((u: PortionUnit) => u.name === 'su bardağı') || units[0]
    : units.find((u: PortionUnit) => u.name === 'porsiyon') || units[0];

  return computeBasketItem({
    id: crypto.randomUUID(),
    name: cName,
    brand: benchmark.brand,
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
    isReadyToDrink: isReadyDrink,
    basePer100g: per100,
    macroEstimated: cachedScoop?.estimated ?? benchmark.estimated,
    macroSource: cachedScoop?.sourceNote || benchmark.sourceNote,
    isProteinProductFlow: isProtein,
    isProteinCoffeeFlow: isCoffee,
    coffeeBaseKind: 'milk',
    coffeeBaseUnit: 'ml',
    coffeeBaseAmount: 200,
    scoopGrams: scoop.grams,
    scoopGramsEstimated: scoop.estimated,
    liquidChoiceMade: isProtein,
    includeLiquid: isProtein,
    liquidKind: 'milk',
    milkVariant: 'lactose_free',
    liquidUnit: 'ml',
    liquidAmount: 200,
    cookingState: 'default',
    fatPreference: 'default',
    includeOil: false,
    oilKind: 'liquid',
    oilVariant: 'Zeytinyağı',
    oilUnit: 'yemek kaşığı',
    oilAmount: 1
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
  const [drinkSearchResults, setDrinkSearchResults] = useState<any[]>([]);

  const [savedProducts, setSavedProducts] = useState<any[]>([]);
  const [savedMeals, setSavedMeals] = useState<any[]>([]);
  const [expandedMealId, setExpandedMealId] = useState<string | null>(null);
  const [templateDrafts, setTemplateDrafts] = useState<Record<string, BasketItem[]>>({});
  const [newProductName, setNewProductName] = useState('');
  const [newProductKcal, setNewProductKcal] = useState('');
  const [newProductPro, setNewProductPro] = useState('');
  const [newProductCarb, setNewProductCarb] = useState('');
  const [newProductFat, setNewProductFat] = useState('');
  const [newMealName, setNewMealName] = useState('');

  const [activeEditor, setActiveEditor] = useState<BasketItem | null>(null);
  const [qtyInput, setQtyInput] = useState('1');
  const [coffeeAmountInput, setCoffeeAmountInput] = useState('200');
  const [liquidAmountInput, setLiquidAmountInput] = useState('200');
  const [oilAmountInput, setOilAmountInput] = useState('1');

  const [labelPreview, setLabelPreview] = useState<BasketItem | null>(null);
  const [basket, setBasket] = useState<BasketItem[]>([]);
  const [basketOpen, setBasketOpen] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);

  const [loading, setLoading] = useState(false);
  const [scoopFetching, setScoopFetching] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [recording, setRecording] = useState(false);

  const seqRef = useRef(0);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const labelInputRef = useRef<HTMLInputElement | null>(null);
  const speechRef = useRef<any>(null);

  useEffect(() => {
    void loadLocalLists();
    return () => {
      cancelActiveAiRequest();
      speechRef.current?.stop?.();
    };
  }, []);

  function showToast(msg: string) {
    setToast(msg);
    window.setTimeout(() => setToast(''), 1800);
  }

  async function loadLocalLists() {
    const dbAny = dbService as any;
    const [prods, meals] = await Promise.all([
      dbAny.getCustomProducts ? dbAny.getCustomProducts() : Promise.resolve([]),
      dbAny.getSavedMeals ? dbAny.getSavedMeals() : Promise.resolve([])
    ]);
    const updatedProds = (prods || []).map((p: any) => {
      if (isProteinCoffee(p.name) && (p.servingSizeGrams === 30 || p.per100g?.kcal !== PROTEINOCEAN_COFFEE_PER_100.kcal)) {
        return {
          ...p,
          brand: 'Proteinocean',
          servingSizeGrams: 25,
          per100g: PROTEINOCEAN_COFFEE_PER_100
        };
      }
      return p;
    });
    setSavedProducts(updatedProds);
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
    setLabelPreview(null);
    setBasketOpen(true);
    showToast(`✓ "${computed.name}" ekleneceklerde.`);
  }

  async function fetchOnlineScoopAndMacros(target: BasketItem) {
    setScoopFetching(true);
    setError('');
    try {
      const brandLabel = target.brand || (isProteinCoffee(target.name) ? 'Proteinocean' : 'HIQ');
      const res = await callAiApi(
        {
          action: 'analyze_food',
          text: `${brandLabel} ${target.name} besin değerleri ve 1 ölçek kaç gram?`,
          useGoogleSearch: true
        } as any,
        { timeoutMs: 20000, maxRetries: 0 }
      );
      const first = Array.isArray(res.items) ? res.items[0] : null;
      if (first && Number(first.grams) > 0 && Number(first.kcal) > 0) {
        const scoopG = isProteinCoffee(target.name) ? 25 : Math.round(Number(first.grams) * 10) / 10;
        const per100 = isProteinCoffee(target.name)
          ? PROTEINOCEAN_COFFEE_PER_100
          : {
              kcal: Math.round((Number(first.kcal) / Number(first.grams)) * 100),
              protein: Number((((Number(first.protein) || 0) / Number(first.grams)) * 100).toFixed(1)),
              carbs: Number((((Number(first.carbs) || 0) / Number(first.grams)) * 100).toFixed(1)),
              fat: Number((((Number(first.fat) || 0) / Number(first.grams)) * 100).toFixed(1))
            };
        saveCachedScoopData(target.name, { grams: scoopG, per100, brand: brandLabel, estimated: isProteinCoffee(target.name) });
        setActiveEditor((prev) => {
          if (!prev) return prev;
          return computeBasketItem({
            ...prev,
            brand: brandLabel,
            scoopGrams: scoopG,
            scoopGramsEstimated: false,
            basePer100g: per100,
            source: 'AI Tahmini'
          });
        });
        showToast(`✓ ${brandLabel} 1 ölçek = ${scoopG}g olarak güncellendi.`);
      }
    } catch (err: any) {
      setError(err?.message || 'Sorgu başarısız.');
    } finally {
      setScoopFetching(false);
    }
  }

  function openEditorWithAutoFetch(item: BasketItem) {
    setActiveEditor(item);
    setQtyInput(String(item.quantity));
    setCoffeeAmountInput(String(item.coffeeBaseAmount ?? 200));
    setLiquidAmountInput(String(item.liquidAmount ?? 200));
    setOilAmountInput(String(item.oilAmount ?? 1));
    if ((item.isProteinProductFlow || item.isProteinCoffeeFlow) && item.scoopGramsEstimated) {
      void fetchOnlineScoopAndMacros(item);
    }
  }

  async function runAiSearch(media?: { base64: string; mimeType: string } | null, overrideQuery?: string, forcedKind?: EntryKind) {
    const kindToUse = forcedKind || entryKind;
    const q = (overrideQuery ?? searchQuery).trim();
    const seq = ++seqRef.current;
    const signal = startPhotoAnalysisSignal();
    setLoading(true);
    setError('');
    try {
      const res = await callAiApi(
        {
          action: 'analyze_food',
          text: q ? `Tek ürün kartı olarak tahmin et (tarif yazma): ${q}` : undefined,
          mediaBase64: media?.base64,
          mimeType: media?.mimeType,
          useGoogleSearch: true
        } as any,
        { signal, timeoutMs: 20000, maxRetries: 0 }
      );
      if (seq !== seqRef.current) return;
      const list = Array.isArray(res.items) ? res.items.slice(0, 1) : [];
      const cards: BasketItem[] = list.map((it: any) =>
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
          kindToUse
        )
      );
      if (kindToUse === 'drink') setDrinkSearchResults(cards);
      else setAiCards(cards);
    } catch (err: any) {
      if (seq === seqRef.current) setError(err?.message || 'AI araması başarısız.');
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }

  async function handleDrinkSearch(e?: React.FormEvent) {
    if (e) e.preventDefault();
    const q = drinkQuery.trim();
    if (q.length < 2) {
      setDrinkSearchResults([]);
      return;
    }
    const localHits = searchOfflineFoods(q).slice(0, 15);
    setLoading(true);
    setError('');
    try {
      const remote = await searchFoodDatabase({ query: q });
      const combined = [...localHits, ...(remote || [])].map((x: any) =>
        buildBasketItemFromRaw({ ...x, name: cleanFoodName(x.name), isLiquid: true }, 'drink')
      );
      if (combined.length > 0) setDrinkSearchResults(combined.slice(0, 20));
      else await runAiSearch(null, q, 'drink');
    } finally {
      setLoading(false);
    }
  }

  async function handleLabelScan(file: File) {
    setLoading(true);
    setError('');
    try {
      const compressed = await compressImageToBase64(file, 900);
      const res = await callAiApi(
        {
          action: 'analyze_food',
          text: 'Besin etiketi fotoğrafından ürün adı, porsiyon/100g kcal, protein, karbonhidrat ve yağ değerlerini oku.',
          mediaBase64: compressed.base64,
          mimeType: compressed.mimeType
        } as any,
        { timeoutMs: 20000, maxRetries: 0 }
      );
      const first = Array.isArray(res.items) ? res.items[0] : null;
      const item = buildBasketItemFromRaw(
        {
          name: first?.name || 'Etiket Ürünü',
          grams: Number(first?.grams) || 100,
          kcal: Number(first?.kcal) || 0,
          protein: Number(first?.protein) || 0,
          carbs: Number(first?.carbs) || 0,
          fat: Number(first?.fat) || 0,
          source: 'Etiket'
        },
        entryKind
      );
      setLabelPreview(item);
    } catch (err: any) {
      setError(err?.message || 'Etiket okunamadı.');
    } finally {
      setLoading(false);
    }
  }

  function toggleVoiceSearch() {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      setError('Sesli arama bu tarayıcıda desteklenmiyor.');
      return;
    }
    if (recording) {
      speechRef.current?.stop?.();
      setRecording(false);
      return;
    }
    const rec = new SR();
    rec.lang = 'tr-TR';
    rec.onresult = (ev: any) => {
      const txt = ev.results?.[0]?.[0]?.transcript || '';
      setSearchQuery(txt);
      void runAiSearch(null, txt);
    };
    rec.onend = () => setRecording(false);
    rec.onerror = () => setRecording(false);
    speechRef.current = rec;
    setRecording(true);
    rec.start();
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
  const dbAny = dbService as any;

  const canShowLiquidToggle = (it: BasketItem) =>
    !it.isReadyToDrink && isLiquidPreparedProduct(it.name, it.entryKind === 'drink');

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
              <span className="flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> İşleniyor...</span>
              <button type="button" onClick={() => { seqRef.current += 1; cancelActiveAiRequest(); setLoading(false); }} className="px-2 py-1 rounded-lg bg-rose-950 text-rose-300">
                <StopCircle className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
          {error && <div className="p-2 bg-red-950/60 border border-red-800 rounded-2xl text-red-200 text-xs">{error}</div>}

          {labelPreview && (
            <div className="space-y-2.5 bg-zinc-900 p-3 rounded-2xl border-2 border-amber-400 text-xs">
              <div className="flex items-center justify-between font-bold text-amber-300">
                <span>Etiket Okuma Onayı</span>
                <button type="button" onClick={() => setLabelPreview(null)}><X className="w-4 h-4" /></button>
              </div>
              <input
                type="text"
                value={labelPreview.name}
                onChange={(e) => setLabelPreview({ ...labelPreview, name: e.target.value })}
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-1.5 text-white"
              />
              <div className="grid grid-cols-4 gap-1.5">
                <NumericInput placeholder="kcal" value={labelPreview.kcal ? String(labelPreview.kcal) : ''} onChangeValue={(_, n) => setLabelPreview({ ...labelPreview, kcal: n ?? 0 })} className="bg-zinc-950 border border-zinc-800 rounded-xl px-2 py-1.5 text-white" />
                <NumericInput placeholder="P" value={labelPreview.protein ? String(labelPreview.protein) : ''} onChangeValue={(_, n) => setLabelPreview({ ...labelPreview, protein: n ?? 0 })} className="bg-zinc-950 border border-zinc-800 rounded-xl px-2 py-1.5 text-white" />
                <NumericInput placeholder="K" value={labelPreview.carbs ? String(labelPreview.carbs) : ''} onChangeValue={(_, n) => setLabelPreview({ ...labelPreview, carbs: n ?? 0 })} className="bg-zinc-950 border border-zinc-800 rounded-xl px-2 py-1.5 text-white" />
                <NumericInput placeholder="Y" value={labelPreview.fat ? String(labelPreview.fat) : ''} onChangeValue={(_, n) => setLabelPreview({ ...labelPreview, fat: n ?? 0 })} className="bg-zinc-950 border border-zinc-800 rounded-xl px-2 py-1.5 text-white" />
              </div>
              <div className="flex gap-2">
                <button type="button" onClick={() => setLabelPreview(null)} className="flex-1 py-2 bg-zinc-800 rounded-xl">İptal</button>
                <button
                  type="button"
                  onClick={async () => {
                    if (dbAny.saveCustomProduct) {
                      await dbAny.saveCustomProduct({
                        id: crypto.randomUUID(),
                        name: labelPreview.name,
                        brand: labelPreview.brand || '',
                        source: 'Etiket',
                        servingSizeGrams: labelPreview.grams || 100,
                        per100g: { kcal: labelPreview.kcal, protein: labelPreview.protein, carbs: labelPreview.carbs, fat: labelPreview.fat },
                        createdAt: Date.now()
                      });
                    }
                    await loadLocalLists();
                    addToBasket(labelPreview);
                  }}
                  className="flex-[2] py-2 bg-amber-400 text-black font-bold rounded-xl"
                >
                  Onayla ve Ekle
                </button>
              </div>
            </div>
          )}

          {activeEditor && (
            <div className="space-y-2.5 bg-zinc-900 p-3 rounded-2xl border-2 border-emerald-400 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="font-bold text-white truncate">
                  {activeEditor.name}
                  {activeEditor.brand && <span className="ml-1.5 text-[10px] text-purple-300">({activeEditor.brand})</span>}
                  {(activeEditor.isProteinProductFlow || activeEditor.isProteinCoffeeFlow) && (
                    <span className="ml-1.5 text-[10px] text-purple-300">
                      • 1 ölçek {activeEditor.scoopGrams}g{activeEditor.scoopGramsEstimated ? ' [tahmini]' : ''}
                    </span>
                  )}
                  {activeEditor.macroEstimated && (
                    <span className="ml-1.5 text-[10px] text-amber-300">[tahmini]</span>
                  )}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {(activeEditor.isProteinProductFlow || activeEditor.isProteinCoffeeFlow) && (
                    <button
                      type="button"
                      disabled={scoopFetching}
                      onClick={() => void fetchOnlineScoopAndMacros(activeEditor)}
                      className="px-2 py-1 rounded-lg bg-purple-950 border border-purple-700 text-purple-200 text-[10px] font-bold flex items-center gap-1"
                    >
                      {scoopFetching ? <Loader2 className="w-3 h-3 animate-spin" /> : <Globe className="w-3 h-3" />}
                      <span>İnternetten Çek</span>
                    </button>
                  )}
                  <button type="button" onClick={() => setActiveEditor(null)}><X className="w-4 h-4 text-zinc-400" /></button>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {activeEditor.units.map((u) => (
                  <button
                    key={u.name}
                    type="button"
                    onClick={() => {
                      const nextQty = u.name === 'gram' || u.name === 'ml' ? 100 : 1;
                      setQtyInput(String(nextQty));
                      setActiveEditor(computeBasketItem({ ...activeEditor, unitName: u.name, quantity: nextQty }));
                    }}
                    className={`px-2.5 py-1 rounded-full font-semibold ${activeEditor.unitName === u.name ? 'bg-emerald-400 text-black font-bold' : 'bg-zinc-950 text-zinc-300'}`}
                  >
                    {u.name}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <NumericInput
                  value={qtyInput}
                  onChangeValue={(raw, parsed) => {
                    setQtyInput(raw);
                    setActiveEditor(computeBasketItem({ ...activeEditor, quantity: parsed ?? 0 }));
                  }}
                  className="w-24 bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-1.5 text-white font-bold"
                />
                <span className="text-zinc-400">
                  {activeEditor.grams}
                  {activeEditor.isProteinProductFlow || activeEditor.isProteinCoffeeFlow ? 'g toz' : activeEditor.entryKind === 'drink' ? 'ml' : 'g'}
                </span>
                <span className="text-emerald-400 font-bold ml-auto">
                  {activeEditor.kcal} kcal • P:{activeEditor.protein}g K:{activeEditor.carbs}g Y:{activeEditor.fat}g
                </span>
              </div>

              {activeEditor.isProteinCoffeeFlow && (
                <div className="space-y-2 bg-zinc-950 p-2.5 rounded-xl border border-amber-500/40">
                  <div className="text-[11px] font-bold text-amber-300">
                    {activeEditor.brand || 'Proteinocean'} Protein Kahve Bazı (1 ölçek = {activeEditor.scoopGrams}g)
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {([['milk', 'Süt'], ['water', 'Su'], ['coffee', 'Kahve']] as const).map(([k, lbl]) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setActiveEditor(computeBasketItem({ ...activeEditor, coffeeBaseKind: k }))}
                        className={`py-1.5 rounded-lg font-bold ${activeEditor.coffeeBaseKind === k ? 'bg-amber-400 text-black' : 'bg-zinc-900 text-zinc-300'}`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                  {activeEditor.coffeeBaseKind === 'milk' && (
                    <div className="flex flex-wrap gap-1">
                      {Object.entries(MILK_OPTIONS).map(([k, v]) => (
                        <button
                          key={k}
                          type="button"
                          onClick={() => setActiveEditor(computeBasketItem({ ...activeEditor, milkVariant: k }))}
                          className={`px-2 py-1 rounded-full text-[11px] ${activeEditor.milkVariant === k ? 'bg-sky-400 text-slate-950 font-bold' : 'bg-zinc-900 text-zinc-300'}`}
                        >
                          {v.label}
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="flex items-center gap-2">
                    <select
                      value={activeEditor.coffeeBaseUnit || 'ml'}
                      onChange={(e) => {
                        const u = e.target.value as any;
                        const defAmt = u === 'ml' ? 200 : 1;
                        setCoffeeAmountInput(String(defAmt));
                        setActiveEditor(computeBasketItem({ ...activeEditor, coffeeBaseUnit: u, coffeeBaseAmount: defAmt }));
                      }}
                      className="bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1 text-white"
                    >
                      <option value="ml">ml</option>
                      <option value="su bardağı">su bardağı (200 ml)</option>
                      <option value="çay bardağı">çay bardağı (100 ml)</option>
                      <option value="fincan">fincan (70 ml)</option>
                      <option value="şişe">şişe (500 ml)</option>
                    </select>
                    <NumericInput
                      value={coffeeAmountInput}
                      onChangeValue={(raw, parsed) => {
                        setCoffeeAmountInput(raw);
                        setActiveEditor(computeBasketItem({ ...activeEditor, coffeeBaseAmount: parsed ?? 0 }));
                      }}
                      className="w-20 bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1 text-white"
                    />
                    <span className="text-amber-300 text-[11px]">
                      Toz: {Math.max(0, activeEditor.kcal - (activeEditor.coffeeBaseKcal || 0))} kcal + Baz: {activeEditor.coffeeBaseKcal || 0} kcal
                    </span>
                  </div>
                </div>
              )}

              {activeEditor.entryKind !== 'drink' && !activeEditor.isProteinCoffeeFlow && (
                <div className="space-y-2 bg-zinc-950 p-2.5 rounded-xl border border-zinc-800">
                  {!activeEditor.isProteinProductFlow && (
                    <div className="flex flex-wrap gap-1">
                      {([['default', 'Standart'], ['cooked', 'Pişmiş'], ['raw', 'Çiğ']] as const).map(([k, lbl]) => (
                        <button
                          key={k}
                          type="button"
                          onClick={() => setActiveEditor(computeBasketItem({ ...activeEditor, cookingState: k }))}
                          className={`px-2 py-1 rounded-full text-[11px] ${activeEditor.cookingState === k ? 'bg-zinc-700 text-white font-bold' : 'bg-zinc-900 text-zinc-400'}`}
                        >
                          {lbl}
                        </button>
                      ))}
                      {([['default', 'Yağ seçimi'], ['oily', 'Yağlı'], ['lean', 'Yağsız']] as const).map(([k, lbl]) => (
                        <button
                          key={k}
                          type="button"
                          onClick={() => setActiveEditor(computeBasketItem({ ...activeEditor, fatPreference: k }))}
                          className={`px-2 py-1 rounded-full text-[11px] ${activeEditor.fatPreference === k ? 'bg-pink-500/30 text-pink-300 font-bold' : 'bg-zinc-900 text-zinc-400'}`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="flex items-center gap-3 text-[11px]">
                    <label className="flex items-center justify-between gap-1.5 text-pink-300 flex-1">
                      <span>Yağ ekle</span>
                      <input
                        type="checkbox"
                        checked={Boolean(activeEditor.includeOil)}
                        onChange={(e) => setActiveEditor(computeBasketItem({ ...activeEditor, includeOil: e.target.checked }))}
                        className="accent-pink-500"
                      />
                    </label>
                    {canShowLiquidToggle(activeEditor) && (
                      <label className="flex items-center justify-between gap-1.5 text-sky-300 flex-1">
                        <span>Su/Süt ekle</span>
                        <input
                          type="checkbox"
                          checked={Boolean(activeEditor.includeLiquid)}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setActiveEditor(
                              computeBasketItem({
                                ...activeEditor,
                                includeLiquid: checked,
                                liquidChoiceMade: checked,
                                liquidKind: activeEditor.liquidKind || 'milk',
                                liquidUnit: activeEditor.liquidUnit || 'ml',
                                liquidAmount: activeEditor.liquidAmount ?? 200
                              })
                            );
                          }}
                          className="accent-sky-400"
                        />
                      </label>
                    )}
                  </div>

                  {activeEditor.includeOil && (
                    <div className="space-y-1.5">
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setOilAmountInput('1');
                            setActiveEditor(computeBasketItem({ ...activeEditor, oilKind: 'liquid', oilVariant: 'Zeytinyağı', oilUnit: 'yemek kaşığı', oilAmount: 1 }));
                          }}
                          className={`flex-1 py-1 rounded-lg ${activeEditor.oilKind === 'liquid' ? 'bg-pink-500 text-black font-bold' : 'bg-zinc-900 text-zinc-300'}`}
                        >
                          Sıvı yağ
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setOilAmountInput('10');
                            setActiveEditor(computeBasketItem({ ...activeEditor, oilKind: 'solid', oilVariant: 'Tereyağı', oilUnit: 'gram', oilAmount: 10 }));
                          }}
                          className={`flex-1 py-1 rounded-lg ${activeEditor.oilKind === 'solid' ? 'bg-pink-500 text-black font-bold' : 'bg-zinc-900 text-zinc-300'}`}
                        >
                          Tereyağı
                        </button>
                      </div>
                      <div className="flex gap-1.5">
                        <select
                          value={activeEditor.oilVariant || 'Zeytinyağı'}
                          onChange={(e) => setActiveEditor(computeBasketItem({ ...activeEditor, oilVariant: e.target.value }))}
                          className="flex-1 bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1 text-white"
                        >
                          {OIL_OPTIONS[activeEditor.oilKind || 'liquid'].variants.map((v) => <option key={v} value={v}>{v}</option>)}
                        </select>
                        <select
                          value={activeEditor.oilUnit || 'yemek kaşığı'}
                          onChange={(e) => setActiveEditor(computeBasketItem({ ...activeEditor, oilUnit: e.target.value }))}
                          className="bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1 text-white"
                        >
                          {OIL_OPTIONS[activeEditor.oilKind || 'liquid'].units.map((u) => <option key={u.name} value={u.name}>{u.name}</option>)}
                        </select>
                        <NumericInput
                          value={oilAmountInput}
                          onChangeValue={(raw, parsed) => {
                            setOilAmountInput(raw);
                            setActiveEditor(computeBasketItem({ ...activeEditor, oilAmount: parsed ?? 0 }));
                          }}
                          className="w-16 bg-zinc-900 border border-zinc-800 rounded-lg px-2 py-1 text-white"
                        />
                      </div>
                    </div>
                  )}

                  {canShowLiquidToggle(activeEditor) && activeEditor.includeLiquid && (
                    <div className="space-y-2 bg-zinc-900 p-2.5 rounded-xl border border-sky-500/40">
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => setActiveEditor(computeBasketItem({ ...activeEditor, includeLiquid: true, liquidChoiceMade: true, liquidKind: 'milk' }))}
                          className={`py-1.5 rounded-lg font-bold ${activeEditor.liquidKind === 'milk' ? 'bg-sky-400 text-slate-950' : 'bg-zinc-950 text-zinc-300'}`}
                        >
                          Süt
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveEditor(computeBasketItem({ ...activeEditor, includeLiquid: true, liquidChoiceMade: true, liquidKind: 'water' }))}
                          className={`py-1.5 rounded-lg font-bold ${activeEditor.liquidKind === 'water' ? 'bg-sky-400 text-slate-950' : 'bg-zinc-950 text-zinc-300'}`}
                        >
                          Su (0 kcal)
                        </button>
                      </div>
                      {activeEditor.liquidKind === 'milk' && (
                        <div className="flex flex-wrap gap-1">
                          {Object.entries(MILK_OPTIONS).map(([k, v]) => (
                            <button
                              key={k}
                              type="button"
                              onClick={() => setActiveEditor(computeBasketItem({ ...activeEditor, milkVariant: k }))}
                              className={`px-2 py-1 rounded-full text-[11px] ${activeEditor.milkVariant === k ? 'bg-sky-400 text-slate-950 font-bold' : 'bg-zinc-950 text-zinc-300'}`}
                            >
                              {v.label}
                            </button>
                          ))}
                        </div>
                      )}
                      <div className="flex items-center gap-2">
                        <select
                          value={activeEditor.liquidUnit || 'ml'}
                          onChange={(e) => {
                            const u = e.target.value as any;
                            const defAmt = u === 'ml' ? 200 : 1;
                            setLiquidAmountInput(String(defAmt));
                            setActiveEditor(computeBasketItem({ ...activeEditor, liquidUnit: u, liquidAmount: defAmt }));
                          }}
                          className="bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1 text-white"
                        >
                          <option value="ml">ml</option>
                          <option value="su bardağı">su bardağı (200 ml)</option>
                          <option value="çay bardağı">çay bardağı (100 ml)</option>
                          <option value="şişe">şişe (500 ml)</option>
                        </select>
                        <NumericInput
                          value={liquidAmountInput}
                          onChangeValue={(raw, parsed) => {
                            setLiquidAmountInput(raw);
                            setActiveEditor(computeBasketItem({ ...activeEditor, liquidAmount: parsed ?? 0 }));
                          }}
                          className="w-20 bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1 text-white"
                        />
                        <span className="text-sky-300 text-[11px]">
                          Toz: {Math.max(0, activeEditor.kcal - (activeEditor.liquidKcal || 0))} kcal + Sıvı: {activeEditor.liquidKcal || 0} kcal
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="flex gap-2">
                <button type="button" onClick={() => setActiveEditor(null)} className="flex-1 py-2 bg-zinc-800 rounded-xl">Vazgeç</button>
                <button type="button" onClick={() => addToBasket(activeEditor)} className="flex-[2] py-2 bg-emerald-400 text-black font-bold rounded-xl">
                  Eklenecekler&apos;e Al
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
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-2xl pl-3.5 pr-32 py-2.5 text-sm text-white"
                />
                <div className="absolute right-1.5 flex items-center gap-0.5">
                  <button type="button" onClick={() => labelInputRef.current?.click()} title="Etiket" className="p-2 text-amber-300"><Tag className="w-4 h-4" /></button>
                  <button type="button" onClick={() => photoInputRef.current?.click()} title="Fotoğraf" className="p-2 text-zinc-300"><Camera className="w-4 h-4" /></button>
                  <button type="button" onClick={toggleVoiceSearch} title="Ses" className={`p-2 ${recording ? 'text-rose-400' : 'text-zinc-300'}`}>
                    {recording ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                  </button>
                  <button type="button" onClick={() => void runAiSearch(null)} title="AI" className="p-2 bg-emerald-400/20 text-emerald-300 rounded-xl"><Sparkles className="w-4 h-4" /></button>
                </div>
                <input ref={labelInputRef} type="file" accept="image/*" capture="environment" onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleLabelScan(f); }} className="hidden" />
                <input ref={photoInputRef} type="file" accept="image/*" capture="environment" onChange={async (e) => { const f = e.target.files?.[0]; if (!f) return; const c = await compressImageToBase64(f, 768); await runAiSearch(c); }} className="hidden" />
              </form>
              {[...aiCards, ...searchResults.map((r) => buildBasketItemFromRaw(r, entryKind))].map((item) => (
                <div key={item.id} className="p-3 bg-zinc-900 border border-zinc-800 rounded-2xl flex justify-between items-center gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-semibold text-white truncate">
                      {item.name} {item.brand ? <span className="text-purple-300">({item.brand})</span> : null}
                      {item.macroEstimated ? <span className="ml-1 text-amber-300">[tahmini]</span> : null}
                    </div>
                    <div className="text-zinc-400">{item.grams}g • {item.kcal} kcal</div>
                  </div>
                  <div className="flex gap-1 shrink-0">
                    <button type="button" onClick={() => openEditorWithAutoFetch(item)} className="px-2 py-1.5 bg-zinc-800 text-emerald-300 rounded-xl">Düzenle</button>
                    <button type="button" onClick={() => addToBasket(item)} className="px-2.5 py-1.5 bg-emerald-400 text-black font-bold rounded-xl">Ekle</button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {mode === 'drinks' && (
            <div className="space-y-2.5">
              <form onSubmit={(e) => void handleDrinkSearch(e)} className="relative flex items-center">
                <input
                  type="text"
                  placeholder="İçecek filtrele veya ara..."
                  value={drinkQuery}
                  onChange={(e) => setDrinkQuery(e.target.value)}
                  className="w-full bg-zinc-900 border border-zinc-800 rounded-2xl pl-3.5 pr-20 py-2.5 text-sm text-white"
                />
                <div className="absolute right-1.5 flex items-center gap-1">
                  <button type="submit" title="Ara" className="p-2 bg-zinc-800 text-emerald-300 rounded-xl"><Search className="w-4 h-4" /></button>
                  <button type="button" onClick={() => void runAiSearch(null, drinkQuery, 'drink')} title="AI İçecek Ara" className="p-2 bg-emerald-400/20 text-emerald-300 rounded-xl"><Sparkles className="w-4 h-4" /></button>
                </div>
              </form>

              {drinkSearchResults.length > 0 && (
                <div className="space-y-1.5">
                  {drinkSearchResults.map((item) => (
                    <div key={item.id} className="p-2.5 bg-zinc-900 border border-zinc-800 rounded-2xl flex justify-between items-center gap-2 text-xs">
                      <div className="min-w-0">
                        <div className="font-semibold text-white truncate">
                          {item.name} {item.brand ? <span className="text-purple-300">({item.brand})</span> : null}
                        </div>
                        <div className="text-zinc-400">
                          {item.isProteinProductFlow || item.isProteinCoffeeFlow ? `${item.grams}g toz` : `${item.grams}ml`} • {item.kcal} kcal
                        </div>
                      </div>
                      <div className="flex gap-1 shrink-0">
                        <button type="button" onClick={() => openEditorWithAutoFetch(item)} className="px-2 py-1 bg-zinc-800 text-emerald-300 rounded-xl">Düzenle</button>
                        <button type="button" onClick={() => addToBasket(item)} className="px-2.5 py-1 bg-emerald-400 text-black font-bold rounded-xl">Ekle</button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-3 gap-2">
                {filteredDrinks.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() =>
                      openEditorWithAutoFetch(
                        buildBasketItemFromRaw(
                          { name: d.name, brand: d.brand, grams: d.ml, readyToDrink: d.readyToDrink, per100g: d.per100, source: 'Veritabanı' },
                          'drink'
                        )
                      )
                    }
                    className="p-3 rounded-2xl bg-zinc-900 border border-zinc-800 flex flex-col items-center gap-1 text-center"
                  >
                    <span className="text-xl">{d.icon}</span>
                    <span className="text-xs font-semibold text-white truncate w-full">{d.name}</span>
                    {d.brand ? <span className="text-[10px] text-purple-300 truncate w-full">{d.brand}</span> : null}
                  </button>
                ))}
              </div>
            </div>
          )}

          {mode === 'quick' && (
            <div className="space-y-3 text-xs">
              <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-3 space-y-2">
                <div className="font-bold text-white">Ürün Kaydet</div>
                <input type="text" placeholder="Ürün adı" value={newProductName} onChange={(e) => setNewProductName(e.target.value)} className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-1.5 text-white" />
                <div className="grid grid-cols-4 gap-1.5">
                  <NumericInput placeholder="kcal" value={newProductKcal} onChangeValue={(raw) => setNewProductKcal(raw)} className="bg-zinc-950 border border-zinc-800 rounded-xl px-2 py-1.5 text-white" />
                  <NumericInput placeholder="P" value={newProductPro} onChangeValue={(raw) => setNewProductPro(raw)} className="bg-zinc-950 border border-zinc-800 rounded-xl px-2 py-1.5 text-white" />
                  <NumericInput placeholder="K" value={newProductCarb} onChangeValue={(raw) => setNewProductCarb(raw)} className="bg-zinc-950 border border-zinc-800 rounded-xl px-2 py-1.5 text-white" />
                  <NumericInput placeholder="Y" value={newProductFat} onChangeValue={(raw) => setNewProductFat(raw)} className="bg-zinc-950 border border-zinc-800 rounded-xl px-2 py-1.5 text-white" />
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    if (!newProductName.trim()) return;
                    if (dbAny.saveCustomProduct) {
                      await dbAny.saveCustomProduct({
                        id: crypto.randomUUID(),
                        name: newProductName.trim(),
                        brand: '',
                        source: 'Veritabanı',
                        servingSizeGrams: 100,
                        per100g: {
                          kcal: Number(newProductKcal) || 0,
                          protein: Number(newProductPro) || 0,
                          carbs: Number(newProductCarb) || 0,
                          fat: Number(newProductFat) || 0
                        },
                        createdAt: Date.now()
                      });
                    }
                    setNewProductName(''); setNewProductKcal(''); setNewProductPro(''); setNewProductCarb(''); setNewProductFat('');
                    await loadLocalLists();
                    showToast('✓ Ürün kaydedildi.');
                  }}
                  className="w-full py-2 bg-zinc-800 text-emerald-300 font-bold rounded-xl"
                >
                  Ürünü Kaydet
                </button>
              </div>

              {savedProducts.map((p) => {
                const draft = buildBasketItemFromRaw({ name: p.name, brand: p.brand, grams: p.servingSizeGrams || 100, per100g: p.per100g, source: p.source }, entryKind);
                return (
                  <div key={p.id} className="bg-zinc-900 border border-zinc-800 rounded-2xl p-3 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold text-white truncate">{p.name}</div>
                      <div className="text-zinc-400">{p.per100g?.kcal ?? 0} kcal / 100g</div>
                    </div>
                    <div className="flex gap-1 shrink-0">
                      <button type="button" onClick={() => openEditorWithAutoFetch(draft)} className="px-2 py-1 bg-zinc-800 text-emerald-300 rounded-lg">Düzenle</button>
                      <button type="button" onClick={() => addToBasket(draft)} className="px-2.5 py-1 bg-emerald-400 text-black font-bold rounded-lg">Ekle</button>
                      <button type="button" onClick={async () => { if (dbAny.deleteCustomProduct) await dbAny.deleteCustomProduct(p.id); await loadLocalLists(); }} className="p-1 text-rose-400">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}

              {basket.length > 0 && (
                <div className="flex gap-2">
                  <input type="text" placeholder="Yeni öğün adı..." value={newMealName} onChange={(e) => setNewMealName(e.target.value)} className="flex-1 bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-white" />
                  <button
                    type="button"
                    onClick={async () => {
                      if (!newMealName.trim()) return;
                      if (dbAny.saveMealTemplate) {
                        await dbAny.saveMealTemplate({
                          id: crypto.randomUUID(),
                          name: newMealName.trim(),
                          items: basket.map((b) => ({ name: b.name, grams: b.grams, kcal: b.kcal, protein: b.protein, carbs: b.carbs, fat: b.fat, source: b.source }))
                        });
                      }
                      setNewMealName('');
                      await loadLocalLists();
                      showToast('✓ Öğün kaydedildi.');
                    }}
                    className="px-3 py-2 bg-emerald-400 text-black font-bold rounded-xl flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" /> Öğün
                  </button>
                </div>
              )}

              {savedMeals.map((sm) => {
                const open = expandedMealId === sm.id;
                const items = templateDrafts[sm.id] || [];
                return (
                  <div key={sm.id} className="bg-zinc-900 border border-zinc-800 rounded-2xl overflow-hidden">
                    <div className="p-3 flex items-center justify-between gap-2">
                      <button type="button" onClick={() => setExpandedMealId(open ? null : sm.id)} className="flex-1 text-left flex items-center gap-2 min-w-0">
                        {open ? <ChevronDown className="w-4 h-4 text-emerald-400" /> : <ChevronRight className="w-4 h-4 text-zinc-400" />}
                        <span className="font-semibold text-white truncate">{sm.name} ({items.length})</span>
                      </button>
                      <button type="button" onClick={() => { for (const it of items) addToBasket(it); }} className="px-2.5 py-1.5 bg-emerald-400 text-black font-bold rounded-xl">
                        Öğünü ekle
                      </button>
                      <button type="button" onClick={async () => { if (dbAny.deleteSavedMeal) await dbAny.deleteSavedMeal(sm.id); await loadLocalLists(); }} className="p-1 text-rose-400">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    {open && (
                      <div className="border-t border-zinc-800 p-2.5 space-y-1.5">
                        {items.map((it, idx) => (
                          <div key={it.id} className="bg-zinc-950 rounded-xl p-2 flex items-center justify-between gap-2">
                            <span className="text-white truncate">{it.name} • {it.kcal} kcal</span>
                            <div className="flex gap-1">
                              <button type="button" onClick={() => openEditorWithAutoFetch(it)} className="px-2 py-1 bg-zinc-800 text-emerald-300 rounded-lg">Düzenle</button>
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
                    <div className="text-zinc-400">
                      {b.quantity} {b.unitName} ({b.grams}{b.isProteinProductFlow || b.isProteinCoffeeFlow ? 'g toz' : b.entryKind === 'drink' ? 'ml' : 'g'}) • {b.kcal} kcal
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button type="button" onClick={() => { openEditorWithAutoFetch(b); setBasketOpen(false); }} className="px-2 py-1 bg-zinc-800 text-emerald-300 rounded-lg">Düzenle</button>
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