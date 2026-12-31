import {
  AiTdeeEstimate,
  BodyMeasurement,
  CookingState,
  DataSourceType,
  FoodLogEntry,
  Macros,
  MilkType,
  ProgressAiReview,
  UserProfile,
  WorkoutEntry
} from '../types';

const PASSWORD_KEY = 'makrotakip_app_password';

export function getStoredPassword(): string {
  return localStorage.getItem(PASSWORD_KEY) || '';
}

export function setStoredPassword(pwd: string): void {
  localStorage.setItem(PASSWORD_KEY, pwd.trim());
}

let activeAiController: AbortController | null = null;

export function cancelActiveAiRequest(): void {
  if (activeAiController) {
    activeAiController.abort();
    activeAiController = null;
  }
}

export function cancelPhotoAnalysis(): void {
  cancelActiveAiRequest();
}

export function startPhotoAnalysisSignal(): AbortSignal {
  cancelActiveAiRequest();
  activeAiController = new AbortController();
  return activeAiController.signal;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('İstek iptal edildi.', 'AbortError'));
      return;
    }
    const t = window.setTimeout(() => {
      cleanup();
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(t);
      reject(new DOMException('İstek iptal edildi.', 'AbortError'));
    };
    const cleanup = () => signal?.removeEventListener('abort', onAbort);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export async function callAiApi(
  payload: any,
  options?: { signal?: AbortSignal; timeoutMs?: number; maxRetries?: number }
) {
  const timeoutMs = options?.timeoutMs ?? 24000;
  const maxRetries = options?.maxRetries ?? 1;

  let lastError: any;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), timeoutMs);

    const onExternalAbort = () => controller.abort();
    if (options?.signal) {
      if (options.signal.aborted) {
        window.clearTimeout(timeoutId);
        throw new DOMException('İstek iptal edildi.', 'AbortError');
      }
      options.signal.addEventListener('abort', onExternalAbort, { once: true });
    }

    try {
      const res = await fetch('/api/ai', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-app-password': getStoredPassword()
        },
        body: JSON.stringify(payload),
        signal: controller.signal
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = data?.error?.message || data?.error || 'AI isteği başarısız oldu.';
        const is503 =
          res.status === 503 ||
          res.status === 429 ||
          String(msg).includes('503') ||
          String(msg).includes('UNAVAILABLE') ||
          String(msg).includes('high demand');
        if (is503 && attempt < maxRetries) {
          window.clearTimeout(timeoutId);
          if (options?.signal) options.signal.removeEventListener('abort', onExternalAbort);
          await sleep(800 * (attempt + 1), options?.signal);
          continue;
        }
        throw new Error(
          is503 ? 'AI modeli şu an yoğun. Tekrar dene veya katalogdan seç.' : msg
        );
      }
      return data;
    } catch (err: any) {
      lastError = err;
      if (err?.name === 'AbortError') throw new Error('İşlem durduruldu.');
      if (attempt < maxRetries) {
        await sleep(600 * (attempt + 1), options?.signal);
        continue;
      }
      throw err;
    } finally {
      window.clearTimeout(timeoutId);
      if (options?.signal) options.signal.removeEventListener('abort', onExternalAbort);
    }
  }
  throw lastError;
}

export interface PortionPreset {
  label: string;
  grams: number;
  unitName: string;
}

export type OilType = 'none' | 'olive_oil' | 'butter' | 'sunflower_oil' | 'custom_oil';

export const OIL_PRESETS: Record<
  Exclude<OilType, 'none'>,
  { label: string; per100g: Macros; presets: PortionPreset[] }
