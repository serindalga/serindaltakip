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

// 2. fotoğraf seçildiğinde önceki takılan isteği iptal etmek için denetleyici
let activePhotoController: AbortController | null = null;

export function cancelPhotoAnalysis(): void {
  if (activePhotoController) {
    activePhotoController.abort();
    activePhotoController = null;
  }
}

export function startPhotoAnalysisSignal(): AbortSignal {
  cancelPhotoAnalysis();
  activePhotoController = new AbortController();
  return activePhotoController.signal;
}

export async function callAiApi(
  payload: any,
  options?: { signal?: AbortSignal; timeoutMs?: number }
) {
  const timeoutMs = options?.timeoutMs ?? 45000;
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

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'AI isteği başarısız oldu.');
    }
    return data;
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new Error('Analiz iptal edildi veya zaman aşımına uğradı.');
    }
    throw err;
  } finally {
    window.clearTimeout(timeoutId);
    if (options?.signal) {
      options.signal.removeEventListener('abort', onExternalAbort);
    }
  }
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

export const MILK_PRESETS: Record<
  MilkType,
  { label: string; per100ml: Macros }
> = {
  water: {
    label: 'Su',
    per100ml: { kcal: 0, protein: 0, carbs: 0, fat: 0 }
  },
  semi_skimmed: {
    label: 'Yarım Yağlı Süt',
    per100ml: { kcal: 46, protein: 3.2, carbs: 4.8, fat: 1.5 }
  },
  full_fat: {
    label: 'Tam Yağlı Süt',
    per100ml: { kcal: 61, protein: 3.2, carbs: 4.7, fat: 3.3 }
  },
  lactose_free: {
    label: 'Laktozsuz Süt',
    per100ml: { kcal: 46, protein: 3.2, carbs: 4.8, fat: 1.5 }
  },
  almond: {
    label: 'Badem Sütü (Şekersiz)',
    per100ml: { kcal: 13, protein: 0.4, carbs: 0.1, fat: 1.1 }
  },
  oat: {
    label: 'Yulaf Sütü',
    per100ml: { kcal: 45, protein: 1.0, carbs: 6.7, fat: 1.5 }
  },
  soy: {
    label: 'Soya Sütü',
    per100ml: { kcal: 33, protein: 3.3, carbs: 1.2, fat: 1.8 }
  },
  custom: {
    label: 'Özel Süt / Oran',
    per100ml: { kcal: 50, protein: 3.0, carbs: 5.0, fat: 1.8 }
  }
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

// Genişletilmiş çiğ / pişmiş Türk mutfağı ve sporcu gıdaları veritabanı (100g / 100ml değerleri)
export const LOCAL_TURKISH_FOOD_CATALOG: CatalogFoodItem[] = [
  // Et & Tavuk & Balık (Çiğ ve Pişmiş ayrı)
  { id: 'cat_tavuk_gogus_cig', name: 'Tavuk Göğsü (Çiğ)', category: 'Et & Tavuk', cookingState: 'raw', servingSizeGrams: 100, per100g: { kcal: 120, protein: 22.5, carbs: 0, fat: 2.6 }, source: 'Veritabanı' },
  { id: 'cat_tavuk_gogus_pismis', name: 'Tavuk Göğsü (Pişmiş / Izgara)', category: 'Et & Tavuk', cookingState: 'cooked', servingSizeGrams: 100, per100g: { kcal: 165, protein: 31.0, carbs: 0, fat: 3.6 }, source: 'Veritabanı' },
  { id: 'cat_tavuk_gogus_haslama', name: 'Tavuk Göğsü (Haşlanmış)', category: 'Et & Tavuk', cookingState: 'cooked', servingSizeGrams: 100, per100g: { kcal: 151, protein: 29.0, carbs: 0, fat: 3.2 }, source: 'Veritabanı' },
  { id: 'cat_tavuk_but_cig', name: 'Tavuk But Derisiz (Çiğ)', category: 'Et & Tavuk', cookingState: 'raw', servingSizeGrams: 100, per100g: { kcal: 121, protein: 19.7, carbs: 0, fat: 4.1 }, source: 'Veritabanı' },
  { id: 'cat_tavuk_but_pismis', name: 'Tavuk But Derisiz (Pişmiş)', category: 'Et & Tavuk', cookingState: 'cooked', servingSizeGrams: 100, per100g: { kcal: 179, protein: 26.0, carbs: 0, fat: 7.5 }, source: 'Veritabanı' },
  { id: 'cat_tavuk_kanat_pismis', name: 'Tavuk Kanat Izgara (Pişmiş)', category: 'Et & Tavuk', cookingState: 'cooked', servingSizeGrams: 100, per100g: { kcal: 254, protein: 23.8, carbs: 0, fat: 17.1 }, source: 'Veritabanı' },
  { id: 'cat_hindi_gogus_cig', name: 'Hindi Göğsü (Çiğ)', category: 'Et & Tavuk', cookingState: 'raw', servingSizeGrams: 100, per100g: { kcal: 114, protein: 23.6, carbs: 0, fat: 1.5 }, source: 'Veritabanı' },
  { id: 'cat_hindi_gogus_pismis', name: 'Hindi Göğsü (Pişmiş)', category: 'Et & Tavuk', cookingState: 'cooked', servingSizeGrams: 100, per100g: { kcal: 147, protein: 30.1, carbs: 0, fat: 2.1 }, source: 'Veritabanı' },
  { id: 'cat_dana_kiyma_yagsiz_cig', name: 'Dana Kıyma %5 Yağlı (Çiğ)', category: 'Et & Tavuk', cookingState: 'raw', servingSizeGrams: 100, per100g: { kcal: 137, protein: 21.4, carbs: 0, fat: 5.0 }, source: 'Veritabanı' },
  { id: 'cat_dana_kiyma_yagsiz_pismis', name: 'Dana Kıyma %5 Yağlı (Pişmiş)', category: 'Et & Tavuk', cookingState: 'cooked', servingSizeGrams: 100, per100g: { kcal: 185, protein: 27.5, carbs: 0, fat: 7.5 }, source: 'Veritabanı' },
  { id: 'cat_dana_kiyma_orta_cig', name: 'Dana Kıyma %15 Yağlı (Çiğ)', category: 'Et & Tavuk', cookingState: 'raw', servingSizeGrams: 100, per100g: { kcal: 215, protein: 18.6, carbs: 0, fat: 15.0 }, source: 'Veritabanı' },
  { id: 'cat_dana_kiyma_orta_pismis', name: 'Dana Kıyma %15 Yağlı (Pişmiş)', category: 'Et & Tavuk', cookingState: 'cooked', servingSizeGrams: 100, per100g: { kcal: 250, protein: 25.5, carbs: 0, fat: 15.8 }, source: 'Veritabanı' },
  { id: 'cat_dana_bonfile_cig', name: 'Dana Bonfile / Antrikot Yağsız (Çiğ)', category: 'Et & Tavuk', cookingState: 'raw', servingSizeGrams: 100, per100g: { kcal: 143, protein: 21.8, carbs: 0, fat: 5.6 }, source: 'Veritabanı' },
  { id: 'cat_dana_bonfile_pismis', name: 'Dana Bonfile Izgara (Pişmiş)', category: 'Et & Tavuk', cookingState: 'cooked', servingSizeGrams: 100, per100g: { kcal: 201, protein: 28.9, carbs: 0, fat: 8.7 }, source: 'Veritabanı' },
  { id: 'cat_izgara_kofte', name: 'Izgara Dana Köfte (Pişmiş)', category: 'Et & Tavuk', cookingState: 'cooked', servingSizeGrams: 100, per100g: { kcal: 245, protein: 20.5, carbs: 6.2, fat: 15.2 }, source: 'Veritabanı' },
  { id: 'cat_somon_cig', name: 'Somon Fileto (Çiğ)', category: 'Balık', cookingState: 'raw', servingSizeGrams: 100, per100g: { kcal: 208, protein: 20.4, carbs: 0, fat: 13.4 }, source: 'Veritabanı' },
  { id: 'cat_somon_pismis', name: 'Somon Izgara / Fırın (Pişmiş)', category: 'Balık', cookingState: 'cooked', servingSizeGrams: 100, per100g: { kcal: 232, protein: 25.2, carbs: 0, fat: 14.0 }, source: 'Veritabanı' },
  { id: 'cat_ton_baligi_light', name: 'Ton Balığı Light Süzülmüş', category: 'Balık', cookingState: 'cooked', servingSizeGrams: 100, per100g: { kcal: 108, protein: 24.5, carbs: 0, fat: 1.0 }, source: 'Veritabanı' },
  { id: 'cat_ton_baligi_zeytinyagli', name: 'Ton Balığı Zeytinyağlı Süzülmüş', category: 'Balık', cookingState: 'cooked', servingSizeGrams: 100, per100g: { kcal: 192, protein: 25.0, carbs: 0, fat: 10.2 }, source: 'Veritabanı' },
  { id: 'cat_levrek_pismis', name: 'Levrek Izgara (Pişmiş)', category: 'Balık', cookingState: 'cooked', servingSizeGrams: 100, per100g: { kcal: 124, protein: 23.6, carbs: 0, fat: 2.6 }, source: 'Veritabanı' },
  { id: 'cat_cupra_pismis', name: 'Çipura Izgara (Pişmiş)', category: 'Balık', cookingState: 'cooked', servingSizeGrams: 100, per100g: { kcal: 135, protein: 22.8, carbs: 0, fat: 4.3 }, source: 'Veritabanı' },

  // Yumurta & Süt Ürünleri
  { id: 'cat_yumurta_butun', name: 'Yumurta Bütün (Haşlanmış / Pişmiş)', category: 'Yumurta & Süt', cookingState: 'cooked', servingSizeGrams: 60, per100g: { kcal: 155, protein: 12.6, carbs: 1.1, fat: 10.6 }, source: 'Veritabanı' },
  { id: 'cat_yumurta_beyazi', name: 'Yumurta Beyazı (Pişmiş)', category: 'Yumurta & Süt', cookingState: 'cooked', servingSizeGrams: 35, per100g: { kcal: 52, protein: 10.9, carbs: 0.7, fat: 0.2 }, source: 'Veritabanı' },
  { id: 'cat_yumurta_sarisi', name: 'Yumurta Sarısı', category: 'Yumurta & Süt', cookingState: 'cooked', servingSizeGrams: 18, per100g: { kcal: 322, protein: 15.9, carbs: 3.6, fat: 26.5 }, source: 'Veritabanı' },
  { id: 'cat_lor_peyniri', name: 'Lor Peyniri (Yağsız / Kahvaltılık)', category: 'Yumurta & Süt', cookingState: 'unknown', servingSizeGrams: 100, per100g: { kcal: 98, protein: 17.5, carbs: 3.2, fat: 1.5 }, source: 'Veritabanı' },
  { id: 'cat_suzme_peynir', name: 'Süzme Beyaz Peynir', category: 'Yumurta & Süt', cookingState: 'unknown', servingSizeGrams: 50, per100g: { kcal: 235, protein: 14.5, carbs: 3.0, fat: 18.2 }, source: 'Veritabanı' },
  { id: 'cat_kasar_peyniri', name: 'Kaşar Peyniri', category: 'Yumurta & Süt', cookingState: 'unknown', servingSizeGrams: 40, per100g: { kcal: 353, protein: 25.0, carbs: 1.8, fat: 27.2 }, source: 'Veritabanı' },
  { id: 'cat_suzme_yogurt', name: 'Süzme Yoğurt', category: 'Yumurta & Süt', cookingState: 'unknown', servingSizeGrams: 150, per100g: { kcal: 118, protein: 8.5, carbs: 4.5, fat: 7.2 }, source: 'Veritabanı' },
  { id: 'cat_yogurt_yarim', name: 'Yarım Yağlı Yoğurt', category: 'Yumurta & Süt', cookingState: 'unknown', servingSizeGrams: 200, per100g: { kcal: 56, protein: 4.3, carbs: 5.5, fat: 1.8 }, source: 'Veritabanı' },

  // Tahıllar & Bakliyat (Çiğ kuru ağırlık ve Pişmiş ayrı!)
  { id: 'cat_pirinc_baldo_cig', name: 'Pirinç Baldo / Osmancık (Çiğ / Kuru)', category: 'Tahıl & Karbonhidrat', cookingState: 'raw', servingSizeGrams: 100, per100g: { kcal: 360, protein: 6.8, carbs: 79.5, fat: 0.6 }, source: 'Veritabanı' },
  { id: 'cat_pirinc_basmati_cig', name: 'Basmati Pirinç (Çiğ / Kuru)', category: 'Tahıl & Karbonhidrat', cookingState: 'raw', servingSizeGrams: 100, per100g: { kcal: 356, protein: 7.5, carbs: 78.0, fat: 0.8 }, source: 'Veritabanı' },
  { id: 'cat_pirinc_pilavi_yagsiz', name: 'Pirinç Pilavı Yağsız / Haşlanmış (Pişmiş)', category: 'Tahıl & Karbonhidrat', cookingState: 'cooked', servingSizeGrams: 200, per100g: { kcal: 130, protein: 2.7, carbs: 28.2, fat: 0.3 }, source: 'Veritabanı' },
  { id: 'cat_pirinc_pilavi_tereyagli', name: 'Pirinç Pilavı Tereyağlı (Pişmiş)', category: 'Tahıl & Karbonhidrat', cookingState: 'cooked', servingSizeGrams: 200, per100g: { kcal: 168, protein: 2.8, carbs: 28.5, fat: 4.6 }, source: 'Veritabanı' },
  { id: 'cat_bulgur_cig', name: 'Pilavlık Bulgur (Çiğ / Kuru)', category: 'Tahıl & Karbonhidrat', cookingState: 'raw', servingSizeGrams: 100, per100g: { kcal: 342, protein: 12.3, carbs: 75.9, fat: 1.3 }, source: 'Veritabanı' },
  { id: 'cat_bulgur_pilavi_pismis', name: 'Bulgur Pilavı (Pişmiş)', category: 'Tahıl & Karbonhidrat', cookingState: 'cooked', servingSizeGrams: 200, per100g: { kcal: 118, protein: 3.6, carbs: 21.8, fat: 1.9 }, source: 'Veritabanı' },
  { id: 'cat_makarna_cig', name: 'Makarna (Çiğ / Kuru)', category: 'Tahıl & Karbonhidrat', cookingState: 'raw', servingSizeGrams: 100, per100g: { kcal: 358, protein: 12.0, carbs: 73.0, fat: 1.5 }, source: 'Veritabanı' },
  { id: 'cat_makarna_haslanmis', name: 'Makarna Sade Haşlanmış (Pişmiş)', category: 'Tahıl & Karbonhidrat', cookingState: 'cooked', servingSizeGrams: 200, per100g: { kcal: 155, protein: 5.5, carbs: 30.8, fat: 0.9 }, source: 'Veritabanı' },
  { id: 'cat_makarna_soslu', name: 'Makarna Salçalı / Yağlı (Pişmiş)', category: 'Tahıl & Karbonhidrat', cookingState: 'cooked', servingSizeGrams: 250, per100g: { kcal: 178, protein: 5.4, carbs: 31.2, fat: 3.5 }, source: 'Veritabanı' },
  { id: 'cat_yulaf_ezmesi', name: 'Yulaf Ezmesi (Çiğ / Kuru)', category: 'Tahıl & Karbonhidrat', cookingState: 'raw', servingSizeGrams: 80, per100g: { kcal: 379, protein: 13.2, carbs: 67.7, fat: 6.5 }, source: 'Veritabanı' },
  { id: 'cat_pirinc_unu', name: 'Pirinç Unu (Cream of Rice)', category: 'Tahıl & Karbonhidrat', cookingState: 'raw', servingSizeGrams: 60, per100g: { kcal: 366, protein: 6.0, carbs: 80.1, fat: 1.4 }, source: 'Veritabanı' },
  { id: 'cat_tam_bugday_ekmek', name: 'Tam Buğday Ekmeği', category: 'Tahıl & Karbonhidrat', cookingState: 'cooked', servingSizeGrams: 50, per100g: { kcal: 247, protein: 9.8, carbs: 43.5, fat: 3.2 }, source: 'Veritabanı' },
  { id: 'cat_beyaz_ekmek', name: 'Beyaz Ekmek / Somun', category: 'Tahıl & Karbonhidrat', cookingState: 'cooked', servingSizeGrams: 50, per100g: { kcal: 265, protein: 8.5, carbs: 50.6, fat: 2.5 }, source: 'Veritabanı' },
  { id: 'cat_lavas', name: 'Lavaş Ekmeği', category: 'Tahıl & Karbonhidrat', cookingState: 'cooked', servingSizeGrams: 70, per100g: { kcal: 278, protein: 8.4, carbs: 54.0, fat: 2.6 }, source: 'Veritabanı' },
  { id: 'cat_patates_cig', name: 'Patates (Çiğ)', category: 'Sebze & Kök', cookingState: 'raw', servingSizeGrams: 200, per100g: { kcal: 77, protein: 2.0, carbs: 17.5, fat: 0.1 }, source: 'Veritabanı' },
  { id: 'cat_patates_haslama', name: 'Patates Haşlanmış / Fırın (Pişmiş)', category: 'Sebze & Kök', cookingState: 'cooked', servingSizeGrams: 200, per100g: { kcal: 87, protein: 1.9, carbs: 20.1, fat: 0.1 }, source: 'Veritabanı' },
  { id: 'cat_tatli_patates_cig', name: 'Tatlı Patates (Çiğ)', category: 'Sebze & Kök', cookingState: 'raw', servingSizeGrams: 200, per100g: { kcal: 86, protein: 1.6, carbs: 20.1, fat: 0.1 }, source: 'Veritabanı' },
  { id: 'cat_tatli_patates_pismis', name: 'Tatlı Patates Fırın / Haşlanmış (Pişmiş)', category: 'Sebze & Kök', cookingState: 'cooked', servingSizeGrams: 200, per100g: { kcal: 90, protein: 2.0, carbs: 20.7, fat: 0.1 }, source: 'Veritabanı' },
  { id: 'cat_kirmizi_mercimek_cig', name: 'Kırmızı Mercimek (Çiğ / Kuru)', category: 'Bakliyat', cookingState: 'raw', servingSizeGrams: 100, per100g: { kcal: 352, protein: 24.6, carbs: 60.1, fat: 1.1 }, source: 'Veritabanı' },
  { id: 'cat_yesil_mercimek_haslanmis', name: 'Yeşil Mercimek Haşlanmış (Pişmiş)', category: 'Bakliyat', cookingState: 'cooked', servingSizeGrams: 150, per100g: { kcal: 116, protein: 9.0, carbs: 20.1, fat: 0.4 }, source: 'Veritabanı' },
  { id: 'cat_nohut_cig', name: 'Nohut (Çiğ / Kuru)', category: 'Bakliyat', cookingState: 'raw', servingSizeGrams: 100, per100g: { kcal: 364, protein: 19.3, carbs: 60.7, fat: 6.0 }, source: 'Veritabanı' },
  { id: 'cat_nohut_haslanmis', name: 'Nohut Haşlanmış (Pişmiş)', category: 'Bakliyat', cookingState: 'cooked', servingSizeGrams: 150, per100g: { kcal: 164, protein: 8.9, carbs: 27.4, fat: 2.6 }, source: 'Veritabanı' },
  { id: 'cat_kuru_fasulye_haslanmis', name: 'Kuru Fasulye Haşlanmış (Pişmiş)', category: 'Bakliyat', cookingState: 'cooked', servingSizeGrams: 150, per100g: { kcal: 127, protein: 8.7, carbs: 22.8, fat: 0.5 }, source: 'Veritabanı' },

  // Supplementler & Protein Tozları
  { id: 'cat_whey_protein', name: 'Whey Protein Tozu (1 Ölçek ~30g)', category: 'Supplement', cookingState: 'unknown', servingSizeGrams: 30, per100g: { kcal: 390, protein: 78.0, carbs: 7.5, fat: 5.5 }, source: 'Veritabanı' },
  { id: 'cat_izole_whey', name: 'İzole Whey Protein Tozu', category: 'Supplement', cookingState: 'unknown', servingSizeGrams: 30, per100g: { kcal: 365, protein: 85.0, carbs: 2.5, fat: 1.5 }, source: 'Veritabanı' },
  { id: 'cat_kazein_protein', name: 'Kazein Protein Tozu', category: 'Supplement', cookingState: 'unknown', servingSizeGrams: 30, per100g: { kcal: 370, protein: 76.0, carbs: 8.0, fat: 3.0 }, source: 'Veritabanı' },
  { id: 'cat_gainer', name: 'Mass Gainer / Karbonhidrat Tozu', category: 'Supplement', cookingState: 'unknown', servingSizeGrams: 100, per100g: { kcal: 382, protein: 16.0, carbs: 74.0, fat: 2.5 }, source: 'Veritabanı' },

  // Sağlıklı Yağlar, Kuruyemiş & Meyve
  { id: 'cat_zeytinyagi', name: 'Zeytinyağı', category: 'Yağ & Kuruyemiş', cookingState: 'unknown', servingSizeGrams: 10, per100g: { kcal: 884, protein: 0, carbs: 0, fat: 100 }, source: 'Veritabanı' },
  { id: 'cat_tereyagi', name: 'Tereyağı', category: 'Yağ & Kuruyemiş', cookingState: 'unknown', servingSizeGrams: 10, per100g: { kcal: 717, protein: 0.9, carbs: 0.1, fat: 81.1 }, source: 'Veritabanı' },
  { id: 'cat_fistik_ezmesi', name: 'Fıstık Ezmesi (%100 Şekersiz)', category: 'Yağ & Kuruyemiş', cookingState: 'unknown', servingSizeGrams: 20, per100g: { kcal: 588, protein: 25.1, carbs: 20.0, fat: 50.4 }, source: 'Veritabanı' },
  { id: 'cat_badem_cig', name: 'Çiğ Badem', category: 'Yağ & Kuruyemiş', cookingState: 'raw', servingSizeGrams: 25, per100g: { kcal: 579, protein: 21.2, carbs: 21.6, fat: 49.9 }, source: 'Veritabanı' },
  { id: 'cat_ceviz', name: 'Ceviz İçi', category: 'Yağ & Kuruyemiş', cookingState: 'raw', servingSizeGrams: 25, per100g: { kcal: 654, protein: 15.2, carbs: 13.7, fat: 65.2 }, source: 'Veritabanı' },
  { id: 'cat_findik_cig', name: 'Çiğ Fındık', category: 'Yağ & Kuruyemiş', cookingState: 'raw', servingSizeGrams: 25, per100g: { kcal: 628, protein: 15.0, carbs: 16.7, fat: 60.8 }, source: 'Veritabanı' },
  { id: 'cat_avokado', name: 'Avokado', category: 'Meyve & Sebze', cookingState: 'raw', servingSizeGrams: 100, per100g: { kcal: 160, protein: 2.0, carbs: 8.5, fat: 14.7 }, source: 'Veritabanı' },
  { id: 'cat_muz', name: 'Muz (Soyulmuş)', category: 'Meyve & Sebze', cookingState: 'raw', servingSizeGrams: 120, per100g: { kcal: 89, protein: 1.1, carbs: 22.8, fat: 0.3 }, source: 'Veritabanı' },
  { id: 'cat_elma', name: 'Elma', category: 'Meyve & Sebze', cookingState: 'raw', servingSizeGrams: 150, per100g: { kcal: 52, protein: 0.3, carbs: 13.8, fat: 0.2 }, source: 'Veritabanı' },
  { id: 'cat_brokoli_pismis', name: 'Brokoli Haşlanmış / Buharda (Pişmiş)', category: 'Meyve & Sebze', cookingState: 'cooked', servingSizeGrams: 150, per100g: { kcal: 35, protein: 2.4, carbs: 7.2, fat: 0.4 }, source: 'Veritabanı' },

  // Ev Yemekleri & Dışarı Yemekleri
  { id: 'cat_mercimek_corbasi', name: 'Mercimek Çorbası', category: 'Türk Mutfağı', cookingState: 'cooked', servingSizeGrams: 250, per100g: { kcal: 62, protein: 3.1, carbs: 8.5, fat: 1.7 }, source: 'Veritabanı', isLiquid: true, defaultVolumeMl: 250 },
  { id: 'cat_menemen', name: 'Menemen', category: 'Türk Mutfağı', cookingState: 'cooked', servingSizeGrams: 250, per100g: { kcal: 112, protein: 6.4, carbs: 4.2, fat: 7.8 }, source: 'Veritabanı' },
  { id: 'cat_kuru_fasulye_yemek', name: 'Etli / Salçalı Kuru Fasulye Yemeği', category: 'Türk Mutfağı', cookingState: 'cooked', servingSizeGrams: 250, per100g: { kcal: 138, protein: 7.8, carbs: 15.2, fat: 5.1 }, source: 'Veritabanı' },
  { id: 'cat_tavuk_sote', name: 'Tavuk Sote (Sebzeli)', category: 'Türk Mutfağı', cookingState: 'cooked', servingSizeGrams: 220, per100g: { kcal: 134, protein: 16.5, carbs: 4.5, fat: 5.4 }, source: 'Veritabanı' },
  { id: 'cat_et_sote', name: 'Et Sote', category: 'Türk Mutfağı', cookingState: 'cooked', servingSizeGrams: 200, per100g: { kcal: 186, protein: 19.2, carbs: 4.0, fat: 10.2 }, source: 'Veritabanı' },
  { id: 'cat_lahmacun', name: 'Lahmacun (1 Adet ~130g)', category: 'Türk Mutfağı', cookingState: 'cooked', servingSizeGrams: 130, per100g: { kcal: 225, protein: 10.5, carbs: 30.2, fat: 6.8 }, source: 'Veritabanı' },
  { id: 'cat_tavuk_doner_durum', name: 'Tavuk Döner Dürüm', category: 'Türk Mutfağı', cookingState: 'cooked', servingSizeGrams: 260, per100g: { kcal: 218, protein: 14.5, carbs: 23.0, fat: 7.4 }, source: 'Veritabanı' },
  { id: 'cat_et_doner_porsiyon', name: 'Et Döner Porsiyon (Sade)', category: 'Türk Mutfağı', cookingState: 'cooked', servingSizeGrams: 150, per100g: { kcal: 268, protein: 24.0, carbs: 2.0, fat: 18.2 }, source: 'Veritabanı' },
  { id: 'cat_simit', name: 'Susamlı Simit (1 Adet ~100g)', category: 'Fırın & Kahvaltı', cookingState: 'cooked', servingSizeGrams: 100, per100g: { kcal: 276, protein: 9.2, carbs: 51.5, fat: 3.6 }, source: 'Veritabanı' },

  // İçecekler & Sütler (100ml bazında)
  { id: 'cat_sut_yarim', name: 'Yarım Yağlı Süt', category: 'İçecek & Süt', cookingState: 'unknown', servingSizeGrams: 200, per100g: { kcal: 46, protein: 3.2, carbs: 4.8, fat: 1.5 }, source: 'Veritabanı', isLiquid: true, defaultVolumeMl: 200 },
  { id: 'cat_sut_laktozsuz', name: 'Laktozsuz Süt', category: 'İçecek & Süt', cookingState: 'unknown', servingSizeGrams: 200, per100g: { kcal: 46, protein: 3.2, carbs: 4.8, fat: 1.5 }, source: 'Veritabanı', isLiquid: true, defaultVolumeMl: 200 },
  { id: 'cat_sut_tam', name: 'Tam Yağlı Süt', category: 'İçecek & Süt', cookingState: 'unknown', servingSizeGrams: 200, per100g: { kcal: 61, protein: 3.2, carbs: 4.7, fat: 3.3 }, source: 'Veritabanı', isLiquid: true, defaultVolumeMl: 200 },
  { id: 'cat_sut_badem', name: 'Badem Sütü (Şekersiz)', category: 'İçecek & Süt', cookingState: 'unknown', servingSizeGrams: 200, per100g: { kcal: 13, protein: 0.4, carbs: 0.1, fat: 1.1 }, source: 'Veritabanı', isLiquid: true, defaultVolumeMl: 200 },
  { id: 'cat_sut_yulaf', name: 'Yulaf Sütü', category: 'İçecek & Süt', cookingState: 'unknown', servingSizeGrams: 200, per100g: { kcal: 45, protein: 1.0, carbs: 6.7, fat: 1.5 }, source: 'Veritabanı', isLiquid: true, defaultVolumeMl: 200 },
  { id: 'cat_ayran', name: 'Ayran', category: 'İçecek & Süt', cookingState: 'unknown', servingSizeGrams: 200, per100g: { kcal: 37, protein: 1.9, carbs: 2.8, fat: 2.0 }, source: 'Veritabanı', isLiquid: true, defaultVolumeMl: 200 },
  { id: 'cat_kefir', name: 'Sade Kefir', category: 'İçecek & Süt', cookingState: 'unknown', servingSizeGrams: 200, per100g: { kcal: 52, protein: 3.3, carbs: 4.5, fat: 2.2 }, source: 'Veritabanı', isLiquid: true, defaultVolumeMl: 200 },
  { id: 'cat_latte_yarim', name: 'Caffe Latte (Yarım Yağlı Sütlü)', category: 'İçecek & Süt', cookingState: 'unknown', servingSizeGrams: 250, per100g: { kcal: 42, protein: 2.9, carbs: 4.3, fat: 1.4 }, source: 'Veritabanı', isLiquid: true, defaultVolumeMl: 250 },
  { id: 'cat_filtre_kahve', name: 'Filtre Kahve / Americano (Sade)', category: 'İçecek & Süt', cookingState: 'unknown', servingSizeGrams: 250, per100g: { kcal: 2, protein: 0.1, carbs: 0.3, fat: 0 }, source: 'Veritabanı', isLiquid: true, defaultVolumeMl: 250 }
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
  } else if (/\b(pismis|izgara|haslanmis|haslama|firin|kizarmis)\b/.test(norm)) {
    preferredState = 'cooked';
    working = working.replace(/\b(pişmiş|pismis|ızgara|izgara|haşlanmış|haslanmis|haşlama|haslama|fırın|firin)\b/gi, ' ').trim();
  }

  working = working.replace(/\s+/g, ' ').trim();
  return {
    cleanQuery: working || rawQuery.trim(),
    requestedGrams,
    preferredState
  };
}

