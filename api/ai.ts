import type { VercelRequest, VercelResponse } from '@vercel/node';
import { GoogleGenAI, Type } from '@google/genai';

// MODEL AYARI: Tek bir yerden değiştirilebilir
const GEMINI_MODEL = 'gemini-3.8-flash';

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Sadece POST istekleri kabul edilir.' });
  }

  // Şifre Kontrolü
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
    const { action, text, mediaBase64, mimeType, clarificationAnswers, userWeightKg } = req.body;

    // 1. BESİN ETİKETİ OKUMA (HIQ, Proteinocean, BigJoy vb.)
    if (action === 'parse_label') {
      if (!mediaBase64 || !mimeType) {
        return res.status(400).json({ error: 'Etiket fotoğrafı eksik.' });
      }

      const response = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: [
          {
            inlineData: { data: mediaBase64, mimeType }
          },
          {
            text: `Bu bir gıda veya takviye (protein tozu, bar vb.) besin değerleri etiketidir. 
            Etiketteki marka/ürün adını, porsiyon gramajını (veya 100g bazını) ve 100g başına düşen enerji (kcal), protein, karbonhidrat, yağ ve varsa şeker/lif değerlerini çıkar.
            Eğer etiket sadece 1 ölçek/porsiyon (örneğin 30g) veriyorsa, 100g değerlerini matematiksel olarak hesapla ve servingSizeGrams alanına 30 yaz.`
          }
        ],
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.STRING, description: 'Ürün ve marka adı' },
              brand: { type: Type.STRING, description: 'Marka adı (yoksa Genel)' },
              servingSizeGrams: { type: Type.NUMBER, description: '1 porsiyon veya ölçek gramajı (varsayılan 100)' },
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
      });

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
      if (text) {
        parts.push({ text: `Kullanıcı girişi: "${text}"` });
      }
      if (clarificationAnswers) {
        parts.push({
          text: `Kullanıcının belirsizlik sorularına verdiği kesin yanıtlar: ${JSON.stringify(clarificationAnswers)}`
        });
      }

      parts.push({
        text: `Sen Türkiye mutfağı ve sporcu beslenmesi konusunda uzman bir diyetisyensin.
        Görevin: Kullanıcının ses kaydını, fotoğrafını veya metnini analiz etmek.
        1. Önce kullanıcının ne dediğini/gösterdiğini tam olarak 'understoodText' alanına Türkçe yaz (özellikle ses kaydında ne anladığını net göster).
        2. Eğer miktar, pişmiş/çiğ durumu (ör. pirinç, makarna, tavuk), hazırlama şekli (ör. protein tozu suyla mı sütle mi, hangi süt, kaç ölçek; yumurta haşlanmış mı yağda mı) veya porsiyon büyüklüğü (1 tabak kaç gram) BELİRSİZSE ve kullanıcı henüz bunları yanıtlamadıysa:
           'needsClarification' alanını true yap ve 'questions' dizisine kısa, butonla seçilebilir sorular ekle!
        3. Tüm belirsizlikler giderildiyse veya netse 'needsClarification' false olsun ve 'items' dizisinde her besini gramajı, kalorisi, proteini, karbonhidratı, yağı ve su dışı sıvıysa 'isLiquid' + 'volumeMl' bilgisiyle ver. (Süt, ayran, meyve suyu, kola, kahve vb. sıvıların kalorisini hem makroya ekle hem isLiquid=true yap).`
      });

      const response = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: parts,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              understoodText: {
                type: Type.STRING,
                description: 'Sesten, fotoğraftan veya metinden anlaşılan net ifade'
              },
              needsClarification: {
                type: Type.BOOLEAN,
                description: 'Kaydetmeden önce kullanıcıya sorulması gereken belirsizlik var mı?'
              },
              questions: {
                type: Type.ARRAY,
                description: 'Belirsizlik varsa sorulacak sorular ve hızlı seçim butonları',
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    question: { type: Type.STRING },
                    options: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING }
                    }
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
        }
      });

      const parsed = JSON.parse(response.text || '{}');
      if (typeof parsed.needsClarification !== 'boolean' || !Array.isArray(parsed.items)) {
        throw new Error('AI besin yanıtı şemaya uymuyor.');
      }
      return res.status(200).json(parsed);
    }

    // 3. SPOR / ANTRENMAN ANALİZİ (Yazı veya Ses)
    if (action === 'analyze_workout') {
      const parts: any[] = [];
      if (mediaBase64 && mimeType) {
        parts.push({ inlineData: { data: mediaBase64, mimeType } });
      }
      if (text) {
        parts.push({ text: `Antrenman girişi: "${text}"` });
      }
      if (clarificationAnswers) {
        parts.push({
          text: `Kullanıcının ek yanıtları: ${JSON.stringify(clarificationAnswers)}`
        });
      }

      parts.push({
        text: `Kullanıcı kilosu: ${userWeightKg || 75} kg.
        Kullanıcının anlattığı sporu/antrenmanı analiz et.
        1. Ne anladığını 'understoodText' içine yaz.
        2. Eğer antrenmanın SÜRESİ (dakika) veya ŞİDDETİ (hafif, orta, yüksek / ağırlık detayları) belli değilse ve kalori hesabı yapılamıyorsa 'needsClarification' = true yap ve butonlu sorular sor.
        3. Bilgi yeterliyse 'needsClarification' = false yap, tahmini yakılan kaloriyi hesapla (MET değerleri ve kullanıcı kilosuna göre gerçekçi hesapla) ve ağırlık antrenmanıysa set, tekrar, ağırlık bilgilerini çıkar.`
      });

      const response = await ai.models.generateContent({
        model: GEMINI_MODEL,
        contents: parts,
        config: {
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
    console.error('AI API Hatası:', err);
    return res.status(500).json({ error: err.message || 'Sunucu AI hatası oluştu.' });
  }
}