> = {
  olive_oil: {
    label: 'Zeytinyağı',
    per100g: { kcal: 884, protein: 0, carbs: 0, fat: 100 },
    presets: [
      { label: '1 tatlı kaşığı (5g)', grams: 5, unitName: 'tatlı kaşığı' },
      { label: '1 yemek kaşığı (15g)', grams: 15, unitName: 'yemek kaşığı' },
      { label: '25ml', grams: 25, unitName: 'ml' }
    ]
  },
  butter: {
    label: 'Tereyağı',
    per100g: { kcal: 717, protein: 0.9, carbs: 0.1, fat: 81 },
    presets: [
      { label: '1 tatlı kaşığı (5g)', grams: 5, unitName: 'tatlı kaşığı' },
      { label: '1 yemek kaşığı (15g)', grams: 15, unitName: 'yemek kaşığı' },
      { label: '25g', grams: 25, unitName: 'g' }
    ]
  },
  sunflower_oil: {
    label: 'Sıvı Yağ (Ayçiçek)',
    per100g: { kcal: 884, protein: 0, carbs: 0, fat: 100 },
    presets: [
      { label: '1 tatlı kaşığı (5g)', grams: 5, unitName: 'tatlı kaşığı' },
      { label: '1 yemek kaşığı (15g)', grams: 15, unitName: 'yemek kaşığı' },
      { label: '25ml', grams: 25, unitName: 'ml' }
    ]
  },
  custom_oil: {
    label: 'Özel Yağ',
    per100g: { kcal: 884, protein: 0, carbs: 0, fat: 100 },
    presets: [
      { label: '1 tatlı kaşığı (5g)', grams: 5, unitName: 'tatlı kaşığı' },
      { label: '1 yemek kaşığı (15g)', grams: 15, unitName: 'yemek kaşığı' },
      { label: '25ml', grams: 25, unitName: 'ml' }
    ]
  }
};

function normalizeTr(text: string): string {
  return text
    .toLowerCase()
    .replace(/ı/g, 'i')
    .replace(/İ/g, 'i')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .trim();
}

export function supportsCookingState(name: string, isLiquid?: boolean): boolean {
  if (isLiquid) return false;
  const n = normalizeTr(name);
  const nonCookable = [
    'sogus',
    'salatalik',
    'domates',
    'biber',
    'marul',
    'roka',
    'simit',
    'pogaca',
    'ekmek',
    'sut',
    'ayran',
    'kefir',
    'kahve',
    'cay',
    'whey',
    'protein tozu',
    'zeytinyagi',
    'tereyagi',
    'sivi yag',
    'peynir',
    'lor',
    'yogurt',
    'ceviz',
    'badem',
    'findik',
    'ton baligi'
  ];
  return !nonCookable.some((k) => n.includes(k));
}

// FatSecret / BDA uyumlu ürüne özel porsiyon listesi
export function getPortionPresetsForFood(name: string, isLiquid?: boolean): PortionPreset[] {
  const n = normalizeTr(name);

  if (n.includes('ceviz') || n.includes('badem') || n.includes('findik')) {
    return [
      { label: '1 avuç (30g)', grams: 30, unitName: 'avuç' },
      { label: '15g', grams: 15, unitName: 'g' },
      { label: '50g', grams: 50, unitName: 'g' },
      { label: '100g', grams: 100, unitName: 'g' }
    ];
  }
  if (n.includes('kinoa')) {
    return [
      { label: '1 porsiyon (125g)', grams: 125, unitName: 'porsiyon' },
      { label: '1 kase (185g)', grams: 185, unitName: 'kase' },
      { label: '100g', grams: 100, unitName: 'g' },
      { label: '250g', grams: 250, unitName: 'g' }
    ];
  }
  if (n.includes('simit')) {
    return [
      { label: '0.5 adet (45g)', grams: 45, unitName: 'adet' },
      { label: '1 adet (90g)', grams: 90, unitName: 'adet' },
      { label: '2 adet (180g)', grams: 180, unitName: 'adet' }
    ];
  }
  if (n.includes('yumurta')) {
    return [
      { label: '1 adet (55g)', grams: 55, unitName: 'adet' },
      { label: '2 adet (110g)', grams: 110, unitName: 'adet' },
      { label: '3 adet (165g)', grams: 165, unitName: 'adet' }
    ];
  }
  if (n.includes('whey') || n.includes('protein tozu') || n.includes('olcek')) {
    return [
      { label: '1 ölçek (30g)', grams: 30, unitName: 'ölçek' },
      { label: '1.5 ölçek (45g)', grams: 45, unitName: 'ölçek' },
      { label: '2 ölçek (60g)', grams: 60, unitName: 'ölçek' }
    ];
  }
  if (n.includes('yag') || n.includes('tereyag')) {
    return [
      { label: '1 tatlı kaşığı (5g)', grams: 5, unitName: 'tatlı kaşığı' },
      { label: '1 yemek kaşığı (15g)', grams: 15, unitName: 'yemek kaşığı' },
      { label: '25ml', grams: 25, unitName: 'ml' }
    ];
  }
  if (isLiquid || n.includes('sut') || n.includes('ayran') || n.includes('kefir') || n.includes('kola') || n.includes('kahve')) {
    return [
      { label: '1 fincan (100ml)', grams: 100, unitName: 'fincan' },
      { label: '1 bardak (200ml)', grams: 200, unitName: 'bardak' },
      { label: '1 kutu (330ml)', grams: 330, unitName: 'kutu' },
      { label: '1 şişe (500ml)', grams: 500, unitName: 'şişe' }
    ];
  }
  if (n.includes('pilav') || n.includes('makarna') || n.includes('bulgur') || n.includes('corba')) {
    return [
      { label: '1 porsiyon (160g)', grams: 160, unitName: 'porsiyon' },
      { label: '1 kase (220g)', grams: 220, unitName: 'kase' },
      { label: '100g', grams: 100, unitName: 'g' },
      { label: '300g', grams: 300, unitName: 'g' }
    ];
  }
  return [
    { label: '100g', grams: 100, unitName: 'g' },
    { label: '150g', grams: 150, unitName: 'g' },
    { label: '200g', grams: 200, unitName: 'g' }
  ];
}

