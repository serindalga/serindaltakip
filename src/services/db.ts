import { openDB, IDBPDatabase } from 'idb';
import {
  FoodLogEntry,
  LiquidLogEntry,
  WorkoutEntry,
  CustomProduct,
  SavedMeal,
  BodyMeasurement,
  UserProfile
} from '../types';

const DB_NAME = 'MakroTakipDB';
const DB_VERSION = 1;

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
  }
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

export const dbService = {
  // Profil
  async getProfile(): Promise<UserProfile> {
    const db = await getDB();
    const prof = await db.get('settings', 'userProfile');
    return prof ? { ...DEFAULT_PROFILE, ...prof } : DEFAULT_PROFILE;
  },
  async saveProfile(profile: UserProfile): Promise<void> {
    const db = await getDB();
    await db.put('settings', profile, 'userProfile');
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

    // Eğer su dışı kalorili bir sıvıysa (süt, ayran, meyve suyu vb.), sıvı takibine de bağla
    // Kalorisi zaten foodLogs içinde olduğu için LiquidLogEntry kalorisi istatistiklerde iki kez sayılmaz!
    if (entry.isLiquid && entry.volumeMl && entry.volumeMl > 0) {
      const liq: LiquidLogEntry = {
        id: `liq_${entry.id}`,
        date: entry.date,
        type: 'other',
        name: entry.name,
        volumeMl: entry.volumeMl,
        kcal: entry.kcal,
        protein: entry.protein,
        carbs: entry.carbs,
        fat: entry.fat,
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
    await db.put('liquidLogs', entry);

    // Eğer su dışı bir içecek doğrudan sıvı ekranından kalorili eklendiyse, yemek günlüğüne de yansıt (tek kaynak)
    if (entry.type === 'other' && entry.kcal > 0 && !entry.linkedFoodLogId) {
      const foodId = `food_${entry.id}`;
      entry.linkedFoodLogId = foodId;
      await db.put('liquidLogs', entry);
      await db.put('foodLogs', {
        id: foodId,
        date: entry.date,
        meal: 'Ara Öğün',
        name: entry.name,
        grams: entry.volumeMl,
        kcal: entry.kcal,
        protein: entry.protein,
        carbs: entry.carbs,
        fat: entry.fat,
        source: 'AI Tahmini',
        isLiquid: true,
        volumeMl: entry.volumeMl,
        timestamp: entry.timestamp
      });
    }
  },
  async deleteLiquidLog(id: string): Promise<void> {
    const db = await getDB();
    const item = await db.get('liquidLogs', id);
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
      version: 1,
      exportedAt: new Date().toISOString(),
      profile: await this.getProfile(),
      foodLogs: await db.getAll('foodLogs'),
      liquidLogs: await db.getAll('liquidLogs'),
      workouts: await db.getAll('workouts'),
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
    const stores = ['foodLogs', 'liquidLogs', 'workouts', 'customProducts', 'savedMeals', 'measurements'] as const;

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
  }
};