export interface PortionUnit {
  name: string;
  gramsOrMl: number;
}

export interface OfflineFoodItem {
  id: string;
  name: string;
  brand: string;
  source: 'Veritabanı' | 'AI Tahmini' | 'Etiket';
  isLiquid?: boolean;
  estimated?: boolean;
  servingSizeGrams: number;
  aliases?: string[];
  enQuery?: string;
  categoryHint?: string;
  per100g: {
    kcal: number;
    protein: number;
    carbs: number;
    fat: number;
  };
}

const CACHE_KEY = 'makrotakip_food_cache_v1';

const RAW_ENTRIES: [string, string, number, number, number, number, boolean?, string?, string?, boolean?][] = [
  // Patates türleri
  ['Patates (Çiğ)', 'Manav', 77, 2.0, 17.5, 0.1, false, 'potato raw patates', 'potato', false],
  ['Haşlanmış Patates', 'Ev Yapımı', 87, 1.9, 20.1, 0.1, false, 'boiled potato patates haslama', 'potato', false],
  ['Patates Püresi', 'Ev Yapımı', 113, 2.0, 17.3, 4.2, false, 'mashed potato pure', 'potato_mash', true],
  ['Patates Kızartması', 'Türk Mutfağı', 312, 3.4, 41.4, 14.7, false, 'french fries patates tava', 'potato_fries', true],

  // Küçük taneli meyveler (adet, kase, gram)
  ['Çilek', 'Manav', 32, 0.7, 7.7, 0.3, false, 'strawberry cilek', 'strawberry', false],
  ['Kiraz', 'Manav', 63, 1.1, 16.0, 0.2, false, 'cherry kiraz', 'berry', false],
  ['Vişne', 'Manav', 50, 1.0, 12.2, 0.3, false, 'sour cherry visne', 'berry', false],
  ['Üzüm', 'Manav', 69, 0.7, 18.1, 0.2, false, 'grapes uzum', 'berry', false],
  ['Ahududu', 'Manav', 52, 1.2, 11.9, 0.7, false, 'raspberry ahududu', 'berry', false],
  ['Yaban Mersini', 'Manav', 57, 0.7, 14.5, 0.3, false, 'blueberry yaban mersini', 'berry', false],
  ['Böğürtlen', 'Manav', 43, 1.4, 9.6, 0.5, false, 'blackberry bogurtlen', 'berry', false],
  ['Dut', 'Manav', 43, 1.4, 9.8, 0.4, false, 'mulberry dut', 'berry', false],
  ['Nar', 'Manav', 83, 1.7, 18.7, 1.2, false, 'pomegranate nar', 'berry', false],

  // Tane ile yenen meyveler (küçük/orta/büyük adet ve gram)
  ['Elma', 'Manav', 52, 0.3, 13.8, 0.2, false, 'apple elma', 'piece', false],
  ['Muz', 'Manav', 89, 1.1, 22.8, 0.3, false, 'banana muz', 'piece', false],
  ['Portakal', 'Manav', 47, 0.9, 11.8, 0.1, false, 'orange portakal', 'piece', false],
  ['Mandalina', 'Manav', 53, 0.8, 13.3, 0.3, false, 'tangerine mandalina', 'piece', false],
  ['Armut', 'Manav', 57, 0.4, 15.2, 0.1, false, 'pear armut', 'piece', false],
  ['Şeftali', 'Manav', 39, 0.9, 9.5, 0.3, false, 'peach seftali', 'piece', false],
  ['Kayısı', 'Manav', 48, 1.4, 11.1, 0.4, false, 'apricot kayisi', 'piece', false],
  ['İncir', 'Manav', 74, 0.8, 19.2, 0.3, false, 'fig incir', 'piece', false],
  ['Hurma', 'Manav', 277, 1.8, 75.0, 0.2, false, 'dates hurma', 'piece', false],
  ['Kivi', 'Manav', 61, 1.1, 14.7, 0.5, false, 'kiwi kivi', 'piece', false],
  ['Limon', 'Manav', 29, 1.1, 9.3, 0.3, false, 'lemon limon', 'piece', false],
  ['Avokado', 'Manav', 160, 2.0, 8.5, 14.7, false, 'avocado avokado', 'piece', false],
  ['Greyfurt', 'Manav', 42, 0.8, 10.7, 0.1, false, 'grapefruit greyfurt', 'piece', false],
  ['Ayva', 'Manav', 57, 0.4, 15.3, 0.1, false, 'quince ayva', 'piece', false],
  ['Erik', 'Manav', 46, 0.7, 11.4, 0.3, false, 'plum erik', 'piece', false],
  ['Kuru Kayısı', 'Kuruyemişçi', 241, 3.4, 62.6, 0.5, false, 'dried apricot kuru kayisi', 'piece', false],
  ['Kuru İncir', 'Kuruyemişçi', 249, 3.3, 63.9, 0.9, false, 'dried fig kuru incir', 'piece', false],
  ['Karpuz', 'Manav', 30, 0.6, 7.6, 0.2, false, 'watermelon karpuz', 'dish', false],
  ['Kavun', 'Manav', 34, 0.8, 8.2, 0.2, false, 'melon kavun', 'dish', false],
  ['Ananas', 'Manav', 50, 0.5, 13.1, 0.1, false, 'pineapple ananas', 'dish', false],

  // Tane ile yenen sebzeler (küçük/orta/büyük adet ve gram)
  ['Domates', 'Manav', 18, 0.9, 3.9, 0.2, false, 'tomato domates', 'piece', false],
  ['Salatalık', 'Manav', 15, 0.7, 3.6, 0.1, false, 'cucumber salatalik hiyar', 'piece', false],
  ['Soğan', 'Manav', 40, 1.1, 9.3, 0.1, false, 'onion sogan', 'piece', false],
  ['Sarımsak', 'Manav', 149, 6.4, 33.1, 0.5, false, 'garlic sarimsak', 'piece', false],
  ['Havuç', 'Manav', 41, 0.9, 9.6, 0.2, false, 'carrot havuc', 'piece', false],
  ['Sivri Biber', 'Manav', 20, 0.9, 4.6, 0.2, false, 'green pepper biber', 'piece', false],
  ['Kapya Biber', 'Manav', 31, 1.0, 6.0, 0.3, false, 'red pepper kapya', 'piece', false],
  ['Patlıcan', 'Manav', 25, 1.0, 5.9, 0.2, false, 'eggplant patlican', 'piece', false],
  ['Kabak', 'Manav', 17, 1.2, 3.1, 0.3, false, 'zucchini kabak', 'piece', false],
  ['Enginar', 'Manav', 47, 3.3, 10.5, 0.2, false, 'artichoke enginar', 'piece', false],
  ['Turp', 'Manav', 16, 0.7, 3.4, 0.1, false, 'radish turp', 'piece', false],

  // Yapraklı sebzeler (kase, gram)
  ['Ispanak', 'Manav', 23, 2.9, 3.6, 0.4, false, 'spinach ispanak', 'leafy', false],
  ['Marul', 'Manav', 15, 1.4, 2.9, 0.2, false, 'lettuce marul kivircik', 'leafy', false],
  ['Roka', 'Manav', 25, 2.6, 3.7, 0.7, false, 'arugula roka', 'leafy', false],
  ['Maydanoz', 'Manav', 36, 3.0, 6.3, 0.8, false, 'parsley maydanoz', 'leafy', false],
  ['Dereotu', 'Manav', 43, 3.5, 7.0, 1.1, false, 'dill dereotu', 'leafy', false],
  ['Semizotu', 'Manav', 20, 2.0, 3.4, 0.1, false, 'purslane semizotu', 'leafy', false],
  ['Taze Nane', 'Manav', 44, 3.3, 8.4, 0.7, false, 'mint nane', 'leafy', false],
  ['Pazı', 'Manav', 19, 1.8, 3.7, 0.2, false, 'chard pazi', 'leafy', false],
  ['Kereviz Sapı', 'Manav', 16, 0.7, 3.0, 0.2, false, 'celery kereviz', 'leafy', false],

  // Diğer sebzeler (kase / adet / gram)
  ['Pırasa', 'Manav', 61, 1.5, 14.2, 0.3, false, 'leek pirasa', 'piece', false],
  ['Brokoli', 'Manav', 34, 2.8, 6.6, 0.4, false, 'broccoli brokoli', 'leafy', false],
  ['Karnabahar', 'Manav', 25, 1.9, 5.0, 0.3, false, 'cauliflower karnabahar', 'leafy', false],
  ['Beyaz Lahana', 'Manav', 25, 1.3, 5.8, 0.1, false, 'cabbage lahana', 'leafy', false],
  ['Mor Lahana', 'Manav', 31, 1.4, 7.4, 0.2, false, 'red cabbage mor lahana', 'leafy', false],
  ['Taze Fasulye', 'Manav', 31, 1.8, 7.0, 0.1, false, 'green beans taze fasulye', 'leafy', false],
  ['Bamya', 'Manav', 33, 1.9, 7.5, 0.2, false, 'okra bamya', 'leafy', false],
  ['Bezelye', 'Manav', 81, 5.4, 14.5, 0.4, false, 'peas bezelye', 'berry', false],
  ['Mantar', 'Manav', 22, 3.1, 3.3, 0.3, false, 'mushroom mantar', 'berry', false],
  ['Kereviz', 'Manav', 42, 1.5, 9.2, 0.3, false, 'celeriac kereviz', 'piece', false],

  // Süt, Peynir, Kahvaltılık
  ['Yumurta', 'Market', 143, 12.6, 0.7, 9.5, false, 'egg yumurta', 'piece', false],
  ['Beyaz Peynir', 'Market', 289, 22.5, 1.5, 21.0, false, 'feta cheese beyaz peynir', 'cheese', false],
  ['Kaşar Peyniri', 'Market', 404, 27.0, 1.2, 31.0, false, 'kashar cheese kasar', 'cheese', false],
  ['Lor Peyniri', 'Market', 110, 17.0, 3.5, 2.8, false, 'curd cheese lor', 'cheese', false],
  ['Süzme Peynir', 'Market', 250, 16.0, 3.0, 19.0, false, 'cream cheese suzme', 'cheese', false],
  ['Siyah Zeytin', 'Market', 207, 1.6, 4.0, 20.0, false, 'black olives zeytin', 'nuts', false],
  ['Yeşil Zeytin', 'Market', 145, 1.0, 3.8, 15.0, false, 'green olives zeytin', 'nuts', false],
  ['Süzme Bal', 'Market', 304, 0.3, 82.4, 0.0, false, 'honey bal', 'oil', false],
  ['Çilek Reçeli', 'Market', 250, 0.4, 65.0, 0.1, false, 'jam recel', 'oil', false],
  ['Tahin', 'Market', 595, 17.0, 21.2, 53.8, false, 'tahini tahin', 'oil', false],
  ['Pekmez', 'Market', 290, 0.4, 73.0, 0.1, false, 'molasses pekmez', 'oil', false],
  ['Tam Yağlı Süt', 'Market', 61, 3.2, 4.7, 3.3, true, 'whole milk sut', 'drink', false],
  ['Laktozsuz Süt', 'Market', 48, 3.2, 4.8, 1.6, true, 'lactose free milk sut', 'drink', false],
  ['Yağsız Süt', 'Market', 35, 3.4, 5.0, 0.1, true, 'skim milk sut', 'drink', false],
  ['Yoğurt', 'Market', 63, 3.8, 4.7, 3.3, false, 'yogurt yogurt', 'dish', false],
  ['Süzme Yoğurt', 'Market', 115, 8.5, 4.0, 7.0, false, 'greek yogurt suzme', 'dish', false],
  ['Ayran', 'Market', 37, 2.0, 2.6, 1.9, true, 'ayran yogurt drink', 'drink', false],
  ['Kefir', 'Market', 52, 3.3, 4.5, 2.2, true, 'kefir drink', 'drink', false],
  ['Tereyağı', 'Market', 717, 0.9, 0.1, 81.1, false, 'butter tereyag', 'oil', false],
  ['Zeytinyağı', 'Market', 884, 0.0, 0.0, 100.0, false, 'olive oil zeytinyag', 'oil', false],
  ['Ayçiçek Yağı', 'Market', 884, 0.0, 0.0, 100.0, false, 'sunflower oil yag', 'oil', false],

  // Ekmek, Tahıl, Kuruyemiş, Protein Tozu
  ['Simit', 'Fırın', 290, 9.5, 55.0, 4.2, false, 'sesame bread simit', 'piece', false],
  ['Beyaz Ekmek', 'Fırın', 265, 8.5, 50.0, 3.2, false, 'white bread ekmek', 'bread', false],
  ['Tam Buğday Ekmeği', 'Fırın', 247, 10.5, 43.0, 3.4, false, 'whole wheat bread ekmek', 'bread', false],
  ['Çavdar Ekmeği', 'Fırın', 259, 8.8, 48.3, 3.3, false, 'rye bread ekmek', 'bread', false],
  ['Lavaş', 'Fırın', 295, 9.0, 56.0, 3.5, false, 'lavash flatbread', 'bread', false],
  ['Yulaf Ezmesi', 'Market', 372, 13.5, 60.0, 7.0, false, 'oats yulaf', 'dish', false],
  ['Pirinç', 'Market', 360, 7.0, 79.0, 0.6, false, 'rice pirinc', 'dish', false],
  ['Bulgur', 'Market', 342, 12.3, 75.9, 1.3, false, 'bulgur', 'dish', false],
  ['Makarna', 'Market', 355, 12.5, 72.0, 1.8, false, 'pasta makarna', 'dish', false],
  ['Kuru Fasulye', 'Market', 333, 21.0, 60.0, 1.2, false, 'white beans fasulye', 'dish', false],
  ['Nohut', 'Market', 364, 19.0, 61.0, 6.0, false, 'chickpeas nohut', 'dish', false],
  ['Kırmızı Mercimek', 'Market', 352, 24.6, 63.0, 1.1, false, 'red lentils mercimek', 'dish', false],
  ['Ceviz', 'Kuruyemişçi', 654, 15.2, 13.7, 65.2, false, 'walnuts ceviz', 'nuts', false],
  ['Badem', 'Kuruyemişçi', 579, 21.2, 21.6, 49.9, false, 'almonds badem', 'nuts', false],
  ['Fındık', 'Kuruyemişçi', 628, 15.0, 16.7, 60.8, false, 'hazelnuts findik', 'nuts', false],
  ['Antep Fıstığı', 'Kuruyemişçi', 562, 20.2, 27.5, 45.4, false, 'pistachio fistik', 'nuts', false],
  ['Yer Fıstığı Ezmesi', 'Market', 588, 25.0, 20.0, 50.0, false, 'peanut butter fistik ezmesi', 'oil', false],
  ['Whey Protein Tozu', 'Supplement', 395, 78.0, 6.5, 6.0, false, 'whey protein powder', 'protein', false],

  // Et, Tavuk, Balık
  ['Tavuk Göğsü', 'Kasap', 165, 31.0, 0.0, 3.6, false, 'chicken breast tavuk', 'meat', false],
  ['Tavuk But', 'Kasap', 177, 19.8, 0.0, 10.3, false, 'chicken thigh tavuk', 'meat', false],
  ['Dana Kıyma', 'Kasap', 250, 17.2, 0.0, 20.0, false, 'ground beef kiyma', 'meat', false],
  ['Dana Biftek', 'Kasap', 210, 26.0, 0.0, 11.5, false, 'beef steak biftek', 'meat', false],
  ['Kuzu Pirzola', 'Kasap', 282, 25.6, 0.0, 19.2, false, 'lamb chops pirzola', 'meat', false],
  ['Somon', 'Balıkçı', 208, 20.4, 0.0, 13.4, false, 'salmon somon', 'meat', false],
  ['Levrek', 'Balıkçı', 124, 23.6, 0.0, 2.6, false, 'sea bass levrek', 'meat', false],
  ['Hamsi', 'Balıkçı', 131, 20.4, 0.0, 4.8, false, 'anchovy hamsi', 'meat', false],
  ['Ton Balığı', 'Market', 116, 25.5, 0.0, 0.8, false, 'tuna ton baligi', 'meat', false],

  // Türk Mutfağı (tahmini)
  ['Mercimek Çorbası', 'Türk Mutfağı', 72, 3.8, 10.5, 1.6, true, 'lentil soup corba', 'soup', true],
  ['Ezogelin Çorbası', 'Türk Mutfağı', 78, 3.6, 11.8, 1.9, true, 'soup corba', 'soup', true],
  ['Yayla Çorbası', 'Türk Mutfağı', 65, 2.9, 7.4, 2.5, true, 'yogurt soup yayla', 'soup', true],
  ['Tarhana Çorbası', 'Türk Mutfağı', 76, 3.1, 11.0, 2.1, true, 'tarhana soup', 'soup', true],
  ['Pirinç Pilavı', 'Türk Mutfağı', 148, 2.7, 28.5, 2.4, false, 'rice pilaf pilav', 'dish', true],
  ['Bulgur Pilavı', 'Türk Mutfağı', 132, 3.6, 22.0, 3.2, false, 'bulgur pilaf pilav', 'dish', true],
  ['Kuru Fasulye Yemeği', 'Türk Mutfağı', 142, 8.2, 14.5, 5.4, false, 'bean stew kuru fasulye', 'dish', true],
  ['Nohut Yemeği', 'Türk Mutfağı', 148, 7.8, 16.2, 5.6, false, 'chickpea stew nohut', 'dish', true],
  ['Karnıyarık', 'Türk Mutfağı', 136, 6.4, 7.8, 8.6, false, 'stuffed eggplant karniyarik', 'dish', true],
  ['Zeytinyağlı Taze Fasulye', 'Türk Mutfağı', 82, 1.7, 6.5, 5.4, false, 'olive oil beans taze fasulye', 'dish', true],
  ['Yaprak Sarma', 'Türk Mutfağı', 155, 3.2, 16.5, 8.4, false, 'stuffed grape leaves sarma', 'dish', true],
  ['Biber Dolması', 'Türk Mutfağı', 124, 5.2, 11.8, 6.1, false, 'stuffed peppers dolma', 'dish', true],
  ['Izgara Köfte', 'Türk Mutfağı', 238, 19.5, 6.2, 14.8, false, 'meatballs kofte', 'meat', true],
  ['Menemen', 'Türk Mutfağı', 122, 6.8, 5.2, 8.2, false, 'menemen eggs', 'dish', true],
  ['Mantı', 'Türk Mutfağı', 198, 7.6, 26.5, 6.8, false, 'manti dumplings', 'dish', true],
  ['Lahmacun', 'Türk Mutfağı', 225, 9.8, 26.0, 8.8, false, 'lahmacun', 'piece', true],
  ['İskender Kebap', 'Türk Mutfağı', 215, 13.5, 14.0, 11.5, false, 'iskender kebab', 'meat', true],
  ['Tavuk Döner Dürüm', 'Türk Mutfağı', 210, 14.2, 20.5, 7.8, false, 'chicken doner durum', 'meat', true],
  ['Çoban Salata', 'Türk Mutfağı', 64, 1.3, 4.8, 4.4, false, 'salad salata', 'dish', true],
  ['Cacık', 'Türk Mutfağı', 56, 3.0, 3.8, 3.1, true, 'cacik yogurt', 'soup', true],
  ['Sütlaç', 'Türk Mutfağı', 138, 3.4, 22.5, 3.8, false, 'rice pudding sutlac', 'dish', true]
];