export function getCookingDensityMultiplier(
  name: string,
  fromState: CookingState,
  toState: CookingState
): number {
  if (fromState === toState || toState === 'unknown' || fromState === 'unknown') return 1;
  if (!supportsCookingState(name)) return 1;
  const n = normalizeTr(name);
  if (n.includes('tavuk') || n.includes('hindi') || n.includes('dana') || n.includes('kiyma') || n.includes('somon')) {
    return fromState === 'raw' && toState === 'cooked' ? 1.32 : 0.76;
  }
  if (n.includes('pirinc') || n.includes('pilav') || n.includes('makarna') || n.includes('bulgur') || n.includes('kinoa')) {
    return fromState === 'raw' && toState === 'cooked' ? 0.38 : 2.63;
  }
  return 1;
}

export function scaleMacrosByStateAndGrams(params: {
  name: string;
  grams: number;
  basePer100g: Macros;
  baseState: CookingState;
  targetState: CookingState;
}): Macros {
  const mult = getCookingDensityMultiplier(params.name, params.baseState, params.targetState);
  const ratio = Math.max(0, params.grams) / 100;
  return {
    kcal: Math.round(params.basePer100g.kcal * mult * ratio),
    protein: Number((params.basePer100g.protein * mult * ratio).toFixed(1)),
    carbs: Number((params.basePer100g.carbs * mult * ratio).toFixed(1)),
    fat: Number((params.basePer100g.fat * mult * ratio).toFixed(1))
  };
}

export interface CatalogFoodItem {
  id: string;
  name: string;
  brand?: string;
  category: string;
  cookingState: CookingState;
  servingSizeGrams: number;
  per100g: Macros;
  source: DataSourceType;
  isLiquid?: boolean;
  defaultVolumeMl?: number;
}

export const MILK_PRESETS: Record<MilkType, { label: string; per100ml: Macros }> = {
  water: { label: 'Su ile (0 kcal)', per100ml: { kcal: 0, protein: 0, carbs: 0, fat: 0 } },
  semi_skimmed: { label: 'Yarım Yağlı Süt', per100ml: { kcal: 46, protein: 3.2, carbs: 4.8, fat: 1.5 } },
  lactose_free: { label: 'Laktozsuz Süt', per100ml: { kcal: 46, protein: 3.2, carbs: 4.8, fat: 1.5 } },
  full_fat: { label: 'Tam Yağlı Süt', per100ml: { kcal: 61, protein: 3.2, carbs: 4.7, fat: 3.3 } },
  almond: { label: 'Badem Sütü', per100ml: { kcal: 13, protein: 0.4, carbs: 0.1, fat: 1.1 } },
  oat: { label: 'Yulaf Sütü', per100ml: { kcal: 45, protein: 1.0, carbs: 6.7, fat: 1.5 } },
  soy: { label: 'Soya Sütü', per100ml: { kcal: 33, protein: 3.3, carbs: 1.2, fat: 1.8 } },
  custom: { label: 'Özel Sıvı / Süt', per100ml: { kcal: 0, protein: 0, carbs: 0, fat: 0 } }
};

