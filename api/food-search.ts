import type { VercelRequest, VercelResponse } from '@vercel/node';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Sadece GET desteklenir.' });
  }

  const appPassword = process.env.APP_PASSWORD;
  const providedPassword = req.headers['x-app-password'];
  if (appPassword && providedPassword !== appPassword) {
    return res.status(401).json({ error: 'Yetkisiz erişim.' });
  }

  const { query, barcode } = req.query;
  const results: any[] = [];

  try {
    // 1. BARKOD ARAMASI (Open Food Facts)
    if (barcode && typeof barcode === 'string') {
      const offRes = await fetch(
        `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(barcode)}.json`,
        { headers: { 'User-Agent': 'MakroTakipPWA/1.0' } }
      );
      if (offRes.ok) {
        const data = await offRes.json();
        if (data.status === 1 && data.product) {
          const p = data.product;
          const n = p.nutriments || {};
          const kcal = n['energy-kcal_100g'] ?? (n['energy_100g'] ? Math.round(n['energy_100g'] / 4.184) : 0);
          results.push({
            id: `off_${barcode}`,
            name: p.product_name_tr || p.product_name || 'Bilinmeyen Paketli Ürün',
            brand: p.brands || 'Open Food Facts',
            source: 'Veritabanı',
            databaseName: 'Open Food Facts (Barkod)',
            servingSizeGrams: parseFloat(p.serving_quantity) || 100,
            per100g: {
              kcal: Number(kcal) || 0,
              protein: Number(n.proteins_100g) || 0,
              carbs: Number(n.carbohydrates_100g) || 0,
              fat: Number(n.fat_100g) || 0
            }
          });
        }
      }
      return res.status(200).json({ results });
    }

    // 2. İSİMLE ARAMA (Önce USDA Foundation & SR Legacy, ardından Open Food Facts)
    if (query && typeof query === 'string' && query.trim().length > 1) {
      const q = query.trim();
      const usdaKey = process.env.USDA_API_KEY || 'DEMO_KEY';

      const [usdaResult, offResult] = await Promise.allSettled([
        fetch(
          `https://api.nal.usda.gov/fdc/v1/foods/search?api_key=${usdaKey}&query=${encodeURIComponent(q)}&pageSize=12&dataType=Foundation,SR%20Legacy`
        ).then((r) => r.json()),
        fetch(
          `https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(q)}&search_simple=1&action=process&json=1&page_size=10`,
          { headers: { 'User-Agent': 'MakroTakipPWA/1.0' } }
        ).then((r) => r.json())
      ]);

      // ÖNCE USDA FoodData Central (Foundation & SR Legacy)
      if (usdaResult.status === 'fulfilled' && Array.isArray(usdaResult.value.foods)) {
        for (const f of usdaResult.value.foods) {
          const nutrients = f.foodNutrients || [];
          const getNut = (num: string) => {
            const found = nutrients.find((x: any) => x.nutrientNumber === num || String(x.nutrientId) === num);
            return found ? Number(found.value) : 0;
          };
          const kcal = getNut('208') || getNut('1008');
          const protein = getNut('203') || getNut('1003');
          const fat = getNut('204') || getNut('1004');
          const carbs = getNut('205') || getNut('1005');

          if (f.description && kcal > 0) {
            results.push({
              id: `usda_${f.fdcId}`,
              name: f.description,
              brand: `USDA (${f.dataType || 'Temel Gıda'})`,
              source: 'Veritabanı',
              databaseName: 'USDA FoodData Central',
              servingSizeGrams: 100,
              per100g: {
                kcal: Math.round(kcal * 10) / 10,
                protein: Math.round(protein * 10) / 10,
                carbs: Math.round(carbs * 10) / 10,
                fat: Math.round(fat * 10) / 10
              }
            });
          }
        }
      }

      // SONRA Open Food Facts (Paketli Ürünler)
      if (offResult.status === 'fulfilled' && Array.isArray(offResult.value.products)) {
        for (const p of offResult.value.products) {
          const n = p.nutriments || {};
          const kcal = n['energy-kcal_100g'] ?? (n['energy_100g'] ? Math.round(n['energy_100g'] / 4.184) : null);
          const name = p.product_name_tr || p.product_name;
          if (name && kcal !== null) {
            results.push({
              id: `off_${p.code || Math.random()}`,
              name,
              brand: p.brands || 'Paketli Ürün',
              source: 'Veritabanı',
              databaseName: 'Open Food Facts',
              servingSizeGrams: parseFloat(p.serving_quantity) || 100,
              per100g: {
                kcal: Math.round(Number(kcal) * 10) / 10,
                protein: Math.round((Number(n.proteins_100g) || 0) * 10) / 10,
                carbs: Math.round((Number(n.carbohydrates_100g) || 0) * 10) / 10,
                fat: Math.round((Number(n.fat_100g) || 0) * 10) / 10
              }
            });
          }
        }
      }
    }

    return res.status(200).json({ results });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Besin arama hatası' });
  }
}