export async function searchFoodDatabase(params: { query?: string; barcode?: string }) {
  const parsed = params.query ? parseFoodSearchQuery(params.query) : { cleanQuery: '' };
  const cleanQuery = parsed.cleanQuery;

  // Yerel Türk mutfağı + çiğ/pişmiş kataloğunda akıllı eşleştirme ve sıralama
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

      const allTokensMatch = tokens.every((t) => nameNorm.includes(t) || catNorm.includes(t));
      if (allTokensMatch) score += 45;
      else {
        const partial = tokens.filter((t) => nameNorm.includes(t)).length;
        score += partial * 15;
      }

      if (parsed.preferredState && item.cookingState === parsed.preferredState) {
        score += 35;
      }

      return { item, score };
    })
      .filter((x) => x.score >= 30)
      .sort((a, b) => b.score - a.score);

    for (const s of scored) {
      localMatches.push({
        ...s.item,
        requestedGrams: parsed.requestedGrams
      });
    }
  }

  // Sunucu veritabanı aramasını da çağır (varsa birleştir)
  let remoteResults: any[] = [];
  try {
    const sp = new URLSearchParams();
    if (cleanQuery) sp.set('query', cleanQuery);
    if (params.barcode) sp.set('barcode', params.barcode);

    const res = await fetch(`/api/food-search?${sp.toString()}`, {
      headers: {
        'x-app-password': getStoredPassword()
      }
    });
    if (res.ok) {
      const data = await res.json();
      remoteResults = Array.isArray(data.results) ? data.results : [];
    }
  } catch {
    // Uzak arama başarısız olsa bile yerel katalog sonuçları kesintisiz döner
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

  const seenNames = new Set(localMatches.map((m) => normalizeTr(m.name)));
  const merged = [
    ...localMatches,
    ...normalizedRemote.filter((r) => !seenNames.has(normalizeTr(r.name)))
  ];

  return merged;
}