export function computeMilkMacros(milkType: MilkType, volumeMl: number, customPer100ml?: Macros): Macros {
  const base = milkType === 'custom' && customPer100ml ? customPer100ml : MILK_PRESETS[milkType].per100ml;
  const ratio = Math.max(0, volumeMl) / 100;
  return {
    kcal: Math.round(base.kcal * ratio),
    protein: Number((base.protein * ratio).toFixed(1)),
    carbs: Number((base.carbs * ratio).toFixed(1)),
    fat: Number((base.fat * ratio).toFixed(1))
  };
}

// Genişletilmiş Türkiye Market & Mutfak Kataloğu
export const LOCAL_TURKISH_FOOD_CATALOG: CatalogFoodItem[] = [
  { id: 'tr_pirinc_cig', name: 'Pirinç (Çiğ / Kuru)', category: 'Tahıl', cookingState: 'raw', servingSizeGrams: 100, per100g: { kcal: 360, protein: 6.8, carbs: 79.5, fat: 0.6 }, source: 'Veritabanı' },
  { id: 'tr_pilav_pismis', name: 'Pirinç Pilavı (Pişmiş)', category: 'Tahıl', cookingState: 'cooked', servingSizeGrams: 160, per100g: { kcal: 130, protein: 2.7, carbs: 28.2, fat: 0.3 }, source: 'Veritabanı' },
  { id: 'tr_bulgur_cig', name: 'Bulgur (Çiğ / Kuru)', category: 'Tahıl', cookingState: 'raw', servingSizeGrams: 100, per100g: { kcal: 342, protein: 12.3, carbs: 75.9, fat: 1.3 }, source: 'Veritabanı' },
  { id: 'tr_bulgur_pismis', name: 'Bulgur Pilavı (Pişmiş)', category: 'Tahıl', cookingState: 'cooked', servingSizeGrams: 160, per100g: { kcal: 112, protein: 3.6, carbs: 22.4, fat: 0.8 }, source: 'Veritabanı' },
  { id: 'tr_kinoa', name: 'Kinoa (Pişmiş)', category: 'Tahıl', cookingState: 'cooked', servingSizeGrams: 125, per100g: { kcal: 120, protein: 4.4, carbs: 21.3, fat: 1.9 }, source: 'Veritabanı' },
  { id: 'tr_yulaf', name: 'Yulaf Ezmesi (Kuru)', category: 'Tahıl', cookingState: 'raw', servingSizeGrams: 60, per100g: { kcal: 372, protein: 13.5, carbs: 60.0, fat: 7.0 }, source: 'Veritabanı' },
  { id: 'tr_makarna_cig', name: 'Makarna (Çiğ / Kuru)', category: 'Tahıl', cookingState: 'raw', servingSizeGrams: 100, per100g: { kcal: 358, protein: 12.0, carbs: 73.0, fat: 1.5 }, source: 'Veritabanı' },
  { id: 'tr_makarna_pismis', name: 'Makarna (Pişmiş)', category: 'Tahıl', cookingState: 'cooked', servingSizeGrams: 180, per100g: { kcal: 155, protein: 5.5, carbs: 30.8, fat: 0.9 }, source: 'Veritabanı' },
  { id: 'tr_tavuk_cig', name: 'Tavuk Göğsü (Çiğ)', category: 'Et & Tavuk', cookingState: 'raw', servingSizeGrams: 150, per100g: { kcal: 120, protein: 22.5, carbs: 0, fat: 2.6 }, source: 'Veritabanı' },
  { id: 'tr_tavuk_pismis', name: 'Tavuk Göğsü (Pişmiş)', category: 'Et & Tavuk', cookingState: 'cooked', servingSizeGrams: 150, per100g: { kcal: 165, protein: 31.0, carbs: 0, fat: 3.6 }, source: 'Veritabanı' },
  { id: 'tr_hindi_pismis', name: 'Hindi Göğsü (Pişmiş)', category: 'Et & Tavuk', cookingState: 'cooked', servingSizeGrams: 150, per100g: { kcal: 147, protein: 30.1, carbs: 0, fat: 2.1 }, source: 'Veritabanı' },
  { id: 'tr_kiyma_pismis', name: 'Dana Kıyma Az Yağlı (Pişmiş)', category: 'Et & Tavuk', cookingState: 'cooked', servingSizeGrams: 150, per100g: { kcal: 185, protein: 27.5, carbs: 0, fat: 7.5 }, source: 'Veritabanı' },
  { id: 'tr_ton_baligi', name: 'Ton Balığı (Suda Konserve, Süzülmüş)', category: 'Balık', cookingState: 'unknown', servingSizeGrams: 100, per100g: { kcal: 116, protein: 25.5, carbs: 0, fat: 0.8 }, source: 'Veritabanı' },
  { id: 'tr_ceviz', name: 'Ceviz İçi', category: 'Kuruyemiş', cookingState: 'unknown', servingSizeGrams: 30, per100g: { kcal: 654, protein: 15.2, carbs: 13.7, fat: 65.2 }, source: 'Veritabanı' },
  { id: 'tr_badem', name: 'Badem Çiğ', category: 'Kuruyemiş', cookingState: 'unknown', servingSizeGrams: 30, per100g: { kcal: 579, protein: 21.2, carbs: 21.6, fat: 49.9 }, source: 'Veritabanı' },
  { id: 'tr_findik', name: 'Fındık İçi', category: 'Kuruyemiş', cookingState: 'unknown', servingSizeGrams: 30, per100g: { kcal: 628, protein: 15.0, carbs: 16.7, fat: 60.8 }, source: 'Veritabanı' },
  { id: 'tr_simit', name: 'Simit (1 Adet ~90g)', category: 'Market & Fırın', cookingState: 'unknown', servingSizeGrams: 90, per100g: { kcal: 310, protein: 9.2, carbs: 56.0, fat: 5.5 }, source: 'Veritabanı' },
  { id: 'tr_yumurta', name: 'Yumurta (1 Adet ~55g)', category: 'Kahvaltı', cookingState: 'cooked', servingSizeGrams: 55, per100g: { kcal: 155, protein: 13.0, carbs: 1.1, fat: 11.0 }, source: 'Veritabanı' },
  { id: 'tr_lor', name: 'Lor Peyniri', category: 'Süt Ürünleri', cookingState: 'unknown', servingSizeGrams: 100, per100g: { kcal: 112, protein: 16.5, carbs: 3.0, fat: 3.5 }, source: 'Veritabanı' },
  { id: 'tr_suzme_peynir', name: 'Süzme Beyaz Peynir', category: 'Süt Ürünleri', cookingState: 'unknown', servingSizeGrams: 100, per100g: { kcal: 210, protein: 14.0, carbs: 2.5, fat: 16.0 }, source: 'Veritabanı' },
  { id: 'tr_yogurt', name: 'Yoğurt (Tam Yağlı)', category: 'Süt Ürünleri', cookingState: 'unknown', servingSizeGrams: 200, per100g: { kcal: 61, protein: 3.5, carbs: 4.7, fat: 3.3 }, source: 'Veritabanı' },
  { id: 'tr_sogus', name: 'Söğüş (Domates, Salatalık, Biber)', category: 'Sebze', cookingState: 'unknown', servingSizeGrams: 150, per100g: { kcal: 20, protein: 0.9, carbs: 4.1, fat: 0.2 }, source: 'Veritabanı' },
  { id: 'tr_whey', name: 'Whey Protein Tozu (1 Ölçek 30g)', category: 'Supplement', cookingState: 'unknown', servingSizeGrams: 30, per100g: { kcal: 390, protein: 78.0, carbs: 7.5, fat: 5.5 }, source: 'Veritabanı' },
  { id: 'tr_zeytinyagi', name: 'Zeytinyağı', category: 'Yağ', cookingState: 'unknown', servingSizeGrams: 15, per100g: { kcal: 884, protein: 0, carbs: 0, fat: 100 }, source: 'Veritabanı', isLiquid: true, defaultVolumeMl: 15 },
  { id: 'tr_tereyagi', name: 'Tereyağı', category: 'Yağ', cookingState: 'unknown', servingSizeGrams: 15, per100g: { kcal: 717, protein: 0.9, carbs: 0.1, fat: 81 }, source: 'Veritabanı' },
  { id: 'tr_ayran', name: 'Ayran', category: 'İçecek', cookingState: 'unknown', servingSizeGrams: 250, per100g: { kcal: 36, protein: 1.8, carbs: 2.2, fat: 2.0 }, source: 'Veritabanı', isLiquid: true, defaultVolumeMl: 250 },
  { id: 'tr_sut_laktozsuz', name: 'Laktozsuz Süt', category: 'İçecek', cookingState: 'unknown', servingSizeGrams: 200, per100g: { kcal: 46, protein: 3.2, carbs: 4.8, fat: 1.5 }, source: 'Veritabanı', isLiquid: true, defaultVolumeMl: 200 },
  { id: 'tr_kefir', name: 'Kefir (Sade)', category: 'İçecek', cookingState: 'unknown', servingSizeGrams: 250, per100g: { kcal: 54, protein: 3.3, carbs: 4.4, fat: 2.5 }, source: 'Veritabanı', isLiquid: true, defaultVolumeMl: 250 },
  { id: 'tr_kola_zero', name: 'Şekersiz Kola', category: 'İçecek', cookingState: 'unknown', servingSizeGrams: 330, per100g: { kcal: 0.2, protein: 0, carbs: 0, fat: 0 }, source: 'Veritabanı', isLiquid: true, defaultVolumeMl: 330 }
];

