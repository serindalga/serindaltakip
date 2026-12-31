import type { VercelRequest, VercelResponse } from '@vercel/node';
import { GoogleGenAI, Type } from '@google/genai';

// İstersen Vercel Env'de GEMINI_MODEL ile ezebilirsin; sırayla fallback yapar
const CANDIDATE_MODELS = [
  process.env.GEMINI_MODEL,
  'gemini-2.5-flash',
  'gemini-2.0-flash'
].filter((m, i, arr): m is string => Boolean(m) && arr.indexOf(m) === i);

function getErrorStatus(err: any): number {
  const raw = err?.status ?? err?.code ?? err?.error?.code;
  const num = Number(raw);
  if (num >= 400 && num < 600) return num;
  const msg = String(err?.message || '');
  if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) return 429;
  if (msg.includes('503') || msg.includes('UNAVAILABLE') || msg.includes('high demand')) return 503;
  return 500;
}

async function generateWithFallback(
  ai: GoogleGenAI,
  contents: any[],
  config: Record<string, any>
) {
  let lastErr: any;
  for (const model of CANDIDATE_MODELS) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents,
        config
      });
      return { response, model };
    } catch (err: any) {
      lastErr = err;
      const status = getErrorStatus(err);
      // Auth/kota dışı geçici hatalarda bir sonraki modele geç
      if (status === 401 || status === 403 || status === 400) {
        throw err;
      }
    }
  }
  throw lastErr;
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Sadece POST istekleri kabul edilir.' });
  }

  const appPassword = process.env.APP_PASSWORD;
  const providedPassword = req.headers['x-app-password'];
  if (appPassword && providedPassword !== appPassword) {
    return res.status(401).json({ error: 'Yetkisiz erişim: Uygulama şifresi hatalı.' });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: 'Sunucuda GEMINI_API_KEY tanımlı değil.' });
  }

  try {
    const ai = new GoogleGenAI({ apiKey });
    const { action, text, mediaBase64, mimeType, clarificationAnswers, userWeightKg } = req.body || {};

    // 1. BESİN ETİKETİ OKUMA
    if (action === 'parse_label') {
      if (!mediaBase64 || !mimeType) {
        return res.status(400).json({ error: 'Etiket fotoğrafı eksik.' });
      }

      const { response } = await generateWithFallback(
        ai,
        [
          { inlineData: { data: mediaBase64, mimeType } },
          {
            text:
              'Gıda/takviye etiketinden ürün adı, marka, porsiyon gramajı (varsayılan 100) ve 100g başına kcal, protein, karb, yağ çıkar. Porsiyon bazlıysa 100g değerini hesapla.'
          }
        ],
        {
          temperature: 0.1,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.STRING },
              brand: { type: Type.STRING },
              servingSizeGrams: { type: Type.NUMBER },
              per100g: {
                type: Type.OBJECT,
                properties: {
                  kcal: { type: Type.NUMBER },
                  protein: { type: Type.NUMBER },
                  carbs: { type: Type.NUMBER },
                  fat: { type: Type.NUMBER }
                },
                required: ['kcal', 'protein', 'carbs', 'fat']
              }
            },
            required: ['name', 'brand', 'servingSizeGrams', 'per100g']
          }
        }
      );

      const parsed = JSON.parse(response.text || '{}');
      if (!parsed.per100g || typeof parsed.per100g.kcal !== 'number') {
        throw new Error('Etiket verisi doğrulanamadı.');
      }
      return res.status(200).json(parsed);
    }

    // 2. YEMEK ANALİZİ (Yazı, Fotoğraf veya Ses)
    if (action === 'analyze_food') {
      const parts: any[] = [];
      if (mediaBase64 && mimeType) {
        parts.push({ inlineData: { data: mediaBase64, mimeType } });
      }
      if (text) parts.push({ text: `Giriş: "${text}"` });
      if (clarificationAnswers) {
        parts.push({ text: `Yanıtlar: ${JSON.stringify(clarificationAnswers)}` });
      }

      parts.push({
        text:
          'Türkiye mutfağı besin analizi yap. Kısa Türkçe understoodText yaz. ' +
          'Fotoğraf geldiyse makul porsiyon tahminiyle items doldur; yalnızca gerçekten kritik eksikte needsClarification=true yap. ' +
          'Sıvılarda isLiquid=true ve volumeMl ver.'
      });

      const { response } = await generateWithFallback(ai, parts, {
        temperature: 0.2,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            understoodText: { type: Type.STRING },
            needsClarification: { type: Type.BOOLEAN },
            questions: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  question: { type: Type.STRING },
                  options: { type: Type.ARRAY, items: { type: Type.STRING } }
                },
                required: ['id', 'question', 'options']
              }
            },
            items: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  name: { type: Type.STRING },
                  grams: { type: Type.NUMBER },
                  kcal: { type: Type.NUMBER },
                  protein: { type: Type.NUMBER },
                  carbs: { type: Type.NUMBER },
                  fat: { type: Type.NUMBER },
                  isLiquid: { type: Type.BOOLEAN },
                  volumeMl: { type: Type.NUMBER }
                },
                required: ['name', 'grams', 'kcal', 'protein', 'carbs', 'fat', 'isLiquid', 'volumeMl']
              }
            }
          },
          required: ['understoodText', 'needsClarification', 'questions', 'items']
        }
      });

      const parsed = JSON.parse(response.text || '{}');
      if (typeof parsed.needsClarification !== 'boolean' || !Array.isArray(parsed.items)) {
        throw new Error('AI besin yanıtı şemaya uymuyor.');
      }
      return res.status(200).json(parsed);
    }

    // 3. SPOR / ANTRENMAN ANALİZİ
    if (action === 'analyze_workout') {
      const parts: any[] = [];
      if (mediaBase64 && mimeType) {
        parts.push({ inlineData: { data: mediaBase64, mimeType } });
      }
      if (text) parts.push({ text: `Antrenman: "${text}"` });
      if (clarificationAnswers) {
        parts.push({ text: `Yanıtlar: ${JSON.stringify(clarificationAnswers)}` });
      }

      parts.push({
        text: `Kilo: ${userWeightKg || 75} kg. Antrenmanı analiz et; süre/şiddet çok belirsizse needsClarification=true yap, değilse MET ile tahmini kalori ve hareketleri çıkar.`
      });

      const { response } = await generateWithFallback(ai, parts, {
        temperature: 0.2,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            understoodText: { type: Type.STRING },
            needsClarification: { type: Type.BOOLEAN },
            questions: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  question: { type: Type.STRING },
                  options: { type: Type.ARRAY, items: { type: Type.STRING } }
                },
                required: ['id', 'question', 'options']
              }
            },
            workout: {
              type: Type.OBJECT,
              properties: {
                name: { type: Type.STRING },
                durationMinutes: { type: Type.NUMBER },
                intensity: { type: Type.STRING },
                estimatedCalories: { type: Type.NUMBER },
                exercises: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      name: { type: Type.STRING },
                      sets: { type: Type.NUMBER },
                      reps: { type: Type.NUMBER },
                      weightKg: { type: Type.NUMBER }
                    },
                    required: ['name', 'sets', 'reps', 'weightKg']
                  }
                }
              },
              required: ['name', 'durationMinutes', 'intensity', 'estimatedCalories', 'exercises']
            }
          },
          required: ['understoodText', 'needsClarification', 'questions', 'workout']
        }
      });

      const parsed = JSON.parse(response.text || '{}');
      if (typeof parsed.needsClarification !== 'boolean' || !parsed.workout) {
        throw new Error('AI antrenman yanıtı doğrulanamadı.');
      }
      return res.status(200).json(parsed);
    }

    return res.status(400).json({ error: 'Geçersiz işlem türü.' });
  } catch (err: any) {
    const status = getErrorStatus(err);
    console.error('AI API Hatası:', status, err?.message || err);
    return res.status(status).json({
      error: {
        code: status,
        message: err?.message || 'Sunucu AI hatası oluştu.'
      }
    });
  }
}