// iPhone fotoğraflarını hızlı ve düşük kotayla göndermek için sıkıştırma
export function compressImageToBase64(
  file: File,
  maxDim = 1024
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
          const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
          resolve({
            base64: dataUrl.split(',')[1],
            mimeType: 'image/jpeg'
          });
        } catch (err) {
          reject(err);
        }
      };
      img.onerror = () => reject(new Error('Görsel çözümlenemedi.'));
      img.src = e.target?.result as string;
    };
    reader.onerror = () => reject(new Error('Dosya okunamadı.'));
    reader.onabort = () => reject(new Error('Dosya okuma iptal edildi.'));
    reader.readAsDataURL(file);
  });
}

// Ses kaydını Base64'e çevirme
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

// TDEE ve Makro Hesaplayıcı (Sıfır sapmalı tek kaynak)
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

// Protein, Karbonhidrat veya Yağ gramı değiştirildiğinde kalori ve yüzdeleri hatasız günceller
export function recalculateMacrosFromGrams(params: {
  proteinGrams: number;
  carbsGrams: number;
  fatGrams: number;
  lockedKcal?: number;
  changedMacro: 'protein' | 'carbs' | 'fat';
}): {
  kcal: number;
  proteinGrams: number;
  carbsGrams: number;
  fatGrams: number;
  macroRatios: { proteinPct: number; carbsPct: number; fatPct: number };
} {
  let p = Math.max(0, Math.round(params.proteinGrams));
  let c = Math.max(0, Math.round(params.carbsGrams));
  let f = Math.max(0, Math.round(params.fatGrams));

  if (params.lockedKcal && params.lockedKcal > 0) {
    const target = Math.round(params.lockedKcal);
    if (params.changedMacro === 'protein' || params.changedMacro === 'fat') {
      const remaining = Math.max(0, target - p * 4 - f * 9);
      c = Math.round(remaining / 4);
    } else {
      const remaining = Math.max(0, target - p * 4 - c * 4);
      f = Math.round(remaining / 9);
    }
  }

  const kcal = Math.max(1, Math.round(p * 4 + c * 4 + f * 9));
  const proteinPct = Math.round(((p * 4) / kcal) * 100);
  const fatPct = Math.round(((f * 9) / kcal) * 100);
  const carbsPct = Math.max(0, 100 - proteinPct - fatPct);

  return {
    kcal,
    proteinGrams: p,
    carbsGrams: c,
    fatGrams: f,
    macroRatios: {
      proteinPct,
      carbsPct,
      fatPct
    }
  };
}