function isLikelyForeignNoise(name: string): boolean {
  const n = normalizeTr(name);
  return (
    n.includes('schoko') ||
    n.includes('bio ') ||
    n.includes('weisbrot') ||
    n.includes('kase') && !n.includes('pilav') && !n.includes('corba')
  );
}

export async function searchFoodDatabase(params: { query?: string; barcode?: string; onlyLiquids?: boolean }) {
  const qNorm = params.query ? normalizeTr(params.query) : '';
  let matches = LOCAL_TURKISH_FOOD_CATALOG.filter((item) => {
    if (params.onlyLiquids && !item.isLiquid && item.category !== 'İçecek') return false;
    if (!qNorm) return true;
    return normalizeTr(item.name).includes(qNorm) || normalizeTr(item.category).includes(qNorm);
  });

  if (matches.length === 0 && (params.query || params.barcode)) {
    try {
      const sp = new URLSearchParams();
      if (params.query) sp.set('query', params.query);
      if (params.barcode) sp.set('barcode', params.barcode);
      const res = await fetch(`/api/food-search?${sp.toString()}`, {
        headers: { 'x-app-password': getStoredPassword() }
      });
      if (res.ok) {
        const data = await res.json();
        const remote = Array.isArray(data.results) ? data.results : [];
        matches = remote
          .filter((r: any) => !isLikelyForeignNoise(r.name || ''))
          .slice(0, 8)
          .map((r: any, idx: number) => ({
            id: r.id || `tr_rem_${idx}`,
            name: r.name || params.query || 'Ürün',
            brand: r.brand || '',
            category: r.category || 'Veritabanı',
            cookingState: (r.cookingState as CookingState) || 'unknown',
            servingSizeGrams: Number(r.servingSizeGrams) || 100,
            per100g: r.per100g || { kcal: 0, protein: 0, carbs: 0, fat: 0 },
            source: 'Veritabanı' as DataSourceType,
            isLiquid: Boolean(r.isLiquid),
            defaultVolumeMl: r.defaultVolumeMl
          }));
      }
    } catch {}
  }
  return matches;
}

