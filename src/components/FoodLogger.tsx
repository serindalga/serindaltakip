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
  { id: 'd_fanta', name: 'Portakallı Gazoz', aliases: ['fanta'], queryEn: 'orange soda', defaultUnitName: 'kutu', defaultMl: 330, kind: 'can' },
  { id: 'd_sprite', name: 'Limonlu Gazoz', aliases: ['sprite', '7up'], queryEn: 'lemon lime soda', defaultUnitName: 'kutu', defaultMl: 330, kind: 'can' },
  { id: 'd_ice_tea_s', name: 'Şeftalili Soğuk Çay', aliases: ['ice tea seftali', 'fusetea seftali'], queryEn: 'iced tea peach', defaultUnitName: 'kutu', defaultMl: 330, kind: 'can' },
  { id: 'd_ice_tea_l', name: 'Limonlu Soğuk Çay', aliases: ['ice tea limon', 'fusetea limon'], queryEn: 'iced tea lemon', defaultUnitName: 'kutu', defaultMl: 330, kind: 'can' },
  { id: 'd_ayran', name: 'Ayran', aliases: ['yayik ayran'], queryEn: 'ayran yogurt drink', defaultUnitName: 'su bardağı', defaultMl: 200, kind: 'glass' },
  { id: 'd_kefir', name: 'Kefir', aliases: ['sade kefir'], queryEn: 'kefir plain', defaultUnitName: 'su bardağı', defaultMl: 200, kind: 'glass' },
  { id: 'd_sut_tam', name: 'Tam Yağlı Süt', aliases: ['sut'], queryEn: 'milk whole', defaultUnitName: 'su bardağı', defaultMl: 200, kind: 'glass' },
  { id: 'd_sut_yarim', name: 'Yarım Yağlı Süt', aliases: ['yarim yagli sut'], queryEn: 'milk reduced fat 2%', defaultUnitName: 'su bardağı', defaultMl: 200, kind: 'glass' },
  { id: 'd_sut_laktozsuz', name: 'Laktozsuz Süt', aliases: ['laktozsuz'], queryEn: 'lactose free milk', defaultUnitName: 'su bardağı', defaultMl: 200, kind: 'glass' },
  { id: 'd_sut_yagsiz', name: 'Yağsız Süt', aliases: ['light sut'], queryEn: 'milk skim fat free', defaultUnitName: 'su bardağı', defaultMl: 200, kind: 'glass' },
  { id: 'd_badem_sutu', name: 'Badem Sütü', aliases: ['almond milk'], queryEn: 'almond milk unsweetened', defaultUnitName: 'su bardağı', defaultMl: 200, kind: 'glass' },
  { id: 'd_yulaf_sutu', name: 'Yulaf Sütü', aliases: ['oat milk'], queryEn: 'oat milk', defaultUnitName: 'su bardağı', defaultMl: 200, kind: 'glass' },
  { id: 'd_soya_sutu', name: 'Soya Sütü', aliases: ['soy milk'], queryEn: 'soymilk', defaultUnitName: 'su bardağı', defaultMl: 200, kind: 'glass' },
  { id: 'd_cay', name: 'Siyah Çay', aliases: ['cay', 'demli cay'], queryEn: 'tea black brewed', defaultUnitName: 'çay bardağı', defaultMl: 100, kind: 'tea' },
  { id: 'd_yesil_cay', name: 'Yeşil Çay', aliases: ['green tea'], queryEn: 'tea green brewed', defaultUnitName: 'kupa', defaultMl: 300, kind: 'tea' },
  { id: 'd_bitki_cayi', name: 'Bitki Çayı', aliases: ['ihlamur', 'papatya'], queryEn: 'herbal tea', defaultUnitName: 'kupa', defaultMl: 300, kind: 'tea' },
  { id: 'd_turk_kahvesi', name: 'Türk Kahvesi', aliases: ['turk kahvesi'], queryEn: 'coffee turkish', defaultUnitName: 'fincan', defaultMl: 70, kind: 'coffee' },
  { id: 'd_filtre_kahve', name: 'Filtre Kahve', aliases: ['americano'], queryEn: 'coffee brewed black', defaultUnitName: 'kupa', defaultMl: 300, kind: 'coffee' },
  { id: 'd_espresso', name: 'Espresso', aliases: ['single espresso'], queryEn: 'espresso', defaultUnitName: 'shot', defaultMl: 30, kind: 'espresso' },
  { id: 'd_latte', name: 'Latte', aliases: ['caffe latte'], queryEn: 'coffee latte milk', defaultUnitName: 'kupa', defaultMl: 300, kind: 'coffee' },
  { id: 'd_cappuccino', name: 'Cappuccino', aliases: ['kapucino'], queryEn: 'cappuccino', defaultUnitName: 'kupa', defaultMl: 300, kind: 'coffee' },
  { id: 'd_portakal_suyu', name: 'Portakal Suyu', aliases: ['taze portakal suyu'], queryEn: 'orange juice', defaultUnitName: 'su bardağı', defaultMl: 200, kind: 'glass' },
  { id: 'd_elma_suyu', name: 'Elma Suyu', aliases: ['elma suyu'], queryEn: 'apple juice', defaultUnitName: 'su bardağı', defaultMl: 200, kind: 'glass' },
  { id: 'd_nar_suyu', name: 'Nar Suyu', aliases: ['nar suyu'], queryEn: 'pomegranate juice', defaultUnitName: 'su bardağı', defaultMl: 200, kind: 'glass' },
  { id: 'd_visne_suyu', name: 'Vişne Suyu', aliases: ['visne nektari'], queryEn: 'cherry juice', defaultUnitName: 'su bardağı', defaultMl: 200, kind: 'glass' },
  { id: 'd_limonata', name: 'Limonata', aliases: ['limonata'], queryEn: 'lemonade', defaultUnitName: 'su bardağı', defaultMl: 200, kind: 'glass' },
  { id: 'd_salgam', name: 'Şalgam Suyu', aliases: ['salgam'], queryEn: 'turnip juice', defaultUnitName: 'su bardağı', defaultMl: 200, kind: 'glass', estimatedOnly: true },
  { id: 'd_salep', name: 'Salep', aliases: ['sahlep'], queryEn: 'milk sweetened hot drink', defaultUnitName: 'kupa', defaultMl: 300, kind: 'coffee', estimatedOnly: true },
  { id: 'd_boza', name: 'Boza', aliases: ['boza'], queryEn: 'fermented grain drink', defaultUnitName: 'kupa', defaultMl: 300, kind: 'glass', estimatedOnly: true },
  { id: 'd_enerji', name: 'Enerji İçeceği', aliases: ['redbull', 'monster'], queryEn: 'energy drink', defaultUnitName: 'kutu', defaultMl: 250, kind: 'can' },
  { id: 'd_enerji_zero', name: 'Şekersiz Enerji İçeceği', aliases: ['redbull sugarfree', 'monster zero'], queryEn: 'energy drink sugar free', isZeroOrDiet: true, defaultUnitName: 'kutu', defaultMl: 250, kind: 'can' },
  { id: 'd_tonik', name: 'Tonik', aliases: ['tonic'], queryEn: 'tonic water', defaultUnitName: 'kutu', defaultMl: 250, kind: 'can' },
  { id: 'd_bira', name: 'Bira', aliases: ['lager', 'pilsen'], queryEn: 'beer regular', defaultUnitName: 'küçük şişe', defaultMl: 500, kind: 'bottle' },
  { id: 'd_bira_alkolsuz', name: 'Alkolsüz Bira', aliases: ['malt icecek'], queryEn: 'beer non alcoholic', defaultUnitName: 'kutu', defaultMl: 330, kind: 'can' },
  { id: 'd_hindistan_ceviz', name: 'Hindistan Cevizi Suyu', aliases: ['coconut water'], queryEn: 'coconut water', defaultUnitName: 'kutu', defaultMl: 330, kind: 'can' },
  { id: 'd_domates_suyu', name: 'Domates Suyu', aliases: ['tomato juice'], queryEn: 'tomato juice', defaultUnitName: 'su bardağı', defaultMl: 200, kind: 'glass' },
  { id: 'd_uzum_suyu', name: 'Üzüm Suyu', aliases: ['grape juice'], queryEn: 'grape juice', defaultUnitName: 'su bardağı', defaultMl: 200, kind: 'glass' },
  { id: 'd_seftali_suyu', name: 'Şeftali Suyu', aliases: ['peach juice'], queryEn: 'peach juice', defaultUnitName: 'su bardağı', defaultMl: 200, kind: 'glass' },
  { id: 'd_kayisi_nektari', name: 'Kayısı Nektarı', aliases: ['kayisi suyu'], queryEn: 'apricot nectar', defaultUnitName: 'su bardağı', defaultMl: 200, kind: 'glass' },
  { id: 'd_greyfurt_suyu', name: 'Greyfurt Suyu', aliases: ['grapefruit juice'], queryEn: 'grapefruit juice', defaultUnitName: 'su bardağı', defaultMl: 200, kind: 'glass' },
  { id: 'd_ananas_suyu', name: 'Ananas Suyu', aliases: ['pineapple juice'], queryEn: 'pineapple juice', defaultUnitName: 'su bardağı', defaultMl: 200, kind: 'glass' },
  { id: 'd_cikolatali_sut', name: 'Çikolatalı Süt', aliases: ['kakaolu sut'], queryEn: 'chocolate milk', defaultUnitName: 'kutu', defaultMl: 200, kind: 'can' },
  { id: 'd_muzlu_sut', name: 'Muzlu Süt', aliases: ['banana milk'], queryEn: 'milk flavored banana', defaultUnitName: 'kutu', defaultMl: 200, kind: 'can' },
  { id: 'd_cilekli_sut', name: 'Çilekli Süt', aliases: ['strawberry milk'], queryEn: 'milk flavored strawberry', defaultUnitName: 'kutu', defaultMl: 200, kind: 'can' },
  { id: 'd_sicak_cikolata', name: 'Sıcak Çikolata', aliases: ['hot chocolate'], queryEn: 'hot chocolate', defaultUnitName: 'kupa', defaultMl: 300, kind: 'coffee' },
  { id: 'd_mocha', name: 'Mocha', aliases: ['caffe mocha'], queryEn: 'mocha coffee', defaultUnitName: 'kupa', defaultMl: 300, kind: 'coffee' },
  { id: 'd_macchiato', name: 'Macchiato', aliases: ['caramel macchiato'], queryEn: 'macchiato', defaultUnitName: 'kupa', defaultMl: 200, kind: 'coffee' },
  { id: 'd_izotonik', name: 'İzotonik Spor İçeceği', aliases: ['sports drink', 'powerade'], queryEn: 'sports drink', defaultUnitName: 'küçük şişe', defaultMl: 500, kind: 'bottle' },
  { id: 'd_izotonik_zero', name: 'Şekersiz Spor İçeceği', aliases: ['zero sports drink'], queryEn: 'sports drink low calorie', isZeroOrDiet: true, defaultUnitName: 'küçük şişe', defaultMl: 500, kind: 'bottle' },
  { id: 'd_kombu_cayi', name: 'Kombu Çayı', aliases: ['kombucha'], queryEn: 'kombucha', defaultUnitName: 'küçük şişe', defaultMl: 330, kind: 'bottle' },
  { id: 'd_zencefil_cay', name: 'Zencefil Çayı', aliases: ['ginger tea'], queryEn: 'ginger tea', defaultUnitName: 'kupa', defaultMl: 300, kind: 'tea' },
  { id: 'd_nane_limon', name: 'Nane Limon', aliases: ['nane limon cayi'], queryEn: 'mint tea', defaultUnitName: 'kupa', defaultMl: 300, kind: 'tea' },
  { id: 'd_hibiskus', name: 'Hibiskus Çayı', aliases: ['hibiscus tea'], queryEn: 'hibiscus tea', defaultUnitName: 'kupa', defaultMl: 300, kind: 'tea' },
  { id: 'd_matcha', name: 'Matcha Latte', aliases: ['matcha'], queryEn: 'matcha latte', defaultUnitName: 'kupa', defaultMl: 300, kind: 'coffee' },
  { id: 'd_badem_zero', name: 'Şekersiz Badem Sütü', aliases: ['unsweetened almond milk'], queryEn: 'almond milk unsweetened', isZeroOrDiet: true, defaultUnitName: 'su bardağı', defaultMl: 200, kind: 'glass' },
  { id: 'd_keci_sutu', name: 'Keçi Sütü', aliases: ['goat milk'], queryEn: 'goat milk', defaultUnitName: 'su bardağı', defaultMl: 200, kind: 'glass' },
  { id: 'd_pirinc_sutu', name: 'Pirinç Sütü', aliases: ['rice milk'], queryEn: 'rice milk', defaultUnitName: 'su bardağı', defaultMl: 200, kind: 'glass' },
  { id: 'd_havuc_suyu', name: 'Havuç Suyu', aliases: ['carrot juice'], queryEn: 'carrot juice', defaultUnitName: 'su bardağı', defaultMl: 200, kind: 'glass' },
  { id: 'd_kereviz_suyu', name: 'Kereviz Suyu', aliases: ['celery juice'], queryEn: 'celery juice', defaultUnitName: 'su bardağı', defaultMl: 200, kind: 'glass' },
  { id: 'd_smoothie_yesil', name: 'Yeşil Smoothie', aliases: ['green smoothie'], queryEn: 'green smoothie', defaultUnitName: 'kupa', defaultMl: 300, kind: 'glass' },
  { id: 'd_smoothie_meyve', name: 'Meyveli Smoothie', aliases: ['fruit smoothie'], queryEn: 'fruit smoothie', defaultUnitName: 'kupa', defaultMl: 300, kind: 'glass' },
  { id: 'd_milkshake', name: 'Milkshake', aliases: ['vanilyali milkshake'], queryEn: 'milkshake', defaultUnitName: 'kupa', defaultMl: 300, kind: 'glass' },
  { id: 'd_zencefil_gazoz', name: 'Zencefilli Gazoz', aliases: ['ginger ale'], queryEn: 'ginger ale', defaultUnitName: 'kutu', defaultMl: 330, kind: 'can' },
  { id: 'd_zencefil_zero', name: 'Şekersiz Zencefilli Gazoz', aliases: ['diet ginger ale'], queryEn: 'ginger ale diet', isZeroOrDiet: true, defaultUnitName: 'kutu', defaultMl: 330, kind: 'can' },
  { id: 'd_kok_bira', name: 'Kök Bira', aliases: ['root beer'], queryEn: 'root beer', defaultUnitName: 'kutu', defaultMl: 330, kind: 'can' },
  { id: 'd_soguk_kahve', name: 'Soğuk Kahve', aliases: ['cold brew', 'iced coffee'], queryEn: 'iced coffee unsweetened', defaultUnitName: 'kupa', defaultMl: 300, kind: 'coffee' },
  { id: 'd_soguk_latte', name: 'Soğuk Latte', aliases: ['iced latte'], queryEn: 'iced latte', defaultUnitName: 'kupa', defaultMl: 300, kind: 'coffee' },
  { id: 'd_soguk_cay_zero', name: 'Şekersiz Soğuk Çay', aliases: ['diet iced tea'], queryEn: 'iced tea unsweetened', isZeroOrDiet: true, defaultUnitName: 'kutu', defaultMl: 330, kind: 'can' },
  { id: 'd_limonlu_soda', name: 'Limonlu Soda', aliases: ['limonlu maden suyu'], queryEn: 'sparkling water lemon', defaultUnitName: 'küçük şişe', defaultMl: 200, kind: 'bottle' },
  { id: 'd_elmali_soda', name: 'Elmalı Soda', aliases: ['elmali maden suyu'], queryEn: 'sparkling water apple', defaultUnitName: 'küçük şişe', defaultMl: 200, kind: 'bottle' },
  { id: 'd_cilekli_soda', name: 'Çilekli Soda', aliases: ['cilekli maden suyu'], queryEn: 'sparkling water strawberry', defaultUnitName: 'küçük şişe', defaultMl: 200, kind: 'bottle' },
  { id: 'd_karpuz_soda', name: 'Karpuz Çilekli Soda', aliases: ['karpuz soda'], queryEn: 'sparkling water watermelon', defaultUnitName: 'küçük şişe', defaultMl: 200, kind: 'bottle' },
  { id: 'd_beyaz_sarap', name: 'Beyaz Şarap', aliases: ['white wine'], queryEn: 'wine table white', defaultUnitName: 'su bardağı', defaultMl: 150, kind: 'glass' },
  { id: 'd_kirmizi_sarap', name: 'Kırmızı Şarap', aliases: ['red wine'], queryEn: 'wine table red', defaultUnitName: 'su bardağı', defaultMl: 150, kind: 'glass' },
  { id: 'd_raki', name: 'Rakı', aliases: ['yeni raki', 'tekirdag raki'], queryEn: 'distilled spirit anise', defaultUnitName: 'shot', defaultMl: 50, kind: 'espresso', estimatedOnly: true },
  { id: 'd_protein_shake', name: 'Hazır Protein İçecek', aliases: ['protein shake'], queryEn: 'protein drink ready to drink', defaultUnitName: 'küçük şişe', defaultMl: 330, kind: 'bottle' },
  { id: 'd_et_suyu', name: 'Kemik Suyu / Et Suyu', aliases: ['et suyu'], queryEn: 'beef broth', defaultUnitName: 'kupa', defaultMl: 250, kind: 'coffee' },
  { id: 'd_tavuk_suyu', name: 'Tavuk Suyu', aliases: ['tavuk suyu'], queryEn: 'chicken broth', defaultUnitName: 'kupa', defaultMl: 250, kind: 'coffee' }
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
  if (!n) return DRINK_CATALOG.slice(0, 30);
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
  if (!q) return [];
  const wantZero = isZeroQuery(q);
  const catalogMatch = searchDrinkCatalogInstant(q)[0];
  const results: any[] = [];

  try {
    const offUrl = `https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(q)}&search_simple=1&action=process&json=1&page_size=8`;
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
          imageUrl: p.image_front_small_url || '',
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

  const usdaKey = (import.meta as any).env?.VITE_USDA_API_KEY || '';
  if (usdaKey) {
    try {
      const params = new URLSearchParams({
        api_key: usdaKey,
        query: catalogMatch?.queryEn || q,
        dataType: 'Foundation,SR Legacy,Survey (FNDDS)',
        pageSize: '6'
      });
      const res = await fetch(`https://api.nal.usda.gov/fdc/v1/foods/search?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        for (const f of data.foods || []) {
          const findNut = (num: string) => {
            const found = (f.foodNutrients || []).find((x: any) => String(x.nutrientNumber) === num);
            return typeof found?.value === 'number' ? found.value : null;
          };
          const kcal = findNut('208');
          results.push({
            id: `usda_${f.fdcId}`,
            name: catalogMatch?.name || String(f.description || q),
            brand: `USDA ${f.dataType || ''}`.trim(),
            isLiquid: true,
            source: 'Veritabanı',
            estimated: Boolean(catalogMatch?.estimatedOnly),
            missingNutrition: kcal === null,
            defaultUnitName: catalogMatch?.defaultUnitName || 'su bardağı',
            defaultVolumeMl: catalogMatch?.defaultMl || 200,
            per100ml: {
              kcal: kcal !== null ? Math.round(kcal) : null,
              protein: findNut('203') !== null ? Number(findNut('203')!.toFixed(1)) : null,
              carbs: findNut('205') !== null ? Number(findNut('205')!.toFixed(1)) : null,
              fat: findNut('204') !== null ? Number(findNut('204')!.toFixed(1)) : null
            }
          });
        }
      }
    } catch {}
  }

  return results;
}

async function lookupDrinkByBarcode(barcode: string): Promise<any | null> {
  const clean = barcode.trim();
  if (!clean) return null;
  try {
    const res = await fetch(`https://world.openfoodfacts.net/api/v2/product/${encodeURIComponent(clean)}.json`);
    if (!res.ok) return null;
    const data = await res.json();
    const p = data.product;
    if (!p) return null;
    const n = p.nutriments || {};
    const kcalRaw = n['energy-kcal_100g'];
    const hasKcal = typeof kcalRaw === 'number' && !Number.isNaN(kcalRaw);
    return {
      id: `barcode_${clean}`,
      name: String(p.product_name_tr || p.product_name || clean).trim(),
      brand: p.brands || 'Barkod',
      imageUrl: p.image_front_small_url || '',
      isLiquid: true,
      source: 'Etiket',
      missingNutrition: !hasKcal,
      defaultUnitName: 'kutu',
      defaultVolumeMl: 330,
      per100ml: {
        kcal: hasKcal ? Math.round(kcalRaw) : null,
        protein: typeof n.proteins_100g === 'number' ? Number(n.proteins_100g.toFixed(1)) : null,
        carbs: typeof n.carbohydrates_100g === 'number' ? Number(n.carbohydrates_100g.toFixed(1)) : null,
        fat: typeof n.fat_100g === 'number' ? Number(n.fat_100g.toFixed(1)) : null
      }
    };
  } catch {
    return null;
  }
}

const DEFAULT_MEALS = ['Kahvaltı', 'Öğle', 'Akşam', 'Ara Öğün', 'Öğün 1', 'Öğün 2', 'Öğün 3', 'Öğün 4', 'Öğün 5'];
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
  existingMealLogs = [],
  onClose,
  onSaved,
  onEditExistingLog,
  onDeleteExistingLog
}) => {
  const [mealName, setMealName] = useState(initialMeal);
  const [mode, setMode] = useState<'search' | 'drinks' | 'ai_search' | 'photo' | 'label' | 'quick'>('search');

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [drinkQuery, setDrinkQuery] = useState('');
  const [drinkBarcode, setDrinkBarcode] = useState('');
  const [drinkResults, setDrinkResults] = useState<any[]>(() => searchDrinkCatalogInstant(''));

  const [aiText, setAiText] = useState('');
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

  function showToast(msg: string) {
    setToast(msg);
    window.setTimeout(() => setToast(''), 2500);
  }

  async function loadLocalLists() {
    const [prods, meals] = await Promise.all([dbService.getCustomProducts(), dbService.getSavedMeals()]);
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
    const localHits = searchOfflineFoods(q).slice(0, 60);
    setSearchResults(localHits);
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
        if (!merged.has(normalizeSearchText(r.name))) merged.set(normalizeSearchText(r.name), r);
      }
      setSearchResults(Array.from(merged.values()).slice(0, 60));
    } finally {
      setLoading(false);
    }
  }

  async function handleDrinkSearch(e?: React.FormEvent) {
    if (e) e.preventDefault();
    const q = drinkQuery.trim();
    const instant = searchDrinkCatalogInstant(q);
    setDrinkResults(instant);
    if (!q || !navigator.onLine) return;
    setLoading(true);
    try {
      const online = await searchDrinksOnline(q);
      setDrinkResults([...online, ...instant]);
    } finally {
      setLoading(false);
    }
  }

  async function handleBarcodeLookup() {
    if (!drinkBarcode.trim()) return;
    setLoading(true);
    try {
      const item = await lookupDrinkByBarcode(drinkBarcode);
      if (!item) setError('Barkod bulunamadı. Etiketten ekle ile ekleyebilirsin.');
      else setActiveEditor(buildBasketItemFromRaw(item));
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
    showToast(`"${cName}" kalıcı olarak kaydedildi.`);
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
            className="bg-zinc-950 border border-zinc-700 text-xs text-zinc-200 px-2 py-1.5 rounded-xl min-w-0 flex-1"
          />
        </div>
        <button
          type="button"
          onClick={() => (basket.length > 0 ? setConfirmClose(true) : onClose())}
          className="p-2 bg-zinc-800 border border-zinc-700 rounded-full text-zinc-200 shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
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
              <div className="min-w-0">
                <h3 className="font-bold text-white text-sm truncate">
                  {activeEditor.name} {activeEditor.estimated ? '[tahmini]' : ''}
                </h3>
                <span className="text-[11px] text-emerald-400 font-semibold block">
                  {formatPortion(
                    activeEditor.quantity,
                    activeEditor.unitName,
                    activeEditor.grams,
                    activeEditor.isLiquid
                  )}{' '}
                  •{' '}
                  {activeEditor.missingNutrition
                    ? 'değer yok'
                    : `${activeEditor.kcal} kcal • P:${activeEditor.protein}g K:${activeEditor.carbs}g Y:${activeEditor.fat}g`}
                </span>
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
                    setActiveEditor(computeBasketItem({ ...activeEditor, unitName: e.target.value }))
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

            {!activeEditor.isLiquid && (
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
                    Süt eşliği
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
                  className="w-full bg-zinc-900 border border-zinc-700 rounded-2xl px-4 py-3.5 pr-11 text-sm text-white outline-none focus:border-emerald-400"
                />
                <button
                  type="button"
                  onClick={() => toggleSpeech('search')}
                  className={`absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-xl ${
                    recordingTarget === 'search' ? 'bg-red-500 text-white' : 'text-emerald-400'
                  }`}
                >
                  {recordingTarget === 'search' ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                </button>
              </div>
              <button
                type="submit"
                className="px-4 bg-emerald-400 text-black font-bold rounded-2xl text-sm shrink-0"
              >
                Ara
              </button>
            </form>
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
                  <div className="font-semibold text-sm text-white truncate">
                    {cleanFoodName(item.name)}
                  </div>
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
                    <span className="text-emerald-400 font-semibold shrink-0 ml-2">
                      {rf.kcal} kcal
                    </span>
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
                placeholder="kola zero, ayran, süt, türk kahvesi..."
                value={drinkQuery}
                onChange={(e) => {
                  setDrinkQuery(e.target.value);
                  setDrinkResults(searchDrinkCatalogInstant(e.target.value));
                }}
                className="flex-1 bg-zinc-900 border border-zinc-700 rounded-2xl px-4 py-3 text-sm text-white outline-none focus:border-sky-400"
              />
              <button
                type="submit"
                className="px-4 bg-sky-400 text-black font-bold rounded-2xl text-sm shrink-0"
              >
                Ara
              </button>
            </form>
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="Barkod no (OFF)"
                value={drinkBarcode}
                onChange={(e) => setDrinkBarcode(e.target.value)}
                className="flex-1 bg-zinc-900 border border-zinc-700 rounded-2xl px-3 py-2 text-xs text-white"
              />
              <button
                type="button"
                onClick={() => void handleBarcodeLookup()}
                className="px-3 py-2 bg-zinc-800 border border-zinc-700 rounded-2xl text-xs text-sky-300 font-bold"
              >
                Barkod Bul
              </button>
              <button
                type="button"
                onClick={() => setMode('label')}
                className="px-3 py-2 bg-zinc-800 border border-zinc-700 rounded-2xl text-xs text-emerald-300 font-bold"
              >
                Etiketten ekle
              </button>
            </div>
            {drinkResults.map((d: any) => {
              const units = resolveDrinkUnits(d);
              const defUnit = units.find((u: PortionUnit) => u.name === d.defaultUnitName) || units[3];
              const hasPer100 = Boolean(d.per100ml);
              const kcalPreview = hasPer100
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
                  <span className="text-xs font-bold text-sky-300 shrink-0">{kcalPreview}</span>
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
                {recordingTarget === 'ai_search' ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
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
                      {formatPortion(it.quantity, it.unitName, it.grams, it.isLiquid)} • {it.kcal} kcal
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
                      Öğüne ekle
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
                            {it.name} • {formatPortion(it.quantity, it.unitName, it.grams, it.isLiquid)}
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
                className="flex justify-between items-center gap-2 text-xs bg-zinc-950 px-3 py-2 rounded-xl"
              >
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
                    <button
                      type="button"
                      onClick={() => void onDeleteExistingLog(ex.id)}
                      className="p-1.5 text-rose-400"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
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
            <div className="font-bold text-white">Kaydedilmemiş ürünler var ({basket.length})</div>
            <p className="text-zinc-400">Ekranı kapatırsan eklenmemiş ürünler silinir.</p>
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