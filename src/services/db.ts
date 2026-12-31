import { openDB, IDBPDatabase } from 'idb';
import {
  FoodLogEntry,
  LiquidLogEntry,
  WorkoutEntry,
  SavedWorkoutTemplate,
  CustomProduct,
  SavedMeal,
  BodyMeasurement,
  UserProfile,
  AiDraftState
} from '../types';

const DB_NAME = 'MakroTakipDB';
const DB_VERSION = 2;

export const DEFAULT_PROFILE: UserProfile = {
  gender: 'male',
  age: 28,
  heightCm: 178,
  weightKg: 78,
  activityLevel: 'moderate',
  waterGoalLiters: 3.0,
  macroRatios: {
    proteinPct: 30,
    carbsPct: 45,
    fatPct: 25
  },
  macroLockMode: 'auto_kcal'
};

let dbPromise: Promise<IDBPDatabase> | null = null;

function getDB() {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('foodLogs')) {
          const store = db.createObjectStore('foodLogs', { keyPath: 'id' });
          store.createIndex('by-date', 'date');
        }
        if (!db.objectStoreNames.contains('liquidLogs')) {
          const store = db.createObjectStore('liquidLogs', { keyPath: 'id' });
          store.createIndex('by-date', 'date');
        }
        if (!db.objectStoreNames.contains('workouts')) {
          const store = db.createObjectStore('workouts', { keyPath: 'id' });
          store.createIndex('by-date', 'date');
        }
        if (!db.objectStoreNames.contains('workoutTemplates')) {
          db.createObjectStore('workoutTemplates', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('customProducts')) {
          db.createObjectStore('customProducts', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('savedMeals')) {
          db.createObjectStore('savedMeals', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('measurements')) {
          const store = db.createObjectStore('measurements', { keyPath: 'id' });
          store.createIndex('by-date', 'date');
        }
        if (!db.objectStoreNames.contains('settings')) {
          db.createObjectStore('settings');
        }
      }
    });
  }
  return dbPromise;
}

function scaleEntryToVolume(entry: LiquidLogEntry, nextVolumeMl: number): LiquidLogEntry {
  const safeNext = Math.max(0, Math.round(nextVolumeMl));
  const ratio = entry.volumeMl > 0 ? safeNext / entry.volumeMl : 0;
  return {
    ...entry,
    volumeMl: safeNext,
    kcal: Math.round(entry.kcal * ratio),
    protein: Number((entry.protein * ratio).toFixed(1)),
    carbs: Number((entry.carbs * ratio).toFixed(1)),
    fat: Number((entry.fat * ratio).toFixed(1))
  };
}