export async function estimateTdeeWithAi(params: {
  profile: UserProfile;
  recentWorkouts: WorkoutEntry[];
  extraNotes?: string;
}): Promise<AiTdeeEstimate> {
  const base = calculateTdeeStats(params.profile);
  const weeklyBurn = params.recentWorkouts.reduce((acc, w) => acc + (w.estimatedCalories || 0), 0);

  try {
    const res = await callAiApi({
      mode: 'tdee_estimate',
      profile: params.profile,
      weeklyWorkoutCalories: weeklyBurn,
      workoutCount: params.recentWorkouts.length,
      extraNotes: params.extraNotes || ''
    });

    if (res && typeof res.estimatedTdeeKcal === 'number' && res.estimatedTdeeKcal > 800) {
      return {
        estimatedTdeeKcal: Math.round(res.estimatedTdeeKcal),
        bmrKcal: Math.round(res.bmrKcal || base.bmrKcal),
        reasoning: res.reasoning || 'Profil ve antrenman yoğunluğuna göre AI tarafından hesaplandı.',
        updatedAt: Date.now()
      };
    }
  } catch {
    // /api/ai bu modu desteklemiyorsa yerel akıllı formül devreye girer
  }

  const avgDailyWorkout = params.recentWorkouts.length > 0 ? Math.round(weeklyBurn / 7) : 0;
  const refined = Math.round(base.calculatedTdeeKcal + avgDailyWorkout * 0.35);

  return {
    estimatedTdeeKcal: refined,
    bmrKcal: base.bmrKcal,
    reasoning: `${params.profile.weightKg} kg, ${params.profile.heightCm} cm ve son antrenman yüküne (${avgDailyWorkout} kcal/gün ek aktivite) göre hesaplandı.`,
    updatedAt: Date.now()
  };
}

