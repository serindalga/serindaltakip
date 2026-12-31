export type MealType = 'Kahvaltı' | 'Öğle' | 'Akşam' | 'Ara Öğün';

export type DataSourceType = 'Etiket' | 'Veritabanı' | 'AI Tahmini';

export interface Macros {
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
}

export interface CustomProduct {
  id: string;
  name: string;
  brand: string;
  source: DataSourceType;
  databaseName?: string;
  servingSizeGrams: number;
  per100g: Macros;
  createdAt: number;
}

export interface FoodLogEntry {
  id: string;
  date: string; // YYYY-MM-DD
  meal: MealType;
  name: string;
  brand?: string;
  grams: number;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  source: DataSourceType;
  isLiquid?: boolean;
  volumeMl?: number;
  timestamp: number;
}

export interface SavedMeal {
  id: string;
  name: string;
  items: Omit<FoodLogEntry, 'id' | 'date' | 'meal' | 'timestamp'>[];
}

export interface LiquidLogEntry {
  id: string;
  date: string; // YYYY-MM-DD
  type: 'water' | 'other';
  name: string;
  volumeMl: number;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  linkedFoodLogId?: string; // İki kez sayılmayı önlemek için eşleşme ID'si
  timestamp: number;
}

export interface WorkoutExercise {
  name: string;
  sets: number;
  reps: number;
  weightKg: number;
}

export interface WorkoutEntry {
  id: string;
  date: string; // YYYY-MM-DD
  name: string;
  durationMinutes: number;
  intensity: string;
  estimatedCalories: number;
  exercises: WorkoutExercise[];
  timestamp: number;
}

export interface BodyMeasurement {
  id: string;
  date: string; // YYYY-MM-DD
  weightKg?: number;
  bodyFatPct?: number;
  waistCm?: number;
  chestCm?: number;
  armCm?: number;
  legCm?: number;
  hipCm?: number;
}

export type ActivityLevel = 'sedentary' | 'light' | 'moderate' | 'active' | 'very_active';

export interface UserProfile {
  gender: 'male' | 'female';
  age: number;
  heightCm: number;
  weightKg: number;
  activityLevel: ActivityLevel;
  waterGoalLiters: number;
  macroRatios: {
    proteinPct: number;
    carbsPct: number;
    fatPct: number;
  };
  customCalorieTarget?: number;
}

export interface ClarificationQuestion {
  id: string;
  question: string;
  options: string[];
}