export const dbService = {
  // Profil
  async getProfile(): Promise<UserProfile> {
    const db = await getDB();
    const prof = await db.get('settings', 'userProfile');
    return prof
      ? {
          ...DEFAULT_PROFILE,
          ...prof,
          macroRatios: { ...DEFAULT_PROFILE.macroRatios, ...(prof.macroRatios || {}) }
        }
      : DEFAULT_PROFILE;
  },
  async saveProfile(profile: UserProfile): Promise<void> {
    const db = await getDB();
    await db.put('settings', profile, 'userProfile');
  },

  // AI Yazı Taslağı (Sekme değişiminde kaybolmaması için)
  async getAiDraft(): Promise<AiDraftState | null> {
    const db = await getDB();
    return (await db.get('settings', 'aiDraft')) || null;
  },
  async saveAiDraft(draft: AiDraftState): Promise<void> {
    const db = await getDB();
    await db.put('settings', draft, 'aiDraft');
  },
  async clearAiDraft(): Promise<void> {
    const db = await getDB();
    await db.delete('settings', 'aiDraft');
  },

  // Yemek Kayıtları
  async getFoodLogsByDate(date: string): Promise<FoodLogEntry[]> {
    const db = await getDB();
    return db.getAllFromIndex('foodLogs', 'by-date', date);
  },
  async getAllFoodLogs(): Promise<FoodLogEntry[]> {
    const db = await getDB();
    return db.getAll('foodLogs');
  },
  async addFoodLog(entry: FoodLogEntry): Promise<void> {
    const db = await getDB();
    await db.put('foodLogs', entry);

    const detectedMl =
      entry.volumeMl && entry.volumeMl > 0
        ? entry.volumeMl
        : entry.isLiquid && entry.grams > 0
        ? entry.grams
        : 0;

    if (entry.isLiquid && detectedMl > 0) {
      const lowerName = entry.name.toLowerCase();
      const isPureWater =
        (lowerName.includes('su') && !lowerName.includes('meyve') && !lowerName.includes('süt')) &&
        entry.kcal === 0;

      const liq: LiquidLogEntry = {
        id: `liq_${entry.id}`,
        date: entry.date,
        type: isPureWater ? 'water' : 'other',
        name: entry.name,
        volumeMl: detectedMl,
        kcal: entry.kcal,
        protein: entry.protein,
        carbs: entry.carbs,
        fat: entry.fat,
        source: entry.source,
        linkedFoodLogId: entry.id,
        timestamp: entry.timestamp
      };
      await db.put('liquidLogs', liq);
    }
  },
  async deleteFoodLog(id: string): Promise<void> {
    const db = await getDB();
    await db.delete('foodLogs', id);
    await db.delete('liquidLogs', `liq_${id}`);
  },
  async copyYesterdayFood(yesterdayDate: string, todayDate: string): Promise<number> {
    const items = await this.getFoodLogsByDate(yesterdayDate);
    for (const item of items) {
      const newId = crypto.randomUUID();
      await this.addFoodLog({
        ...item,
        id: newId,
        date: todayDate,
        timestamp: Date.now()
      });
    }
    return items.length;
  },

  // Sıvı Kayıtları
  async getLiquidLogsByDate(date: string): Promise<LiquidLogEntry[]> {
    const db = await getDB();
    return db.getAllFromIndex('liquidLogs', 'by-date', date);
  },
  async addLiquidLog(entry: LiquidLogEntry): Promise<void> {
    const db = await getDB();
    const record: LiquidLogEntry = { ...entry };

    if (record.type === 'other' && record.kcal > 0 && !record.linkedFoodLogId) {
      const foodId = `food_${record.id}`;
      record.linkedFoodLogId = foodId;
      await db.put('foodLogs', {
        id: foodId,
        date: record.date,
        meal: 'Ara Öğün',
        name: record.name,
        grams: record.volumeMl,
        kcal: record.kcal,
        protein: record.protein,
        carbs: record.carbs,
        fat: record.fat,
        source: record.source || 'AI Tahmini',
        isLiquid: true,
        volumeMl: record.volumeMl,
        timestamp: record.timestamp
      } satisfies FoodLogEntry);
    }

    await db.put('liquidLogs', record);
  },
  async adjustLiquidVolume(id: string, deltaMl: number): Promise<void> {
    const db = await getDB();
    const item = (await db.get('liquidLogs', id)) as LiquidLogEntry | undefined;
    if (!item) return;

    const nextVolume = item.volumeMl + deltaMl;
    if (nextVolume <= 0) {
      await this.deleteLiquidLog(id);
      return;
    }

    const updated = scaleEntryToVolume(item, nextVolume);
    await db.put('liquidLogs', updated);

    if (updated.linkedFoodLogId) {
      const linkedFood = (await db.get('foodLogs', updated.linkedFoodLogId)) as FoodLogEntry | undefined;
      if (linkedFood) {
        await db.put('foodLogs', {
          ...linkedFood,
          grams: updated.volumeMl,
          volumeMl: updated.volumeMl,
          kcal: updated.kcal,
          protein: updated.protein,
          carbs: updated.carbs,
          fat: updated.fat
        });
      }
    }
  },
  async deleteLiquidLog(id: string): Promise<void> {
    const db = await getDB();
    const item = (await db.get('liquidLogs', id)) as LiquidLogEntry | undefined;
    await db.delete('liquidLogs', id);
    if (item?.linkedFoodLogId) {
      await db.delete('foodLogs', item.linkedFoodLogId);
    }
  },

  // Ürünlerim (Etiket Okuma ve Özel Ürünler)
  async getCustomProducts(): Promise<CustomProduct[]> {
    const db = await getDB();
    const all = await db.getAll('customProducts');
    return all.sort((a, b) => b.createdAt - a.createdAt);
  },
  async saveCustomProduct(product: CustomProduct): Promise<void> {
    const db = await getDB();
    await db.put('customProducts', product);
  },
  async deleteCustomProduct(id: string): Promise<void> {
    const db = await getDB();
    await db.delete('customProducts', id);
  },

  // Kayıtlı Öğünler
  async getSavedMeals(): Promise<SavedMeal[]> {
    const db = await getDB();
    return db.getAll('savedMeals');
  },
  async saveMealTemplate(meal: SavedMeal): Promise<void> {
    const db = await getDB();
    await db.put('savedMeals', meal);
  },
  async deleteSavedMeal(id: string): Promise<void> {
    const db = await getDB();
    await db.delete('savedMeals', id);
  },

  // Spor / Antrenman
  async getWorkoutsByDate(date: string): Promise<WorkoutEntry[]> {
    const db = await getDB();
    return db.getAllFromIndex('workouts', 'by-date', date);
  },
  async addWorkout(workout: WorkoutEntry): Promise<void> {
    const db = await getDB();
    await db.put('workouts', workout);
  },
  async deleteWorkout(id: string): Promise<void> {
    const db = await getDB();
    await db.delete('workouts', id);
  },

  // Kayıtlı Antrenman Şablonları
  async getWorkoutTemplates(): Promise<SavedWorkoutTemplate[]> {
    const db = await getDB();
    const all = (await db.getAll('workoutTemplates')) as SavedWorkoutTemplate[];
    return all.sort((a, b) => b.updatedAt - a.updatedAt);
  },
  async saveWorkoutTemplate(template: SavedWorkoutTemplate): Promise<void> {
    const db = await getDB();
    await db.put('workoutTemplates', template);
  },
  async deleteWorkoutTemplate(id: string): Promise<void> {
    const db = await getDB();
    await db.delete('workoutTemplates', id);
  },

  // Vücut Ölçüleri ve Kilo
  async getMeasurements(): Promise<BodyMeasurement[]> {
    const db = await getDB();
    const all = await db.getAll('measurements');
    return all.sort((a, b) => a.date.localeCompare(b.date));
  },
  async saveMeasurement(m: BodyMeasurement): Promise<void> {
    const db = await getDB();
    await db.put('measurements', m);
    if (m.weightKg) {
      const prof = await this.getProfile();
      await this.saveProfile({ ...prof, weightKg: m.weightKg });
    }
  },
  async deleteMeasurement(id: string): Promise<void> {
    const db = await getDB();
    await db.delete('measurements', id);
  },

  // Tam JSON Yedekleme ve Geri Yükleme
  async exportBackup(): Promise<string> {
    const db = await getDB();
    const data = {
      version: 2,
      exportedAt: new Date().toISOString(),
      profile: await this.getProfile(),
      aiDraft: await this.getAiDraft(),
      foodLogs: await db.getAll('foodLogs'),
      liquidLogs: await db.getAll('liquidLogs'),
      workouts: await db.getAll('workouts'),
      workoutTemplates: await db.getAll('workoutTemplates'),
      customProducts: await db.getAll('customProducts'),
      savedMeals: await db.getAll('savedMeals'),
      measurements: await db.getAll('measurements')
    };
    return JSON.stringify(data, null, 2);
  },

  async importBackup(jsonStr: string): Promise<void> {
    const data = JSON.parse(jsonStr);
    if (!data || typeof data !== 'object' || !Array.isArray(data.foodLogs)) {
      throw new Error('Geçersiz yedek dosyası formatı.');
    }
    const db = await getDB();
    const stores = [
      'foodLogs',
      'liquidLogs',
      'workouts',
      'workoutTemplates',
      'customProducts',
      'savedMeals',
      'measurements'
    ] as const;

    for (const storeName of stores) {
      const tx = db.transaction(storeName, 'readwrite');
      await tx.objectStore(storeName).clear();
      if (Array.isArray(data[storeName])) {
        for (const item of data[storeName]) {
          await tx.objectStore(storeName).put(item);
        }
      }
      await tx.done;
    }
    if (data.profile) {
      await this.saveProfile(data.profile);
    }
    if (data.aiDraft) {
      await this.saveAiDraft(data.aiDraft);
    }
  }
};