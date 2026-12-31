export interface OfflineFoodItem {
  id: string;
  name: string;
  brand: string;
  source: 'Veritabanı';
  isLiquid?: boolean;
  servingSizeGrams: number;
  per100g: {
    kcal: number;
    protein: number;
    carbs: number;
    fat: number;
  };
}

const RAW_ENTRIES: [string, string, number, number, number, number, boolean?][] = [
  // Sebzeler (100g)
  ['Domates', 'Manav', 18, 0.9, 3.9, 0.2],
  ['Salatalık', 'Manav', 15, 0.7, 3.6, 0.1],
  ['Patates', 'Manav', 77, 2.0, 17.5, 0.1],
  ['Haşlanmış Patates', 'Ev Yapımı', 87, 1.9, 20.1, 0.1],
  ['Soğan', 'Manav', 40, 1.1, 9.3, 0.1],
  ['Sarımsak', 'Manav', 149, 6.4, 33.1, 0.5],
  ['Havuç', 'Manav', 41, 0.9, 9.6, 0.2],
  ['Biber (Sivri / Çarliston)', 'Manav', 20, 0.9, 4.6, 0.2],
  ['Kapya Biber', 'Manav', 31, 1.0, 6.0, 0.3],
  ['Patlıcan', 'Manav', 25, 1.0, 5.9, 0.2],
  ['Kabak', 'Manav', 17, 1.2, 3.1, 0.3],
  ['Ispanak', 'Manav', 23, 2.9, 3.6, 0.4],
  ['Pırasa', 'Manav', 61, 1.5, 14.2, 0.3],
  ['Brokoli', 'Manav', 34, 2.8, 6.6, 0.4],
  ['Karnabahar', 'Manav', 25, 1.9, 5.0, 0.3],
  ['Beyaz Lahana', 'Manav', 25, 1.3, 5.8, 0.1],
  ['Mor Lahana', 'Manav', 31, 1.4, 7.4, 0.2],
  ['Marul / Kıvırcık', 'Manav', 15, 1.4, 2.9, 0.2],
  ['Roka', 'Manav', 25, 2.6, 3.7, 0.7],
  ['Maydanoz', 'Manav', 36, 3.0, 6.3, 0.8],
  ['Dereotu', 'Manav', 43, 3.5, 7.0, 1.1],
  ['Nane (Taze)', 'Manav', 44, 3.3, 8.4, 0.7],
  ['Semizotu', 'Manav', 20, 2.0, 3.4, 0.1],
  ['Taze Fasulye', 'Manav', 31, 1.8, 7.0, 0.1],
  ['Bamya', 'Manav', 33, 1.9, 7.5, 0.2],
  ['Bezelye', 'Manav', 81, 5.4, 14.5, 0.4],
  ['Mantar (Kültür)', 'Manav', 22, 3.1, 3.3, 0.3],
  ['Enginar', 'Manav', 47, 3.3, 10.5, 0.2],
  ['Kereviz', 'Manav', 42, 1.5, 9.2, 0.3],
  ['Turp', 'Manav', 16, 0.7, 3.4, 0.1],

  // Meyveler (100g)
  ['Elma', 'Manav', 52, 0.3, 13.8, 0.2],
  ['Muz', 'Manav', 89, 1.1, 22.8, 0.3],
  ['Portakal', 'Manav', 47, 0.9, 11.8, 0.1],
  ['Mandalina', 'Manav', 53, 0.8, 13.3, 0.3],
  ['Çilek', 'Manav', 32, 0.7, 7.7, 0.3],
  ['Armut', 'Manav', 57, 0.4, 15.2, 0.1],
  ['Kiraz', 'Manav', 63, 1.1, 16.0, 0.2],
  ['Vişne', 'Manav', 50, 1.0, 12.2, 0.3],
  ['Üzüm', 'Manav', 69, 0.7, 18.1, 0.2],
  ['Karpuz', 'Manav', 30, 0.6, 7.6, 0.2],
  ['Kavun', 'Manav', 34, 0.8, 8.2, 0.2],
  ['Şeftali', 'Manav', 39, 0.9, 9.5, 0.3],
  ['Kayısı', 'Manav', 48, 1.4, 11.1, 0.4],
  ['Kuru Kayısı', 'Kuruyemişçi', 241, 3.4, 62.6, 0.5],
  ['İncir', 'Manav', 74, 0.8, 19.2, 0.3],
  ['Kuru İncir', 'Kuruyemişçi', 249, 3.3, 63.9, 0.9],
  ['Hurma', 'Manav', 277, 1.8, 75.0, 0.2],
  ['Nar', 'Manav', 83, 1.7, 18.7, 1.2],
  ['Kivi', 'Manav', 61, 1.1, 14.7, 0.5],
  ['Limon', 'Manav', 29, 1.1, 9.3, 0.3],
  ['Avokado', 'Manav', 160, 2.0, 8.5, 14.7],

  // Kahvaltılık, Süt Ürünleri & Market
  ['Yumurta', 'Market', 143, 12.6, 0.7, 9.5],
  ['Beyaz Peynir (Tam Yağlı)', 'Market', 289, 22.5, 1.5, 21.0],
  ['Beyaz Peynir (Light)', 'Market', 165, 18.0, 2.0, 9.0],
  ['Kaşar Peyniri', 'Market', 404, 27.0, 1.2, 31.0],
  ['Lor Peyniri', 'Market', 110, 17.0, 3.5, 2.8],
  ['Süzme Peynir', 'Market', 250, 16.0, 3.0, 19.0],
  ['Siyah Zeytin', 'Market', 207, 1.6, 4.0, 20.0],
  ['Yeşil Zeytin', 'Market', 145, 1.0, 3.8, 15.0],
  ['Süzme Bal', 'Market', 304, 0.3, 82.4, 0.0],
  ['Çilek Reçeli', 'Market', 250, 0.4, 65.0, 0.1],
  ['Tahin', 'Market', 595, 17.0, 21.2, 53.8],
  ['Pekmez', 'Market', 290, 0.4, 73.0, 0.1],
  ['Tam Yağlı Süt', 'Market', 61, 3.2, 4.7, 3.3, true],
  ['Laktozsuz Süt', 'Market', 48, 3.2, 4.8, 1.6, true],
  ['Yağsız Süt', 'Market', 35, 3.4, 5.0, 0.1, true],
  ['Yoğurt (Tam Yağlı)', 'Market', 63, 3.8, 4.7, 3.3],
  ['Süzme Yoğurt', 'Market', 115, 8.5, 4.0, 7.0],
  ['Ayran', 'Market', 37, 2.0, 2.6, 1.9, true],
  ['Kefir', 'Market', 52, 3.3, 4.5, 2.2, true],
  ['Tereyağı', 'Market', 717, 0.9, 0.1, 81.1],
  ['Zeytinyağı', 'Market', 884, 0.0, 0.0, 100.0],
  ['Ayçiçek Yağı', 'Market', 884, 0.0, 0.0, 100.0],

  // Ekmek, Tahıl & Kuruyemiş
  ['Simit', 'Fırın', 290, 9.5, 55.0, 4.2],
  ['Beyaz Ekmek', 'Fırın', 265, 8.5, 50.0, 3.2],
  ['Tam Buğday Ekmeği', 'Fırın', 247, 10.5, 43.0, 3.4],
  ['Çavdar Ekmeği', 'Fırın', 259, 8.8, 48.3, 3.3],
  ['Lavaş', 'Fırın', 295, 9.0, 56.0, 3.5],
  ['Yulaf Ezmesi', 'Market', 372, 13.5, 60.0, 7.0],
  ['Pirinç (Çiğ)', 'Market', 360, 7.0, 79.0, 0.6],
  ['Bulgur (Çiğ)', 'Market', 342, 12.3, 75.9, 1.3],
  ['Makarna (Çiğ)', 'Market', 355, 12.5, 72.0, 1.8],
  ['Kuru Fasulye (Çiğ)', 'Market', 333, 21.0, 60.0, 1.2],
  ['Nohut (Çiğ)', 'Market', 364, 19.0, 61.0, 6.0],
  ['Kırmızı Mercimek (Çiğ)', 'Market', 352, 24.6, 63.0, 1.1],
  ['Ceviz', 'Kuruyemişçi', 654, 15.2, 13.7, 65.2],
  ['Badem', 'Kuruyemişçi', 579, 21.2, 21.6, 49.9],
  ['Fındık', 'Kuruyemişçi', 628, 15.0, 16.7, 60.8],
  ['Antep Fıstığı', 'Kuruyemişçi', 562, 20.2, 27.5, 45.4],
  ['Yer Fıstığı Ezmesi', 'Market', 588, 25.0, 20.0, 50.0],
  ['Whey Protein Tozu', 'Supplement', 395, 78.0, 6.5, 6.0],

  // Et, Tavuk, Balık
  ['Tavuk Göğsü (Çiğ)', 'Kasap', 120, 22.5, 0.0, 2.6],
  ['Tavuk Göğsü (Haşlanmış / Izgara)', 'Ev Yapımı', 165, 31.0, 0.0, 3.6],
  ['Tavuk But / Pirzola', 'Kasap', 177, 19.8, 0.0, 10.3],
  ['Dana Kıyma (Orta Yağlı)', 'Kasap', 250, 17.2, 0.0, 20.0],
  ['Dana Biftek / Antrikot', 'Kasap', 210, 26.0, 0.0, 11.5],
  ['Kuzu Pirzola', 'Kasap', 282, 25.6, 0.0, 19.2],
  ['Somon', 'Balıkçı', 208, 20.4, 0.0, 13.4],
  ['Levrek', 'Balıkçı', 124, 23.6, 0.0, 2.6],
  ['Hamsi', 'Balıkçı', 131, 20.4, 0.0, 4.8],
  ['Ton Balığı (Konserve, Süzülmüş)', 'Market', 116, 25.5, 0.0, 0.8],

  // Türk Mutfağı Yemekleri (100g)
  ['Mercimek Çorbası', 'Türk Mutfağı', 72, 3.8, 10.5, 1.6, true],
  ['Ezogelin Çorbası', 'Türk Mutfağı', 78, 3.6, 11.8, 1.9, true],
  ['Yayla Çorbası', 'Türk Mutfağı', 65, 2.9, 7.4, 2.5, true],
  ['Tarhana Çorbası', 'Türk Mutfağı', 76, 3.1, 11.0, 2.1, true],
  ['Pirinç Pilavı', 'Türk Mutfağı', 148, 2.7, 28.5, 2.4],
  ['Bulgur Pilavı', 'Türk Mutfağı', 132, 3.6, 22.0, 3.2],
  ['Kuru Fasulye (Etli)', 'Türk Mutfağı', 142, 8.2, 14.5, 5.4],
  ['Nohut Yemeği (Etli)', 'Türk Mutfağı', 148, 7.8, 16.2, 5.6],
  ['Karnıyarık', 'Türk Mutfağı', 136, 6.4, 7.8, 8.6],
  ['Zeytinyağlı Taze Fasulye', 'Türk Mutfağı', 82, 1.7, 6.5, 5.4],
  ['Zeytinyağlı Yaprak Sarma', 'Türk Mutfağı', 155, 3.2, 16.5, 8.4],
  ['Biber Dolması', 'Türk Mutfağı', 124, 5.2, 11.8, 6.1],
  ['Izgara Köfte', 'Türk Mutfağı', 238, 19.5, 6.2, 14.8],
  ['Menemen', 'Türk Mutfağı', 122, 6.8, 5.2, 8.2],
  ['Mantı', 'Türk Mutfağı', 198, 7.6, 26.5, 6.8],
  ['Lahmacun', 'Türk Mutfağı', 225, 9.8, 26.0, 8.8],
  ['İskender Kebap', 'Türk Mutfağı', 215, 13.5, 14.0, 11.5],
  ['Tavuk Döner Dürüm', 'Türk Mutfağı', 210, 14.2, 20.5, 7.8],
  ['Çoban Salata', 'Türk Mutfağı', 64, 1.3, 4.8, 4.4],
  ['Cacık', 'Türk Mutfağı', 56, 3.0, 3.8, 3.1],
  ['Sütlaç', 'Türk Mutfağı', 138, 3.4, 22.5, 3.8]
];

export const TURKISH_OFFLINE_FOODS: OfflineFoodItem[] = RAW_ENTRIES.map(
  ([name, brand, kcal, protein, carbs, fat, isLiquid], idx) => ({
    id: `tr_offline_${idx}`,
    name,
    brand,
    source: 'Veritabanı',
    isLiquid: Boolean(isLiquid),
    servingSizeGrams: 100,
    per100g: { kcal, protein, carbs, fat }
  })
);

export function searchOfflineFoods(query: string): OfflineFoodItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return TURKISH_OFFLINE_FOODS;
  const terms = q.split(/\s+/).filter(Boolean);
  return TURKISH_OFFLINE_FOODS.filter((item) => {
    const hay = `${item.name} ${item.brand}`.toLowerCase();
    return terms.every((t) => hay.includes(t));
  });
}