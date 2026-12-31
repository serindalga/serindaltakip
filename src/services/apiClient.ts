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

// Aktif AI istekleri (Fotoğraf, Yazı, Spor, TDEE, Gelişim) için tek denetleyici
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
    const cleanup = () => {
      signal?.removeEventListener('abort', onAbort);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export async function callAiApi(
  payload: any,
  options?: { signal?: AbortSignal; timeoutMs?: number; maxRetries?: number }
) {
  const timeoutMs = options?.timeoutMs ?? 35000;
  const maxRetries = options?.maxRetries ?? 2;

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
          await sleep(900 * (attempt + 1), options?.signal);
          continue;
        }
        throw new Error(
          is503
            ? 'AI modeli şu an yoğun (503). Birkaç saniye sonra tekrar dene veya manuel/veritabanı kullan.'
            : msg
        );
      }
      return data;
    } catch (err: any) {
      lastError = err;
      if (err?.name === 'AbortError') {
        throw new Error('İşlem durduruldu.');
      }
      if (attempt < maxRetries) {
        await sleep(700 * (attempt + 1), options?.signal);
        continue;
      }
      throw err;
    } finally {
      window.clearTimeout(timeoutId);
      if (options?.signal) {
        options.signal.removeEventListener('abort', onExternalAbort);
      }
    }
  }
  throw lastError;
}

export interface PortionPreset {
  label: string;
  grams: number;
}

export const PORTION_PRESETS: PortionPreset[] = [
  { label: '50g', grams: 50 },
  { label: '100g', grams: 100 },
  { label: '150g', grams: 150 },
  { label: '200g', grams: 200 },
  { label: '250g', grams: 250 },
  { label: '300g', grams: 300 },
  { label: '400g', grams: 400 },
  { label: '500g', grams: 500 },
  { label: '1 kase (220g)', grams: 220 },
  { label: '1 porsiyon (180g)', grams: 180 },
  { label: '1 ölçek (30g)', grams: 30 }
];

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

// Söğüş, salatalık, domates, biber, meyve, süt, yağ, toz gibi ürünlerde pişmiş/çiğ ayrımı gösterilmez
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
    'maydanoz',
    'dereotu',
    'limon',
    'havuc',
    'turp',
    'soğan',
    'sogan',
    'sarimsak',
    'elma',
    'muz',
    'portakal',
    'cilek',
    'karpuz',
    'kavun',
    'uzum',
    'armut',
    'sut',
    'ayran',
    'kefir',
    'kahve',
    'cay',
    'su ',
    'whey',
    'kazein',
    'protein tozu',
    'gainer',
    'kreatin',
    'zeytinyagi',
    'tereyagi',
    'yag',
    'peynir',
    'yogurt',
    'ekmek',
    'simit',
    'lavas',
    'bal',
    'recel'
  ];
  return !nonCookable.some((k) => n.includes(k));
}

// Et/tavuk/balık pişince su kaybeder (100g pişmiş ≈ 132g çiğ besin yoğunluğu);
// Tahıl/bakliyat pişince su çeker (100g pişmiş ≈ 0.38x çiğ besin yoğunluğu)
export function getCookingDensityMultiplier(
  name: string,
  fromState: CookingState,
  toState: CookingState
): number {
  if (fromState === toState || toState === 'unknown' || fromState === 'unknown') return 1;
  if (!supportsCookingState(name)) return 1;

  const n = normalizeTr(name);
  const isProteinMeat =
    n.includes('tavuk') ||
    n.includes('hindi') ||
    n.includes('dana') ||
    n.includes('kiyma') ||
    n.includes('bonfile') ||
    n.includes('et ') ||
    n.includes('somon') ||
    n.includes('levrek') ||
    n.includes('cupra') ||
    n.includes('balik') ||
    n.includes('kofte');

  const isGrainOrLegume =
    n.includes('pirinc') ||
    n.includes('pilav') ||
    n.includes('makarna') ||
    n.includes('bulgur') ||
    n.includes('mercimek') ||
    n.includes('nohut') ||
    n.includes('fasulye') ||
    n.includes('yulaf');

  const isPotato = n.includes('patates');

  if (isProteinMeat) {
    // Çiğ -> Pişmiş: 100g'da yoğunluk ~1.32x artar; Pişmiş -> Çiğ: ~0.76x
    return fromState === 'raw' && toState === 'cooked' ? 1.32 : 0.76;
  }
  if (isGrainOrLegume) {
    // Çiğ -> Pişmiş: 100g'da yoğunluk ~0.38x düşer; Pişmiş -> Çiğ: ~2.63x
    return fromState === 'raw' && toState === 'cooked' ? 0.38 : 2.63;
  }
  if (isPotato) {
    return fromState === 'raw' && toState === 'cooked' ? 1.12 : 0.89;
  }
  return 1;
}