export function compressImageToBase64(file: File, maxDim = 768): Promise<{ base64: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        canvas.width = width;
        canvas.height = height;
        canvas.getContext('2d')?.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
        resolve({ base64: dataUrl.split(',')[1], mimeType: 'image/jpeg' });
      };
      img.onerror = () => reject(new Error('Görsel çözümlenemedi.'));
      img.src = e.target?.result as string;
    };
    reader.onerror = () => reject(new Error('Dosya okunamadı.'));
    reader.readAsDataURL(file);
  });
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve((reader.result as string).split(',')[1]);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

export function calculateTdeeStats(profile: UserProfile) {
  const w = profile.weightKg || 0;
  const h = profile.heightCm || 0;
  const a = profile.age || 0;
  const bmr =
    w > 0 && h > 0 && a > 0
      ? profile.gender === 'male'
        ? 10 * w + 6.25 * h - 5 * a + 5
        : 10 * w + 6.25 * h - 5 * a - 161
      : 0;
  const mult: Record<UserProfile['activityLevel'], number> = {
    sedentary: 1.2,
    light: 1.375,
    moderate: 1.55,
    active: 1.725,
    very_active: 1.9
  };
  const calculatedTdeeKcal = Math.round(bmr * (mult[profile.activityLevel] || 1.55));
  const targetKcal =
    profile.customCalorieTarget && profile.customCalorieTarget > 0
      ? Math.round(profile.customCalorieTarget)
      : profile.aiTdeeEstimate?.estimatedTdeeKcal || calculatedTdeeKcal;
  return {
    bmrKcal: Math.round(bmr),
    calculatedTdeeKcal,
    targetKcal,
    proteinGrams: Math.round((targetKcal * (profile.macroRatios.proteinPct / 100)) / 4),
    carbsGrams: Math.round((targetKcal * (profile.macroRatios.carbsPct / 100)) / 4),
    fatGrams: Math.round((targetKcal * (profile.macroRatios.fatPct / 100)) / 9)
  };
}