export const TURKISH_OFFLINE_FOODS: OfflineFoodItem[] = RAW_ENTRIES.map(
  ([name, brand, kcal, protein, carbs, fat, isLiquid, aliases, categoryHint, estimated], idx) => ({
    id: `tr_offline_${idx}`,
    name,
    brand,
    source: 'Veritabanı',
    isLiquid: Boolean(isLiquid),
    estimated: Boolean(estimated),
    servingSizeGrams: 100,
    aliases: aliases ? aliases.split(' ') : [],
    categoryHint,
    per100g: { kcal, protein, carbs, fat }
  })
);

const CATALOG_HINT_MAP = new Map<string, string>(
  TURKISH_OFFLINE_FOODS.map((item) => [normalizeSearchText(item.name), item.categoryHint || ''])
);

export function normalizeSearchText(s: string): string {
  return (s || '')
    .toLowerCase()
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ı/g, 'i')
    .replace(/İ/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function cleanFoodName(raw: string): string {
  return (raw || 'Besin')
    .replace(/\([^)]*(?:adet|gram|gr|g|ml|porsiyon|dilim|tabak|kase|bardak|ölçek|kaşık)[^)]*\)/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function inferPieceGrams(name: string): number {
  if (name.includes('yumurta')) return 60;
  if (name.includes('simit')) return 90;
  if (name.includes('muz')) return 120;
  if (name.includes('elma') || name.includes('armut') || name.includes('seftali') || name.includes('portakal')) return 150;
  if (name.includes('mandalina')) return 85;
  if (name.includes('domates')) return 130;
  if (name.includes('salatalik') || name.includes('hiyar')) return 120;
  if (name.includes('sogan') || name.includes('patlican') || name.includes('kabak')) return 160;
  if (name.includes('havuc') || name.includes('biber') || name.includes('kapya')) return 90;
  if (name.includes('incir')) return 55;
  if (name.includes('kayisi')) return 35;
  if (name.includes('hurma')) return 12;
  if (name.includes('kivi')) return 75;
  if (name.includes('limon')) return 65;
  if (name.includes('avokado')) return 170;
  if (name.includes('sarimsak')) return 5;
  if (name.includes('zeytin')) return 4;
  if (name.includes('ceviz')) return 5;
  if (name.includes('badem') || name.includes('findik') || name.includes('fistik')) return 1.5;
  return 100;
}

// TEK ÖLÇÜ FONKSİYONU
export function resolveFoodPortions(params: {
  name: string;
  categoryHint?: string;
  pieceGrams?: number;
  servingGrams?: number;
  isLiquid?: boolean;
}): { isLiquid: boolean; units: PortionUnit[] } {
  const cleaned = cleanFoodName(params.name);
  const n = normalizeSearchText(cleaned);
  const hint = params.categoryHint || CATALOG_HINT_MAP.get(n) || '';

  if (n.includes('pure') || hint === 'potato_mash') {
    return {
      isLiquid: false,
      units: [
        { name: 'porsiyon', gramsOrMl: params.servingGrams || 180 },
        { name: 'yemek kaşığı', gramsOrMl: 30 },
        { name: 'gram', gramsOrMl: 1 }
      ]
    };
  }
  if (n.includes('kizartma') || n.includes('fries') || hint === 'potato_fries') {
    return {
      isLiquid: false,
      units: [
        { name: 'porsiyon', gramsOrMl: params.servingGrams || 150 },
        { name: 'tabak', gramsOrMl: 250 },
        { name: 'gram', gramsOrMl: 1 }
      ]
    };
  }
  if (n.includes('patates') || hint === 'potato') {
    const mid = params.pieceGrams || 150;
    return {
      isLiquid: false,
      units: [
        { name: 'küçük adet', gramsOrMl: Math.round(mid * 0.7) },
        { name: 'orta adet', gramsOrMl: mid },
        { name: 'büyük adet', gramsOrMl: Math.round(mid * 1.4) },
        { name: 'gram', gramsOrMl: 1 }
      ]
    };
  }
  if (
    hint === 'strawberry' ||
    hint === 'berry' ||
    n.includes('cilek') ||
    n.includes('kiraz') ||
    n.includes('visne') ||
    n.includes('uzum') ||
    n.includes('ahududu') ||
    n.includes('yaban mersini') ||
    n.includes('bogurtlen') ||
    n.includes('dut') ||
    n.includes('nar')
  ) {
    const piece = params.pieceGrams || (n.includes('cilek') ? 12 : n.includes('kiraz') || n.includes('visne') ? 7 : 5);
    return {
      isLiquid: false,
      units: [
        { name: 'adet', gramsOrMl: piece },
        { name: 'kase', gramsOrMl: 150 },
        { name: 'gram', gramsOrMl: 1 }
      ]
    };
  }
  if (
    hint === 'leafy' ||
    n.includes('marul') ||
    n.includes('ispanak') ||
    n.includes('roka') ||
    n.includes('maydanoz') ||
    n.includes('dereotu') ||
    n.includes('semizotu') ||
    n.includes('pazi') ||
    n.includes('brokoli') ||
    n.includes('karnabahar') ||
    n.includes('lahana') ||
    n.includes('taze fasulye') ||
    n.includes('bamya')
  ) {
    return {
      isLiquid: false,
      units: [
        { name: 'kase', gramsOrMl: params.servingGrams || 120 },
        { name: 'gram', gramsOrMl: 1 }
      ]
    };
  }
  if (hint === 'piece' || (hint !== 'dish' && inferPieceGrams(n) !== 100 && !n.includes('zeytin') && !n.includes('ceviz'))) {
    const mid = params.pieceGrams || inferPieceGrams(n);
    return {
      isLiquid: false,
      units: [
        { name: 'küçük adet', gramsOrMl: Math.max(1, Math.round(mid * 0.7)) },
        { name: 'orta adet', gramsOrMl: Math.max(1, Math.round(mid)) },
        { name: 'büyük adet', gramsOrMl: Math.max(1, Math.round(mid * 1.35)) },
        { name: 'gram', gramsOrMl: 1 }
      ]
    };
  }
  if (hint === 'protein' || n.includes('whey') || n.includes('protein')) {
    const scoop = params.pieceGrams || params.servingGrams || 30;
    return {
      isLiquid: false,
      units: [
        { name: 'ölçek', gramsOrMl: scoop },
        { name: 'gram', gramsOrMl: 1 }
      ]
    };
  }
  if (hint === 'soup' || n.includes('corba')) {
    return {
      isLiquid: true,
      units: [
        { name: 'kase', gramsOrMl: 250 },
        { name: 'kepçe', gramsOrMl: 130 },
        { name: 'ml', gramsOrMl: 1 }
      ]
    };
  }
  if (params.isLiquid || hint === 'drink' || n.includes('sut') || n.includes('ayran') || n.includes('kefir')) {
    return {
      isLiquid: true,
      units: [
        { name: 'su bardağı', gramsOrMl: 200 },
        { name: 'çay bardağı', gramsOrMl: 100 },
        { name: 'kupa', gramsOrMl: 250 },
        { name: 'şişe', gramsOrMl: 500 },
        { name: 'kutu', gramsOrMl: 330 },
        { name: 'ml', gramsOrMl: 1 }
      ]
    };
  }
  if (hint === 'bread' || n.includes('ekmek') || n.includes('lavas') || n.includes('bazlama')) {
    const loaf = params.servingGrams || 250;
    return {
      isLiquid: false,
      units: [
        { name: 'dilim', gramsOrMl: 35 },
        { name: 'çeyrek', gramsOrMl: Math.round(loaf * 0.25) },
        { name: 'yarım', gramsOrMl: Math.round(loaf * 0.5) },
        { name: 'tam', gramsOrMl: loaf },
        { name: 'gram', gramsOrMl: 1 }
      ]
    };
  }
  if (hint === 'oil' || n.includes('yag') || n.includes('bal') || n.includes('recel') || n.includes('tahin')) {
    return {
      isLiquid: false,
      units: [
        { name: 'yemek kaşığı', gramsOrMl: 15 },
        { name: 'tatlı kaşığı', gramsOrMl: 8 },
        { name: 'çay kaşığı', gramsOrMl: 5 },
        { name: 'gram', gramsOrMl: 1 }
      ]
    };
  }
  if (hint === 'nuts' || n.includes('ceviz') || n.includes('badem') || n.includes('findik') || n.includes('zeytin')) {
    const piece = params.pieceGrams || inferPieceGrams(n);
    return {
      isLiquid: false,
      units: [
        { name: 'adet', gramsOrMl: piece },
        { name: 'avuç', gramsOrMl: 30 },
        { name: 'gram', gramsOrMl: 1 }
      ]
    };
  }
  if (hint === 'meat' || n.includes('tavuk') || n.includes('biftek') || n.includes('somon') || n.includes('balik')) {
    return {
      isLiquid: false,
      units: [
        { name: 'porsiyon', gramsOrMl: params.servingGrams || 180 },
        { name: 'parça', gramsOrMl: 120 },
        { name: 'gram', gramsOrMl: 1 }
      ]
    };
  }
  return {
    isLiquid: false,
    units: [
      { name: 'tabak', gramsOrMl: 300 },
      { name: 'porsiyon', gramsOrMl: params.servingGrams || 220 },
      { name: 'kepçe', gramsOrMl: 120 },
      { name: 'yemek kaşığı', gramsOrMl: 20 },
      { name: 'gram', gramsOrMl: 1 }
    ]
  };
}

function migrateCachedItem(item: OfflineFoodItem): OfflineFoodItem {
  const cName = cleanFoodName(item.name);
  const hint = item.categoryHint || CATALOG_HINT_MAP.get(normalizeSearchText(cName)) || undefined;
  const portion = resolveFoodPortions({
    name: cName,
    categoryHint: hint,
    servingGrams: item.servingSizeGrams || 100,
    isLiquid: item.isLiquid
  });
  return {
    ...item,
    name: cName,
    categoryHint: hint,
    isLiquid: portion.isLiquid
  };
}

export function loadCachedFoods(): OfflineFoodItem[] {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return [];
    const parsed: OfflineFoodItem[] = JSON.parse(raw);
    const migrated = parsed.map(migrateCachedItem);
    localStorage.setItem(CACHE_KEY, JSON.stringify(migrated));
    return migrated;
  } catch {
    return [];
  }
}