export function scaleMacrosByStateAndGrams(params: {
  name: string;
  grams: number;
  basePer100g: Macros;
  baseState: CookingState;
  targetState: CookingState;
}): Macros & { effectivePer100g: Macros } {
  const mult = getCookingDensityMultiplier(params.name, params.baseState, params.targetState);
  const effectivePer100g: Macros = {
    kcal: Math.round(params.basePer100g.kcal * mult),
    protein: Number((params.basePer100g.protein * mult).toFixed(1)),
    carbs: Number((params.basePer100g.carbs * mult).toFixed(1)),
    fat: Number((params.basePer100g.fat * mult).toFixed(1))
  };
  const ratio = Math.max(0, params.grams) / 100;
  return {
    effectivePer100g,
    kcal: Math.round(effectivePer100g.kcal * ratio),
    protein: Number((effectivePer100g.protein * ratio).toFixed(1)),
    carbs: Number((effectivePer100g.carbs * ratio).toFixed(1)),
    fat: Number((effectivePer100g.fat * ratio).toFixed(1))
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
  requestedGrams?: number;
}

export const MILK_PRESETS: Record<MilkType, { label: string; per100ml: Macros }> = {
  water: { label: 'Su ile (0 kcal)', per100ml: { kcal: 0, protein: 0, carbs: 0, fat: 0 } },
  semi_skimmed: { label: 'Yarım Yağlı Süt', per100ml: { kcal: 46, protein: 3.2, carbs: 4.8, fat: 1.5 } },
  lactose_free: { label: 'Laktozsuz Süt', per100ml: { kcal: 46, protein: 3.2, carbs: 4.8, fat: 1.5 } },
  full_fat: { label: 'Tam Yağlı Süt', per100ml: { kcal: 61, protein: 3.2, carbs: 4.7, fat: 3.3 } },
  almond: { label: 'Badem Sütü (Şekersiz)', per100ml: { kcal: 13, protein: 0.4, carbs: 0.1, fat: 1.1 } },
  oat: { label: 'Yulaf Sütü', per100ml: { kcal: 45, protein: 1.0, carbs: 6.7, fat: 1.5 } },
  soy: { label: 'Soya Sütü', per100ml: { kcal: 33, protein: 3.3, carbs: 1.2, fat: 1.8 } },
  custom: { label: 'Özel Süt / Oran', per100ml: { kcal: 50, protein: 3.0, carbs: 5.0, fat: 1.8 } }
};

export function computeMilkMacros(
  milkType: MilkType,
  volumeMl: number,
  customPer100ml?: Macros
): Macros {
  const base =
    milkType === 'custom' && customPer100ml
      ? customPer100ml
      : MILK_PRESETS[milkType].per100ml;
  const ratio = Math.max(0, volumeMl) / 100;
  return {
    kcal: Math.round(base.kcal * ratio),
    protein: Number((base.protein * ratio).toFixed(1)),
    carbs: Number((base.carbs * ratio).toFixed(1)),
    fat: Number((base.fat * ratio).toFixed(1))
  };
}

export const LOCAL_TURKISH_FOOD_CATALOG: CatalogFoodItem[] = [
  { id: 'cat_tavuk_gogus_cig', name: 'Tavuk Göğsü (Çiğ)', category: 'Et & Tavuk', cookingState: 'raw', servingSizeGrams: 150, per100g: { kcal: 120, protein: 22.5, carbs: 0, fat: 2.6 }, source: 'Veritabanı' },
  { id: 'cat_tavuk_gogus_pismis', name: 'Tavuk Göğsü (Pişmiş / Izgara)', category: 'Et & Tavuk', cookingState: 'cooked', servingSizeGrams: 150, per100g: { kcal: 165, protein: 31.0, carbs: 0, fat: 3.6 }, source: 'Veritabanı' },
  { id: 'cat_hindi_gogus_cig', name: 'Hindi Göğsü (Çiğ)', category: 'Et & Tavuk', cookingState: 'raw', servingSizeGrams: 150, per100g: { kcal: 114, protein: 23.6, carbs: 0, fat: 1.5 }, source: 'Veritabanı' },
  { id: 'cat_hindi_gogus_pismis', name: 'Hindi Göğsü (Pişmiş)', category: 'Et & Tavuk', cookingState: 'cooked', servingSizeGrams: 150, per100g: { kcal: 147, protein: 30.1, carbs: 0, fat: 2.1 }, source: 'Veritabanı' },
  { id: 'cat_dana_kiyma_cig', name: 'Dana Kıyma %5 Yağlı (Çiğ)', category: 'Et & Tavuk', cookingState: 'raw', servingSizeGrams: 150, per100g: { kcal: 137, protein: 21.4, carbs: 0, fat: 5.0 }, source: 'Veritabanı' },
  { id: 'cat_dana_kiyma_pismis', name: 'Dana Kıyma %5 Yağlı (Pişmiş)', category: 'Et & Tavuk', cookingState: 'cooked', servingSizeGrams: 150, per100g: { kcal: 185, protein: 27.5, carbs: 0, fat: 7.5 }, source: 'Veritabanı' },
  { id: 'cat_somon_cig', name: 'Somon Fileto (Çiğ)', category: 'Balık', cookingState: 'raw', servingSizeGrams: 150, per100g: { kcal: 208, protein: 20.4, carbs: 0, fat: 13.4 }, source: 'Veritabanı' },
  { id: 'cat_somon_pismis', name: 'Somon Izgara (Pişmiş)', category: 'Balık', cookingState: 'cooked', servingSizeGrams: 150, per100g: { kcal: 232, protein: 25.2, carbs: 0, fat: 14.0 }, source: 'Veritabanı' },
  { id: 'cat_sogus_salata', name: 'Söğüş (Domates, Salatalık, Biber)', category: 'Sebze', cookingState: 'unknown', servingSizeGrams: 150, per100g: { kcal: 20, protein: 0.9, carbs: 4.1, fat: 0.2 }, source: 'Veritabanı' },
  { id: 'cat_pirinc_cig', name: 'Pirinç Baldo (Çiğ / Kuru)', category: 'Tahıl', cookingState: 'raw', servingSizeGrams: 100, per100g: { kcal: 360, protein: 6.8, carbs: 79.5, fat: 0.6 }, source: 'Veritabanı' },
  { id: 'cat_pirinc_pismis', name: 'Pirinç Pilavı (Pişmiş)', category: 'Tahıl', cookingState: 'cooked', servingSizeGrams: 200, per100g: { kcal: 130, protein: 2.7, carbs: 28.2, fat: 0.3 }, source: 'Veritabanı' },
  { id: 'cat_makarna_cig', name: 'Makarna (Çiğ / Kuru)', category: 'Tahıl', cookingState: 'raw', servingSizeGrams: 100, per100g: { kcal: 358, protein: 12.0, carbs: 73.0, fat: 1.5 }, source: 'Veritabanı' },
  { id: 'cat_makarna_pismis', name: 'Makarna Haşlanmış (Pişmiş)', category: 'Tahıl', cookingState: 'cooked', servingSizeGrams: 200, per100g: { kcal: 155, protein: 5.5, carbs: 30.8, fat: 0.9 }, source: 'Veritabanı' },
  { id: 'cat_whey', name: 'Whey Protein Tozu (1 Ölçek 30g)', category: 'Supplement', cookingState: 'unknown', servingSizeGrams: 30, per100g: { kcal: 390, protein: 78.0, carbs: 7.5, fat: 5.5 }, source: 'Veritabanı' },
  { id: 'cat_sut_laktozsuz', name: 'Laktozsuz Süt', category: 'İçecek & Süt', cookingState: 'unknown', servingSizeGrams: 200, per100g: { kcal: 46, protein: 3.2, carbs: 4.8, fat: 1.5 }, source: 'Veritabanı', isLiquid: true, defaultVolumeMl: 200 },
  { id: 'cat_sut_yarim', name: 'Yarım Yağlı Süt', category: 'İçecek & Süt', cookingState: 'unknown', servingSizeGrams: 200, per100g: { kcal: 46, protein: 3.2, carbs: 4.8, fat: 1.5 }, source: 'Veritabanı', isLiquid: true, defaultVolumeMl: 200 },
  { id: 'cat_sut_badem', name: 'Badem Sütü (Şekersiz)', category: 'İçecek & Süt', cookingState: 'unknown', servingSizeGrams: 200, per100g: { kcal: 13, protein: 0.4, carbs: 0.1, fat: 1.1 }, source: 'Veritabanı', isLiquid: true, defaultVolumeMl: 200 }
];

export function parseFoodSearchQuery(rawQuery: string): {
  cleanQuery: string;
  requestedGrams?: number;
  preferredState?: CookingState;
} {
  let working = rawQuery.trim();
  let requestedGrams: number | undefined;
  let preferredState: CookingState | undefined;

  const gramMatch = working.match(/(\d+(?:[.,]\d+)?)\s*(?:gr|gram|g|ml)\b/i);
  if (gramMatch) {
    requestedGrams = Math.round(parseFloat(gramMatch[1].replace(',', '.')));
    working = working.replace(gramMatch[0], ' ').trim();
  }

  const norm = normalizeTr(working);
  if (/\b(cig|kuru)\b/.test(norm)) {
    preferredState = 'raw';
    working = working.replace(/\b(çiğ|cig|kuru)\b/gi, ' ').trim();
  } else if (/\b(pismis|izgara|haslanmis|haslama|firin)\b/.test(norm)) {
    preferredState = 'cooked';
    working = working.replace(/\b(pişmiş|pismis|ızgara|izgara|haşlanmış|haslanmis|haşlama|haslama|fırın|firin)\b/gi, ' ').trim();
  }

  return {
    cleanQuery: working.replace(/\s+/g, ' ').trim() || rawQuery.trim(),
    requestedGrams,
    preferredState
  };
}

export async function searchFoodDatabase(params: { query?: string; barcode?: string }) {
  const parsed = params.query ? parseFoodSearchQuery(params.query) : { cleanQuery: '' };
  const cleanQuery = parsed.cleanQuery;
  const localMatches: CatalogFoodItem[] = [];

  if (cleanQuery) {
    const qNorm = normalizeTr(cleanQuery);
    const tokens = qNorm.split(/\s+/).filter(Boolean);
    const scored = LOCAL_TURKISH_FOOD_CATALOG.map((item) => {
      const nameNorm = normalizeTr(item.name);
      const catNorm = normalizeTr(item.category);
      let score = 0;
      if (nameNorm === qNorm) score += 120;
      else if (nameNorm.startsWith(qNorm)) score += 90;
      else if (nameNorm.includes(qNorm)) score += 65;
      if (tokens.every((t) => nameNorm.includes(t) || catNorm.includes(t))) score += 45;
      if (parsed.preferredState && item.cookingState === parsed.preferredState) score += 35;
      return { item, score };
    })
      .filter((x) => x.score >= 30)
      .sort((a, b) => b.score - a.score);

    for (const s of scored) {
      localMatches.push({ ...s.item, requestedGrams: parsed.requestedGrams });
    }
  }

  let remoteResults: any[] = [];
  try {
    const sp = new URLSearchParams();
    if (cleanQuery) sp.set('query', cleanQuery);
    if (params.barcode) sp.set('barcode', params.barcode);
    const res = await fetch(`/api/food-search?${sp.toString()}`, {
      headers: { 'x-app-password': getStoredPassword() }
    });
    if (res.ok) {
      const data = await res.json();
      remoteResults = Array.isArray(data.results) ? data.results : [];
    }
  } catch {
    // Yerel katalog yine de döner
  }

  const normalizedRemote = remoteResults.map((r: any, idx: number) => ({
    id: r.id || `remote_${idx}_${Date.now()}`,
    name: r.name || 'Ürün',
    brand: r.brand || '',
    category: r.category || 'Veritabanı',
    cookingState: (r.cookingState as CookingState) || 'unknown',
    servingSizeGrams: Number(r.servingSizeGrams) || 100,
    per100g: r.per100g || {
      kcal: Number(r.kcal) || 0,
      protein: Number(r.protein) || 0,
      carbs: Number(r.carbs) || 0,
      fat: Number(r.fat) || 0
    },
    source: (r.source as DataSourceType) || 'Veritabanı',
    isLiquid: Boolean(r.isLiquid),
    defaultVolumeMl: r.defaultVolumeMl,
    requestedGrams: parsed.requestedGrams
  }));

  const seen = new Set(localMatches.map((m) => normalizeTr(m.name)));
  return [...localMatches, ...normalizedRemote.filter((r) => !seen.has(normalizeTr(r.name)))];
}

export function compressImageToBase64(
  file: File,
  maxDim = 960
): Promise<{ base64: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        try {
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
          const ctx = canvas.getContext('2d');
          ctx?.drawImage(img, 0, 0, width, height);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
          resolve({ base64: dataUrl.split(',')[1], mimeType: 'image/jpeg' });
        } catch (err) {
          reject(err);
        }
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
    reader.onloadend = () => {
      const dataUrl = reader.result as string;
      resolve(dataUrl.split(',')[1]);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

export function calculateTdeeStats(profile: UserProfile): {
  bmrKcal: number;
  calculatedTdeeKcal: number;
  targetKcal: number;
  proteinGrams: number;
  carbsGrams: number;
  fatGrams: number;
} {
  const bmr =
    profile.gender === 'male'
      ? 10 * profile.weightKg + 6.25 * profile.heightCm - 5 * profile.age + 5
      : 10 * profile.weightKg + 6.25 * profile.heightCm - 5 * profile.age - 161;

  const multipliers: Record<UserProfile['activityLevel'], number> = {
    sedentary: 1.2,
    light: 1.375,
    moderate: 1.55,
    active: 1.725,
    very_active: 1.9
  };

  const calculatedTdeeKcal = Math.round(bmr * (multipliers[profile.activityLevel] || 1.55));
  const targetKcal =
    profile.customCalorieTarget && profile.customCalorieTarget > 0
      ? Math.round(profile.customCalorieTarget)
      : profile.aiTdeeEstimate?.estimatedTdeeKcal || calculatedTdeeKcal;

  const proteinGrams = Math.round((targetKcal * (profile.macroRatios.proteinPct / 100)) / 4);
  const carbsGrams = Math.round((targetKcal * (profile.macroRatios.carbsPct / 100)) / 4);
  const fatGrams = Math.round((targetKcal * (profile.macroRatios.fatPct / 100)) / 9);

  return {
    bmrKcal: Math.round(bmr),
    calculatedTdeeKcal,
    targetKcal,
    proteinGrams,
    carbsGrams,
    fatGrams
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

  try {
    const res = await callAiApi(
      {
        mode: 'tdee_estimate',
        profile: params.profile,
        weeklyWorkoutCalories: weeklyBurn,
        workoutCount: params.recentWorkouts.length,
        extraNotes: params.extraNotes || ''
      },
      { signal: params.signal, maxRetries: 1 }
    );
    if (res && typeof res.estimatedTdeeKcal === 'number' && res.estimatedTdeeKcal > 800) {
      return {
        estimatedTdeeKcal: Math.round(res.estimatedTdeeKcal),
        bmrKcal: Math.round(res.bmrKcal || base.bmrKcal),
        reasoning: res.reasoning || 'Profil ve antrenman yüküne göre AI tarafından hesaplandı.',
        updatedAt: Date.now()
      };
    }
  } catch (err: any) {
    if (err?.message === 'İşlem durduruldu.') throw err;
  }

  const avgDailyWorkout = params.recentWorkouts.length > 0 ? Math.round(weeklyBurn / 7) : 0;
  return {
    estimatedTdeeKcal: Math.round(base.calculatedTdeeKcal + avgDailyWorkout * 0.35),
    bmrKcal: base.bmrKcal,
    reasoning: `${params.profile.weightKg} kg, ${params.profile.heightCm} cm ve antrenman yüküne göre yerel hesaplandı.`,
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
  const totalKcal = params.foodLogs.reduce((s, f) => s + f.kcal, 0);
  const totalProtein = params.foodLogs.reduce((s, f) => s + f.protein, 0);
  const totalCarbs = params.foodLogs.reduce((s, f) => s + f.carbs, 0);
  const totalFat = params.foodLogs.reduce((s, f) => s + f.fat, 0);
  const totalBurned = params.workouts.reduce((s, w) => s + w.estimatedCalories, 0);

  try {
    const res = await callAiApi(
      {
        mode: 'progress_review',
        period: params.period,
        targetKcal: stats.targetKcal,
        targetProtein: stats.proteinGrams,
        totals: { totalKcal, totalProtein, totalCarbs, totalFat, totalBurned },
        workoutCount: params.workouts.length,
        measurements: params.measurements.slice(-5)
      },
      { signal: params.signal, maxRetries: 1 }
    );
    if (res && typeof res.summary === 'string' && res.summary.trim().length > 0) {
      return {
        period: params.period,
        generatedAt: Date.now(),
        summary: res.summary,
        highlights: Array.isArray(res.highlights) ? res.highlights : [],
        adjustments: Array.isArray(res.adjustments) ? res.adjustments : []
      };
    }
  } catch (err: any) {
    if (err?.message === 'İşlem durduruldu.') throw err;
  }

  const avgKcal = Math.round(totalKcal / days);
  const avgProtein = Math.round(totalProtein / days);
  return {
    period: params.period,
    generatedAt: Date.now(),
    summary:
      params.period === 'daily'
        ? `Bugün ${avgKcal} kcal ve ${avgProtein}g protein aldın; ${params.workouts.length} antrenmanla ${Math.round(totalBurned)} kcal yaktın.`
        : `Son 7 günde günlük ortalama ${avgKcal} kcal ve ${avgProtein}g protein ile ilerledin.`,
    highlights: [
      `Hedef: ${stats.targetKcal} kcal | Fark: ${avgKcal - stats.targetKcal >= 0 ? '+' : ''}${avgKcal - stats.targetKcal} kcal`,
      `Protein hedefi: ${stats.proteinGrams}g | Fark: ${avgProtein - stats.proteinGrams >= 0 ? '+' : ''}${avgProtein - stats.proteinGrams}g`
    ],
    adjustments: [
      avgProtein < stats.proteinGrams - 15
        ? `Protein açığını kapatmak için +${Math.round(stats.proteinGrams - avgProtein)}g protein ekle.`
        : 'Protein hedefin dengeli.'
    ]
  };
}