export async function estimateTdeeWithAi(params: {
  profile: UserProfile;
  recentWorkouts: WorkoutEntry[];
  extraNotes?: string;
  signal?: AbortSignal;
}): Promise<AiTdeeEstimate> {
  const base = calculateTdeeStats(params.profile);
  const weeklyBurn = params.recentWorkouts.reduce((acc, w) => acc + (w.estimatedCalories || 0), 0);
  return {
    estimatedTdeeKcal: Math.round(base.calculatedTdeeKcal + weeklyBurn * 0.25),
    bmrKcal: base.bmrKcal,
    reasoning: 'Profil ve antrenman yüküne göre hesaplandı.',
    updatedAt: Date.now()
  };
}

export async function generateProgressAiReview(params: {
  period: 'daily' | 'weekly';
  profile: UserProfile;
  foodLogs: FoodLogEntry[];
  workouts: WorkoutEntry[];
  measurements: BodyMeasurement[];
  signal?: AbortSignal;
}): Promise<ProgressAiReview> {
  const stats = calculateTdeeStats(params.profile);
  const days = params.period === 'daily' ? 1 : 7;
  const avgKcal = Math.round(params.foodLogs.reduce((s, f) => s + f.kcal, 0) / days);
  const avgProtein = Math.round(params.foodLogs.reduce((s, f) => s + f.protein, 0) / days);
  return {
    period: params.period,
    generatedAt: Date.now(),
    summary:
      params.period === 'daily'
        ? `Bugün ${avgKcal} kcal ve ${avgProtein}g protein alındı.`
        : `Son 7 günde ortalama ${avgKcal} kcal ve ${avgProtein}g protein alındı.`,
    highlights: [`Hedef: ${stats.targetKcal} kcal`, `Protein Hedefi: ${stats.proteinGrams}g`],
    adjustments: [avgProtein < stats.proteinGrams ? 'Protein alımını artır.' : 'Protein dengeli.']
  };
}