export function saveFoodsToCache(items: OfflineFoodItem[]) {
  try {
    const existing = loadCachedFoods();
    const map = new Map<string, OfflineFoodItem>();
    for (const x of [...existing, ...items]) {
      const migrated = migrateCachedItem(x);
      const key = normalizeSearchText(migrated.name);
      if (key) map.set(key, migrated);
    }
    localStorage.setItem(CACHE_KEY, JSON.stringify(Array.from(map.values()).slice(-500)));
  } catch {
    // kota doluysa yoksay
  }
}

export function searchOfflineFoods(query: string): OfflineFoodItem[] {
  const q = normalizeSearchText(query);
  const all = [...loadCachedFoods(), ...TURKISH_OFFLINE_FOODS];
  const dedup = new Map<string, OfflineFoodItem>();
  for (const item of all) {
    const migrated = migrateCachedItem(item);
    const k = normalizeSearchText(migrated.name);
    if (!dedup.has(k)) dedup.set(k, migrated);
  }
  const pool = Array.from(dedup.values());
  if (!q) return pool;
  const terms = q.split(' ').filter(Boolean);
  return pool.filter((item) => {
    const hay = normalizeSearchText(`${item.name} ${item.brand} ${(item.aliases || []).join(' ')}`);
    return terms.every((t) => hay.includes(t) || (t.length >= 4 && hay.includes(t.slice(0, -1))));
  });
}