export async function generateProgressAiReview(params: {
  period: 'daily' | 'weekly';
  profile: UserProfile;
  foodLogs: FoodLogEntry[];
  workouts: WorkoutEntry[];
  measurements: BodyMeasurement[];
}): Promise<ProgressAiReview> {
  const stats = calculateTdeeStats(params.profile);
  const days = params.period === 'daily' ? 1 : 7;
  const totalKcal = params.foodLogs.reduce((s, f) => s + f.kcal, 0);
  const totalProtein = params.foodLogs.reduce((s, f) => s + f.protein, 0);
  const totalCarbs = params.foodLogs.reduce((s, f) => s + f.carbs, 0);
  const totalFat = params.foodLogs.reduce((s, f) => s + f.fat, 0);
  const totalBurned = params.workouts.reduce((s, w) => s + w.estimatedCalories, 0);

  try {
    const res = await callAiApi({
      mode: 'progress_review',
      period: params.period,
      targetKcal: stats.targetKcal,
      targetProtein: stats.proteinGrams,
      totals: { totalKcal, totalProtein, totalCarbs, totalFat, totalBurned },
      workoutCount: params.workouts.length,
      measurements: params.measurements.slice(-5)
    });

    if (res && typeof res.summary === 'string' && res.summary.trim().length > 0) {
      return {
        period: params.period,
        generatedAt: Date.now(),
        summary: res.summary,
        highlights: Array.isArray(res.highlights) ? res.highlights : [],
        adjustments: Array.isArray(res.adjustments) ? res.adjustments : []
      };
    }
  } catch {
    // Yerel analiz özeti ile kesintisiz yanıt ver
  }

  const avgKcal = Math.round(totalKcal / days);
  const avgProtein = Math.round(totalProtein / days);
  const kcalDiff = avgKcal - stats.targetKcal;
  const proteinDiff = avgProtein - stats.proteinGrams;

  const highlights: string[] = [
    `Ortalama alım: ${avgKcal} kcal/gün (Hedef: ${stats.targetKcal} kcal, fark: ${kcalDiff >= 0 ? '+' : ''}${kcalDiff} kcal).`,
    `Ortalama protein: ${avgProtein}g/gün (Hedef: ${stats.proteinGrams}g, fark: ${proteinDiff >= 0 ? '+' : ''}${proteinDiff}g).`,
    `Kayıtlı antrenman: ${params.workouts.length} seans, toplam tahmini harcama ${Math.round(totalBurned)} kcal.`
  ];

  const adjustments: string[] = [];
  if (proteinDiff < -15) {
    adjustments.push(`Günlük protein hedefine ulaşmak için öğünlere +${Math.abs(proteinDiff)}g protein (ör. 100-150g tavuk göğsü veya 1 ölçek whey) ekle.`);
  } else {
    adjustments.push('Protein alımın hedef aralığında; kas koruma ve toparlanma için bu ritmi koru.');
  }

  if (kcalDiff > 250) {
    adjustments.push('Kalori alımı hedefin üzerinde; yağ ve basit karbonhidrat porsiyonlarını bir miktar kısabilirsin.');
  } else if (kcalDiff < -300) {
    adjustments.push('Kalori açığı yüksek görünüyor; performans düşüşü yaşamamak için temiz karbonhidrat ekleyebilirsin.');
  } else {
    adjustments.push('Kalori dengesi hedef çizgisine çok yakın, istikrarlı gidiyorsun.');
  }

  return {
    period: params.period,
    generatedAt: Date.now(),
    summary:
      params.period === 'daily'
        ? `Bugün ${avgKcal} kcal ve ${avgProtein}g protein aldın; ${params.workouts.length} antrenmanla ${Math.round(totalBurned)} kcal yaktın.`
        : `Son 7 günde günlük ortalama ${avgKcal} kcal ve ${avgProtein}g protein ile ilerledin; toplam ${params.workouts.length} antrenman tamamladın.`,
    highlights,
    adjustments
  };
}