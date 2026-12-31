export type StandardMealType = 'Kahvaltı' | 'Öğle' | 'Akşam' | 'Ara Öğün';
export type MealType = StandardMealType | `Öğün ${number}` | (string & {});

export const DEFAULT_MEAL_OPTIONS: StandardMealType[] = [
  'Kahvaltı',
  'Öğle',
  'Akşam',
  'Ara Öğün',
];

export type DataSourceType = 'Etiket' | 'Veritabanı' | 'AI Tahmini';

export type CookingState = 'cooked' | 'raw' | 'unknown';

export type MilkType =
  | 'water'
  | 'semi_skimmed'
  | 'lactose_free'
  | 'almond'
  | 'oat'
  | 'soy'
  | 'full_fat'
  | 'custom';

export interface MilkSpec {
  type: MilkType;
  label: string;
  volumeMl: number;
  per100ml?: Macros;
}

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
  cookingState?: CookingState;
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
  cookingState?: CookingState;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  source: DataSourceType;
  isLiquid?: boolean;
  volumeMl?: number;
  milkSpec?: MilkSpec;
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
  source?: DataSourceType;
  linkedFoodLogId?: string; // Öğüne eklenen sıvının iki kez sayılmaması için eşleşme ID'si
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
  templateId?: string;
  timestamp: number;
}

export interface SavedWorkoutTemplate {
  id: string;
  name: string;
  durationMinutes: number;
  intensity: string;
  estimatedCalories: number;
  exercises: WorkoutExercise[];
  updatedAt: number;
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

export type MacroLockMode = 'auto_kcal' | 'lock_kcal_balance_carbs' | 'lock_kcal_balance_fat';

export interface AiTdeeEstimate {
  estimatedTdeeKcal: number;
  bmrKcal: number;
  reasoning: string;
  updatedAt: number;
}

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
  macroLockMode?: MacroLockMode;
  aiTdeeEstimate?: AiTdeeEstimate;
}

export interface ClarificationQuestion {
  id: string;
  question: string;
  options: string[];
  allowCustomInput?: boolean;
}

export interface AiDraftState {
  rawText: string;
  meal: MealType;
  cookingState: CookingState;
  milkSpec?: MilkSpec;
  parsedItems: Array<{
    name: string;
    grams: number;
    cookingState: CookingState;
    kcal: number;
    protein: number;
    carbs: number;
    fat: number;
    isLiquid?: boolean;
    volumeMl?: number;
  }>;
  updatedAt: number;
}

export interface ProgressAiReview {
  period: 'daily' | 'weekly';
  generatedAt: number;
  summary: string;
  highlights: string[];
  adjustments: string[];
}