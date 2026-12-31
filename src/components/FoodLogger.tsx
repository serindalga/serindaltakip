import React, { useState, useEffect, useRef } from 'react';
import {
  Search,
  Sparkles,
  Camera,
  Mic,
  Square,
  ScanBarcode,
  Plus,
  Check,
  X,
  Tag,
  Bookmark,
  History,
  Flame,
  Loader2,
  Edit3
} from 'lucide-react';
import {
  MealType,
  DEFAULT_MEAL_OPTIONS,
  CustomProduct,
  FoodLogEntry,
  DataSourceType,
  ClarificationQuestion,
  SavedMeal,
  CookingState,
  MilkType
} from '../types';
import { dbService } from '../services/db';
import {
  callAiApi,
  cancelPhotoAnalysis,
  startPhotoAnalysisSignal,
  searchFoodDatabase,
  compressImageToBase64,
  blobToBase64,
  MILK_PRESETS,
  computeMilkMacros
} from '../services/apiClient';

interface Props {
  date: string;
  initialMeal: MealType;
  onClose: () => void;
  onSaved: () => void;
}

interface PendingFoodItem {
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
  basePer100g?: { kcal: number; protein: number; carbs: number; fat: number };
}

const EXTENDED_MEAL_OPTIONS: string[] = [
  ...DEFAULT_MEAL_OPTIONS,
  'Öğün 1',
  'Öğün 2',
  'Öğün 3',
  'Öğün 4',
  'Öğün 5',
  'Öğün 6',
  'Öğün 7',
  'Öğün 8'
];

export const FoodLogger: React.FC<Props> = ({ date, initialMeal, onClose, onSaved }) => {
  const [meal, setMeal] = useState<MealType>(initialMeal);
  const [customMealInput, setCustomMealInput] = useState('');
  const [mode, setMode] = useState<'search' | 'ai_text' | 'photo' | 'mic' | 'label' | 'quick'>('search');

  // Arama & Veritabanı
  const [searchQuery, setSearchQuery] = useState('');
  const [barcodeInput, setBarcodeInput] = useState('');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [customProducts, setCustomProducts] = useState<CustomProduct[]>([]);
  const [savedMeals, setSavedMeals] = useState<SavedMeal[]>([]);
  const [frequentFoods, setFrequentFoods] = useState<FoodLogEntry[]>([]);
  const [recentFoods, setRecentFoods] = useState<FoodLogEntry[]>([]);

  // AI & Medya Durumları
  const [aiText, setAiText] = useState('');
  const [aiCookingState, setAiCookingState] = useState<CookingState>('cooked');
  const [milkType, setMilkType] = useState<MilkType>('lactose_free');
  const [milkVolumeMl, setMilkVolumeMl] = useState<number>(200);
  const [customMilkPer100ml, setCustomMilkPer100ml] = useState({
    kcal: 46,
    protein: 3.2,
    carbs: 4.8,
    fat: 1.5
  });
  const [includeMilkInDraft, setIncludeMilkInDraft] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [understoodText, setUnderstoodText] = useState('');

  // Fotoğraf input referansı (2. çekimde aynı/yeni dosya için sıfırlama)
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const labelInputRef = useRef<HTMLInputElement | null>(null);
  const analysisSeqRef = useRef(0);

  // Mikrofon (iOS Safari MediaRecorder uyumlu)
  const [recording, setRecording] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const lastMediaRef = useRef<{ base64: string; mimeType: string } | null>(null);

  // Belirsizlik Soruları + Manuel Override
  const [questions, setQuestions] = useState<ClarificationQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [manualFoodName, setManualFoodName] = useState('');
  const [manualGrams, setManualGrams] = useState<string>('');
  const [manualCookingState, setManualCookingState] = useState<CookingState>('cooked');

  // Onay ve Elle Düzenleme Listesi (Hiçbir şey onaysız kaydedilmez!)
  const [pendingItems, setPendingItems] = useState<PendingFoodItem[]>([]);

  // Etiket Okuma Onayı
  const [pendingLabel, setPendingLabel] = useState<Omit<CustomProduct, 'id' | 'createdAt'> | null>(null);

  useEffect(() => {
    loadLocalLists();
    restoreDraftIfExists();
    return () => {
      cancelPhotoAnalysis();
    };
  }, []);

  async function restoreDraftIfExists() {
    try {
      const draft = await dbService.getAiDraft();
      if (draft && draft.parsedItems && draft.parsedItems.length > 0) {
        setAiText(draft.rawText || '');
        setAiCookingState(draft.cookingState || 'cooked');
        if (draft.milkSpec) {
          setMilkType(draft.milkSpec.type);
          setMilkVolumeMl(draft.milkSpec.volumeMl || 200);
          setIncludeMilkInDraft(true);
        }
        setPendingItems(
          draft.parsedItems.map((it) => ({
            name: it.name,
            grams: it.grams,
            cookingState: it.cookingState,
            kcal: it.kcal,
            protein: it.protein,
            carbs: it.carbs,
            fat: it.fat,
            source: 'AI Tahmini',
            isLiquid: it.isLiquid,
            volumeMl: it.volumeMl
          }))
        );
      }
    } catch {
      // Taslak yoksa sessizce geç
    }
  }

  async function persistDraft(items: PendingFoodItem[], textValue = aiText) {
    if (items.length === 0) return;
    await dbService.saveAiDraft({
      rawText: textValue,
      meal,
      cookingState: aiCookingState,
      milkSpec: includeMilkInDraft
        ? {
            type: milkType,
            label: MILK_PRESETS[milkType].label,
            volumeMl: milkVolumeMl,
            per100ml: milkType === 'custom' ? customMilkPer100ml : MILK_PRESETS[milkType].per100ml
          }
        : undefined,
      parsedItems: items.map((it) => ({
        name: it.name,
        grams: it.grams,
        cookingState: it.cookingState || 'unknown',
        kcal: it.kcal,
        protein: it.protein,
        carbs: it.carbs,
        fat: it.fat,
        isLiquid: it.isLiquid,
        volumeMl: it.volumeMl
      })),
      updatedAt: Date.now()
    });
  }

  async function loadLocalLists() {
    const [prods, meals, allLogs] = await Promise.all([
      dbService.getCustomProducts(),
      dbService.getSavedMeals(),
      dbService.getAllFoodLogs()
    ]);
    setCustomProducts(prods);
    setSavedMeals(meals);

    const sorted = [...allLogs].sort((a, b) => b.timestamp - a.timestamp);
    const seenRecent = new Set<string>();
    const recents: FoodLogEntry[] = [];
    for (const item of sorted) {
      if (!seenRecent.has(item.name) && recents.length < 10) {
        seenRecent.add(item.name);
        recents.push(item);
      }
    }
    setRecentFoods(recents);

    const countMap = new Map<string, { count: number; sample: FoodLogEntry }>();
    for (const item of sorted) {
      const existing = countMap.get(item.name);
      if (existing) existing.count += 1;
      else countMap.set(item.name, { count: 1, sample: item });
    }
    const freq = Array.from(countMap.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 10)
      .map((x) => x.sample);
    setFrequentFoods(freq);
  }

  async function handleDatabaseSearch(e?: React.FormEvent) {
    if (e) e.preventDefault();
    if (!searchQuery.trim() && !barcodeInput.trim()) return;
    setLoading(true);
    setError('');
    try {
      const res = await searchFoodDatabase({
        query: searchQuery.trim() || undefined,
        barcode: barcodeInput.trim() || undefined
      });
      setSearchResults(res);
      if (res.length === 0) {
        setError('Veritabanında bulunamadı. "Etiket Oku" ile ürün etiketini çekip kaydedebilirsin.');
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  function selectDatabaseProduct(prod: any) {
    const grams = prod.requestedGrams || prod.servingSizeGrams || 100;
    const factor = grams / 100;
    const cookingState: CookingState = prod.cookingState || 'unknown';
    const item: PendingFoodItem = {
      name: prod.name,
      brand: prod.brand,
      grams,
      cookingState,
      kcal: Math.round(prod.per100g.kcal * factor),
      protein: Math.round(prod.per100g.protein * factor * 10) / 10,
      carbs: Math.round(prod.per100g.carbs * factor * 10) / 10,
      fat: Math.round(prod.per100g.fat * factor * 10) / 10,
      source: prod.source || 'Veritabanı',
      isLiquid: Boolean(prod.isLiquid),
      volumeMl: prod.isLiquid ? prod.defaultVolumeMl || grams : undefined,
      basePer100g: prod.per100g
    };
    setPendingItems([item]);
    void persistDraft([item]);
  }

  async function runAiFoodAnalysis(
    overrideAnswers?: Record<string, string>,
    overrideMedia?: { base64: string; mimeType: string } | null
  ) {
    const seq = ++analysisSeqRef.current;
    const signal = startPhotoAnalysisSignal();
    setLoading(true);
    setError('');

    const mediaToSend = overrideMedia !== undefined ? overrideMedia : lastMediaRef.current;
    const contextNote = [
      aiText.trim(),
      `Tercih edilen pişirme durumu: ${aiCookingState === 'raw' ? 'Çiğ/Kuru' : 'Pişmiş'}`,
      includeMilkInDraft
        ? `Süt/Sıvı: ${MILK_PRESETS[milkType].label} (${milkVolumeMl} ml)`
        : ''
    ]
      .filter(Boolean)
      .join(' | ');

    try {
      const res = await callAiApi(
        {
          action: 'analyze_food',
          text: contextNote || undefined,
          mediaBase64: mediaToSend?.base64,
          mimeType: mediaToSend?.mimeType,
          clarificationAnswers:
            overrideAnswers || (Object.keys(answers).length > 0 ? answers : undefined)
        },
        { signal }
      );

      if (seq !== analysisSeqRef.current) return;

      setUnderstoodText(res.understoodText || '');

      if (res.needsClarification && Array.isArray(res.questions) && res.questions.length > 0) {
        setQuestions(
          res.questions.map((q: any) => ({
            ...q,
            options: Array.isArray(q.options)
              ? Array.from(new Set([...q.options, '100g', '150g', '200g', '300g', '500g']))
              : ['100g', '150g', '200g', '300g', '500g']
          }))
        );
        setPendingItems([]);
      } else {
        setQuestions([]);
        const items: PendingFoodItem[] = (res.items || []).map((it: any) => ({
          ...it,
          cookingState: it.cookingState || aiCookingState,
          source: 'AI Tahmini' as DataSourceType
        }));

        if (includeMilkInDraft && milkVolumeMl > 0) {
          const mMacros = computeMilkMacros(
            milkType,
            milkVolumeMl,
            milkType === 'custom' ? customMilkPer100ml : undefined
          );
          items.push({
            name: MILK_PRESETS[milkType].label,
            grams: milkVolumeMl,
            cookingState: 'unknown',
            kcal: mMacros.kcal,
            protein: mMacros.protein,
            carbs: mMacros.carbs,
            fat: mMacros.fat,
            source: 'AI Tahmini',
            isLiquid: milkType !== 'water',
            volumeMl: milkVolumeMl
          });
        }

        setPendingItems(items);
        await persistDraft(items);
      }
    } catch (err: any) {
      if (seq !== analysisSeqRef.current) return;
      setError(err.message || 'Analiz sırasında hata oluştu.');
    } finally {
      if (seq === analysisSeqRef.current) {
        setLoading(false);
      }
    }
  }

  async function applyManualClarificationAndAnalyze() {
    const mergedAnswers: Record<string, string> = { ...answers };
    if (manualFoodName.trim()) {
      mergedAnswers.manual_food_name = manualFoodName.trim();
    }
    if (manualGrams.trim()) {
      mergedAnswers.manual_grams = `${manualGrams.trim()}g (${manualCookingState === 'raw' ? 'Çiğ' : 'Pişmiş'})`;
    }
    mergedAnswers.cooking_state = manualCookingState === 'raw' ? 'Çiğ' : 'Pişmiş';
    setAnswers(mergedAnswers);
    await runAiFoodAnalysis(mergedAnswers);
  }

  // 2. fotoğrafta takılma olmadan temiz analiz başlatma
  async function handleFoodPhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    // Aynı veya farklı dosyayı tekrar seçebilmek için input'u hemen sıfırla
    e.target.value = '';

    cancelPhotoAnalysis();
    const seq = ++analysisSeqRef.current;
    setLoading(true);
    setError('');
    setQuestions([]);
    setAnswers({});
    setPendingItems([]);
    setUnderstoodText('');

    try {
      const compressed = await compressImageToBase64(file);
      if (seq !== analysisSeqRef.current) return;
      lastMediaRef.current = compressed;
      await runAiFoodAnalysis({}, compressed);
    } catch (err: any) {
      if (seq !== analysisSeqRef.current) return;
      setError(err.message || 'Fotoğraf okunamadı.');
      setLoading(false);
    }
  }

  async function handleLabelPhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';

    setLoading(true);
    setError('');
    try {
      const compressed = await compressImageToBase64(file);
      const res = await callAiApi({
        action: 'parse_label',
        mediaBase64: compressed.base64,
        mimeType: compressed.mimeType
      });
      setPendingLabel({
        name: res.name,
        brand: res.brand,
        source: 'Etiket',
        servingSizeGrams: res.servingSizeGrams || 100,
        per100g: res.per100g
      });
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function confirmAndSaveLabel() {
    if (!pendingLabel) return;
    const newProd: CustomProduct = {
      ...pendingLabel,
      id: crypto.randomUUID(),
      createdAt: Date.now()
    };
    await dbService.saveCustomProduct(newProd);
    await loadLocalLists();
    selectDatabaseProduct(newProd);
    setPendingLabel(null);
  }

  async function startRecording() {
    setError('');
    setUnderstoodText('');
    setQuestions([]);
    setAnswers({});
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/mp4')
        ? 'audio/mp4'
        : MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : '';

      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      audioChunksRef.current = [];

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const actualMime = recorder.mimeType || mimeType || 'audio/mp4';
        const blob = new Blob(audioChunksRef.current, { type: actualMime });
        setLoading(true);
        try {
          const base64 = await blobToBase64(blob);
          const media = { base64, mimeType: actualMime };
          lastMediaRef.current = media;
          await runAiFoodAnalysis({}, media);
        } catch (err: any) {
          setError(err.message);
          setLoading(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      setError('Mikrofon izni alınamadı. Tarayıcı/iPhone mikrofon iznini kontrol et.');
    }
  }

  function stopRecording() {
    if (mediaRecorderRef.current && recording) {
      mediaRecorderRef.current.stop();
      setRecording(false);
    }
  }

  function updatePendingItem(index: number, field: keyof PendingFoodItem, value: any) {
    setPendingItems((prev) => {
      const next = prev.map((item, idx) => {
        if (idx !== index) return item;
        if (field === 'grams') {
          const newGrams = Math.max(0, Number(value) || 0);
          if (item.basePer100g) {
            const f = newGrams / 100;
            return {
              ...item,
              grams: newGrams,
              kcal: Math.round(item.basePer100g.kcal * f),
              protein: Math.round(item.basePer100g.protein * f * 10) / 10,
              carbs: Math.round(item.basePer100g.carbs * f * 10) / 10,
              fat: Math.round(item.basePer100g.fat * f * 10) / 10,
              volumeMl: item.isLiquid ? newGrams : item.volumeMl
            };
          } else if (item.grams > 0) {
            const ratio = newGrams / item.grams;
            return {
              ...item,
              grams: newGrams,
              kcal: Math.round(item.kcal * ratio),
              protein: Math.round(item.protein * ratio * 10) / 10,
              carbs: Math.round(item.carbs * ratio * 10) / 10,
              fat: Math.round(item.fat * ratio * 10) / 10,
              volumeMl: item.isLiquid ? newGrams : item.volumeMl
            };
          }
        }
        return { ...item, [field]: value };
      });
      void persistDraft(next);
      return next;
    });
  }

  async function handleConfirmSave() {
    const activeMeal = customMealInput.trim() || meal;
    for (const item of pendingItems) {
      await dbService.addFoodLog({
        id: crypto.randomUUID(),
        date,
        meal: activeMeal,
        name: item.name,
        brand: item.brand,
        grams: Number(item.grams),
        cookingState: item.cookingState,
        kcal: Number(item.kcal),
        protein: Number(item.protein),
        carbs: Number(item.carbs),
        fat: Number(item.fat),
        source: item.source,
        isLiquid: item.isLiquid,
        volumeMl: item.volumeMl,
        timestamp: Date.now()
      });
    }
    await dbService.clearAiDraft();
    onSaved();
    onClose();
  }

  function handleTabChange(nextMode: typeof mode) {
    setMode(nextMode);
    setError('');
    setQuestions([]);
    // Taslak kaybolmasın: pendingItems'i sıfırlamıyoruz, kullanıcı isterse Vazgeç ile temizler
    if (nextMode === 'ai_text') {
      lastMediaRef.current = null;
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-bg flex flex-col pt-safe pb-safe overflow-y-auto">
      {/* Üst Bar */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-card sticky top-0 z-10 gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-bold text-lg text-white">Besin Ekle</h2>
          <select
            value={meal}
            onChange={(e) => setMeal(e.target.value as MealType)}
            className="bg-zinc-800 text-accent text-xs font-semibold px-2 py-1 rounded outline-none"
          >
            {EXTENDED_MEAL_OPTIONS.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
          <input
            type="text"
            value={customMealInput}
            onChange={(e) => setCustomMealInput(e.target.value)}
            placeholder="Özel öğün adı (opsiyonel)"
            className="bg-zinc-900 border border-zinc-700 text-xs text-zinc-200 px-2 py-1 rounded outline-none focus:border-accent w-36"
          />
        </div>
        <button
          onClick={() => {
            cancelPhotoAnalysis();
            onClose();
          }}
          className="p-2 bg-zinc-800 rounded-full text-zinc-300 shrink-0"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Sekmeler */}
      <div className="grid grid-cols-6 gap-1 p-2 bg-card border-b border-border text-[11px]">
        <button
          onClick={() => handleTabChange('search')}
          className={`flex flex-col items-center py-2 rounded-lg ${mode === 'search' ? 'bg-accent text-black font-bold' : 'text-zinc-400'}`}
        >
          <Search className="w-4 h-4 mb-1" />
          Ara
        </button>
        <button
          onClick={() => handleTabChange('ai_text')}
          className={`flex flex-col items-center py-2 rounded-lg ${mode === 'ai_text' ? 'bg-accent text-black font-bold' : 'text-zinc-400'}`}
        >
          <Sparkles className="w-4 h-4 mb-1" />
          AI Yazı
        </button>
        <button
          onClick={() => handleTabChange('photo')}
          className={`flex flex-col items-center py-2 rounded-lg ${mode === 'photo' ? 'bg-accent text-black font-bold' : 'text-zinc-400'}`}
        >
          <Camera className="w-4 h-4 mb-1" />
          Fotoğraf
        </button>
        <button
          onClick={() => handleTabChange('mic')}
          className={`flex flex-col items-center py-2 rounded-lg ${mode === 'mic' ? 'bg-accent text-black font-bold' : 'text-zinc-400'}`}
        >
          <Mic className="w-4 h-4 mb-1" />
          Ses
        </button>
        <button
          onClick={() => handleTabChange('label')}
          className={`flex flex-col items-center py-2 rounded-lg ${mode === 'label' ? 'bg-accent text-black font-bold' : 'text-zinc-400'}`}
        >
          <Tag className="w-4 h-4 mb-1" />
          Etiket
        </button>
        <button
          onClick={() => handleTabChange('quick')}
          className={`flex flex-col items-center py-2 rounded-lg ${mode === 'quick' ? 'bg-accent text-black font-bold' : 'text-zinc-400'}`}
        >
          <Bookmark className="w-4 h-4 mb-1" />
          Kayıtlı
        </button>
      </div>

      <div className="p-4 flex-1 space-y-4">
        {error && (
          <div className="p-3 bg-red-950/60 border border-red-800 rounded-xl text-red-200 text-sm">
            {error}
          </div>
        )}

        {understoodText && (
          <div className="p-3 bg-zinc-900 border border-zinc-700 rounded-xl text-sm">
            <span className="text-xs text-accent font-semibold block mb-1">AI Ne Anladı:</span>
            <p className="text-zinc-200">"{understoodText}"</p>
          </div>
        )}

        {/* BELİRSİZLİK SORULARI + MANUEL YEMEK & GRAM & PİŞMİŞ/ÇİĞ */}
        {questions.length > 0 && (
          <div className="space-y-4 bg-card p-4 rounded-2xl border border-amber-500/40">
            <h3 className="font-semibold text-amber-400 text-sm">
              Kaydetmeden önce netleştirelim:
            </h3>

            {questions.map((q) => (
              <div key={q.id} className="space-y-2">
                <p className="text-sm text-zinc-200">{q.question}</p>
                <div className="flex flex-wrap gap-2">
                  {q.options.map((opt) => {
                    const selected = answers[q.id] === opt;
                    return (
                      <button
                        key={opt}
                        onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: opt }))}
                        className={`px-3 py-2 rounded-xl text-xs font-medium border transition ${
                          selected
                            ? 'bg-accent text-black border-accent font-bold'
                            : 'bg-zinc-900 text-zinc-300 border-zinc-700'
                        }`}
                      >
                        {opt}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-zinc-800">
              <input
                type="text"
                value={manualFoodName}
                onChange={(e) => setManualFoodName(e.target.value)}
                placeholder="Yemek adını manuel yaz..."
                className="bg-zinc-900 border border-zinc-700 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-accent"
              />
              <input
                type="number"
                value={manualGrams}
                onChange={(e) => setManualGrams(e.target.value)}
                placeholder="Özel gram (örn. 350)"
                className="bg-zinc-900 border border-zinc-700 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-accent"
              />
              <select
                value={manualCookingState}
                onChange={(e) => setManualCookingState(e.target.value as CookingState)}
                className="bg-zinc-900 border border-zinc-700 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-accent"
              >
                <option value="cooked">Pişmiş ağırlık hesapla</option>
                <option value="raw">Çiğ / Kuru ağırlık hesapla</option>
              </select>
            </div>

            <button
              disabled={loading}
              onClick={applyManualClarificationAndAnalyze}
              className="w-full py-3 bg-accent text-black font-bold rounded-xl flex items-center justify-center gap-2"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
              Yanıtlarla Hesapla
            </button>
          </div>
        )}

        {/* ONAY VE ELLE DÜZENLEME EKRANI */}
        {pendingItems.length > 0 && (
          <div className="space-y-3 bg-card p-4 rounded-2xl border border-accent/50">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-accent text-sm flex items-center gap-1.5">
                <Edit3 className="w-4 h-4" /> Onay ve Düzenleme (Taslak Korundu)
              </h3>
              <span className="text-[11px] text-zinc-400">Gram & pişmiş/çiğ düzenlenebilir</span>
            </div>

            {pendingItems.map((item, idx) => (
              <div key={idx} className="p-3 bg-zinc-900 rounded-xl border border-zinc-800 space-y-2.5">
                <div className="flex justify-between items-center gap-2">
                  <input
                    type="text"
                    value={item.name}
                    onChange={(e) => updatePendingItem(idx, 'name', e.target.value)}
                    className="bg-transparent font-semibold text-white text-sm border-b border-zinc-700 focus:border-accent outline-none flex-1"
                  />
                  <select
                    value={item.cookingState || 'unknown'}
                    onChange={(e) => updatePendingItem(idx, 'cookingState', e.target.value as CookingState)}
                    className="bg-zinc-800 text-[11px] text-zinc-200 px-2 py-1 rounded border border-zinc-700"
                  >
                    <option value="cooked">Pişmiş</option>
                    <option value="raw">Çiğ/Kuru</option>
                    <option value="unknown">Belirsiz</option>
                  </select>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-300 border border-zinc-700 shrink-0">
                    {item.source}
                  </span>
                </div>

                <div className="grid grid-cols-5 gap-1.5 text-center">
                  <div>
                    <label className="text-[10px] text-zinc-400 block">Gram/ml</label>
                    <input
                      type="number"
                      value={item.grams}
                      onChange={(e) => updatePendingItem(idx, 'grams', Number(e.target.value))}
                      className="w-full bg-zinc-950 border border-zinc-700 rounded-lg py-1.5 text-center text-xs font-bold text-white"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-zinc-400 block">Kcal</label>
                    <input
                      type="number"
                      value={item.kcal}
                      onChange={(e) => updatePendingItem(idx, 'kcal', Number(e.target.value))}
                      className="w-full bg-zinc-950 border border-zinc-700 rounded-lg py-1.5 text-center text-xs font-bold text-emerald-400"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-zinc-400 block">Prot (g)</label>
                    <input
                      type="number"
                      step="0.1"
                      value={item.protein}
                      onChange={(e) => updatePendingItem(idx, 'protein', Number(e.target.value))}
                      className="w-full bg-zinc-950 border border-zinc-700 rounded-lg py-1.5 text-center text-xs font-bold text-blue-400"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-zinc-400 block">Karb (g)</label>
                    <input
                      type="number"
                      step="0.1"
                      value={item.carbs}
                      onChange={(e) => updatePendingItem(idx, 'carbs', Number(e.target.value))}
                      className="w-full bg-zinc-950 border border-zinc-700 rounded-lg py-1.5 text-center text-xs font-bold text-amber-400"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] text-zinc-400 block">Yağ (g)</label>
                    <input
                      type="number"
                      step="0.1"
                      value={item.fat}
                      onChange={(e) => updatePendingItem(idx, 'fat', Number(e.target.value))}
                      className="w-full bg-zinc-950 border border-zinc-700 rounded-lg py-1.5 text-center text-xs font-bold text-rose-400"
                    />
                  </div>
                </div>
              </div>
            ))}

            <div className="flex gap-2 pt-1">
              <button
                onClick={() => {
                  setPendingItems([]);
                  void dbService.clearAiDraft();
                }}
                className="flex-1 py-3 bg-zinc-800 text-zinc-300 font-semibold rounded-xl text-sm"
              >
                Vazgeç
              </button>
              <button
                onClick={handleConfirmSave}
                className="flex-[2] py-3 bg-accent text-black font-bold rounded-xl text-sm flex items-center justify-center gap-2"
              >
                <Check className="w-5 h-5" /> Onayla ve Kaydet
              </button>
            </div>
          </div>
        )}

        {/* MOD 1: VERİTABANI VE BARKOD ARAMA */}
        {mode === 'search' && pendingItems.length === 0 && (
          <div className="space-y-4">
            <form onSubmit={handleDatabaseSearch} className="space-y-2">
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="Örn: 300gr tavuk göğsü, çiğ pirinç, laktozsuz süt..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="flex-1 bg-card border border-border rounded-xl px-3 py-3 text-sm text-white outline-none focus:border-accent"
                />
                <button
                  type="submit"
                  disabled={loading}
                  className="px-4 bg-accent text-black font-bold rounded-xl text-sm"
                >
                  {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Ara'}
                </button>
              </div>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <ScanBarcode className="w-4 h-4 text-zinc-400 absolute left-3 top-3.5" />
                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder="Barkod numarası gir..."
                    value={barcodeInput}
                    onChange={(e) => setBarcodeInput(e.target.value)}
                    className="w-full bg-card border border-border rounded-xl pl-9 pr-3 py-2.5 text-sm text-white outline-none focus:border-accent"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => handleDatabaseSearch()}
                  className="px-3 bg-zinc-800 text-zinc-200 rounded-xl text-xs font-semibold"
                >
                  Barkod Bul
                </button>
              </div>
            </form>

            {customProducts.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">
                  Ürünlerim (Etiket / Kayıtlı)
                </h4>
                {customProducts
                  .filter((p) =>
                    !searchQuery ? true : p.name.toLowerCase().includes(searchQuery.toLowerCase())
                  )
                  .map((p) => (
                    <button
                      key={p.id}
                      onClick={() => selectDatabaseProduct(p)}
                      className="w-full text-left p-3 bg-card hover:bg-cardHover border border-border rounded-xl flex justify-between items-center"
                    >
                      <div>
                        <div className="font-semibold text-sm text-white">{p.name}</div>
                        <div className="text-xs text-zinc-400">
                          {p.brand} • 100g: {p.per100g.kcal} kcal (P:{p.per100g.protein}g K:{p.per100g.carbs}g Y:{p.per100g.fat}g)
                        </div>
                      </div>
                      <span className="text-[10px] px-2 py-1 rounded bg-emerald-950 text-emerald-400 border border-emerald-800">
                        {p.source}
                      </span>
                    </button>
                  ))}
              </div>
            )}

            {searchResults.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">
                  Veritabanı Sonuçları ({searchResults.length})
                </h4>
                {searchResults.map((item) => (
                  <button
                    key={item.id}
                    onClick={() => selectDatabaseProduct(item)}
                    className="w-full text-left p-3 bg-card hover:bg-cardHover border border-border rounded-xl flex justify-between items-center"
                  >
                    <div className="pr-2">
                      <div className="font-semibold text-sm text-white flex items-center gap-2">
                        <span>{item.name}</span>
                        {item.cookingState === 'raw' && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-950 text-amber-300 border border-amber-700">
                            Çiğ
                          </span>
                        )}
                        {item.cookingState === 'cooked' && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-950 text-emerald-300 border border-emerald-700">
                            Pişmiş
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-zinc-400">
                        {item.category || item.databaseName} • 100g: {item.per100g.kcal} kcal (P:{item.per100g.protein}g K:{item.per100g.carbs}g Y:{item.per100g.fat}g)
                        {item.requestedGrams ? ` • Öneri: ${item.requestedGrams}g` : ''}
                      </div>
                    </div>
                    <Plus className="w-5 h-5 text-accent shrink-0" />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* MOD 2: SERBEST YAZI ("AI ile bul") */}
        {mode === 'ai_text' && pendingItems.length === 0 && questions.length === 0 && (
          <div className="space-y-3">
            <textarea
              rows={3}
              placeholder="Örn: 500g çiğ pirinçten pilav, 300g pişmiş tavuk göğsü ve laktozsuz sütlü kahve..."
              value={aiText}
              onChange={(e) => setAiText(e.target.value)}
              className="w-full bg-card border border-border rounded-xl p-3 text-sm text-white outline-none focus:border-accent"
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 bg-card p-3 rounded-xl border border-border text-xs">
              <div>
                <label className="text-zinc-400 block mb-1">Varsayılan Pişirme Durumu</label>
                <select
                  value={aiCookingState}
                  onChange={(e) => setAiCookingState(e.target.value as CookingState)}
                  className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-2.5 py-2 text-white"
                >
                  <option value="cooked">Pişmiş</option>
                  <option value="raw">Çiğ / Kuru</option>
                </select>
              </div>
              <div className="flex flex-col justify-between">
                <label className="flex items-center gap-2 text-zinc-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeMilkInDraft}
                    onChange={(e) => setIncludeMilkInDraft(e.target.checked)}
                    className="accent-emerald-400"
                  />
                  Süt / Sıvı Ekle (Otomatik Sıvı Senkronu)
                </label>
                {includeMilkInDraft && (
                  <div className="flex gap-1.5 mt-1.5">
                    <select
                      value={milkType}
                      onChange={(e) => setMilkType(e.target.value as MilkType)}
                      className="flex-1 bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1.5 text-white"
                    >
                      {Object.entries(MILK_PRESETS).map(([key, preset]) => (
                        <option key={key} value={key}>
                          {preset.label}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      value={milkVolumeMl}
                      onChange={(e) => setMilkVolumeMl(Number(e.target.value) || 0)}
                      className="w-20 bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1.5 text-white text-center"
                      placeholder="ml"
                    />
                  </div>
                )}
              </div>
            </div>

            {milkType === 'custom' && includeMilkInDraft && (
              <div className="grid grid-cols-4 gap-2 bg-card p-3 rounded-xl border border-zinc-700 text-xs text-center">
                <div>
                  <span className="text-[10px] text-zinc-400 block">100ml Kcal</span>
                  <input
                    type="number"
                    value={customMilkPer100ml.kcal}
                    onChange={(e) =>
                      setCustomMilkPer100ml({ ...customMilkPer100ml, kcal: Number(e.target.value) })
                    }
                    className="w-full bg-zinc-900 border border-zinc-700 rounded py-1 text-white"
                  />
                </div>
                <div>
                  <span className="text-[10px] text-zinc-400 block">Protein</span>
                  <input
                    type="number"
                    step="0.1"
                    value={customMilkPer100ml.protein}
                    onChange={(e) =>
                      setCustomMilkPer100ml({ ...customMilkPer100ml, protein: Number(e.target.value) })
                    }
                    className="w-full bg-zinc-900 border border-zinc-700 rounded py-1 text-white"
                  />
                </div>
                <div>
                  <span className="text-[10px] text-zinc-400 block">Karb</span>
                  <input
                    type="number"
                    step="0.1"
                    value={customMilkPer100ml.carbs}
                    onChange={(e) =>
                      setCustomMilkPer100ml({ ...customMilkPer100ml, carbs: Number(e.target.value) })
                    }
                    className="w-full bg-zinc-900 border border-zinc-700 rounded py-1 text-white"
                  />
                </div>
                <div>
                  <span className="text-[10px] text-zinc-400 block">Yağ</span>
                  <input
                    type="number"
                    step="0.1"
                    value={customMilkPer100ml.fat}
                    onChange={(e) =>
                      setCustomMilkPer100ml({ ...customMilkPer100ml, fat: Number(e.target.value) })
                    }
                    className="w-full bg-zinc-900 border border-zinc-700 rounded py-1 text-white"
                  />
                </div>
              </div>
            )}

            <button
              disabled={loading || !aiText.trim()}
              onClick={() => {
                setQuestions([]);
                setAnswers({});
                void runAiFoodAnalysis({});
              }}
              className="w-full py-3.5 bg-accent disabled:opacity-50 text-black font-bold rounded-xl flex items-center justify-center gap-2"
            >
              {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : <Sparkles className="w-5 h-5" />}
              AI ile Bul
            </button>
          </div>
        )}

        {/* MOD 3: YEMEK FOTOĞRAFI */}
        {mode === 'photo' && pendingItems.length === 0 && questions.length === 0 && (
          <div className="space-y-3 text-center">
            <label className="block border-2 border-dashed border-zinc-700 rounded-2xl p-8 bg-card cursor-pointer hover:border-accent">
              <Camera className="w-10 h-10 text-accent mx-auto mb-2" />
              <span className="font-semibold text-sm text-white block">
                Yemek Fotoğrafı Çek veya Seç
              </span>
              <span className="text-xs text-zinc-400 mt-1 block">
                2. çekimde önceki isteği otomatik iptal eder; manuel gram & pişmiş/çiğ sorar
              </span>
              <input
                ref={photoInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handleFoodPhotoUpload}
                className="hidden"
              />
            </label>
            {loading && (
              <div className="flex items-center justify-center gap-3 text-accent text-sm py-2">
                <Loader2 className="w-5 h-5 animate-spin" />
                <span>Fotoğraf analiz ediliyor...</span>
                <button
                  type="button"
                  onClick={() => {
                    analysisSeqRef.current += 1;
                    cancelPhotoAnalysis();
                    setLoading(false);
                  }}
                  className="text-xs px-2.5 py-1 rounded bg-zinc-800 text-zinc-200 border border-zinc-700"
                >
                  İptal
                </button>
              </div>
            )}
          </div>
        )}

        {/* MOD 4: MİKROFON */}
        {mode === 'mic' && pendingItems.length === 0 && questions.length === 0 && (
          <div className="bg-card border border-border rounded-2xl p-6 text-center space-y-4">
            <p className="text-sm text-zinc-300">
              Ne yediğini söyle. Belirsiz bir şey varsa kaydetmeden önce butonlarla soracağım.
            </p>
            {!recording ? (
              <button
                disabled={loading}
                onClick={startRecording}
                className="w-20 h-20 rounded-full bg-accent text-black flex items-center justify-center mx-auto shadow-lg shadow-emerald-500/20 active:scale-95 transition"
              >
                {loading ? <Loader2 className="w-8 h-8 animate-spin" /> : <Mic className="w-8 h-8" />}
              </button>
            ) : (
              <button
                onClick={stopRecording}
                className="w-20 h-20 rounded-full bg-red-500 text-white flex items-center justify-center mx-auto animate-pulse"
              >
                <Square className="w-8 h-8" />
              </button>
            )}
            <div className="text-xs font-semibold text-zinc-400">
              {recording ? 'Dinliyorum... Bitirmek için dokun' : loading ? 'Ses işleniyor...' : 'Kayda başlamak için dokun'}
            </div>
          </div>
        )}

        {/* MOD 5: BESİN ETİKETİ OKUMA */}
        {mode === 'label' && pendingItems.length === 0 && (
          <div className="space-y-4">
            {!pendingLabel ? (
              <label className="block border-2 border-dashed border-zinc-700 rounded-2xl p-8 bg-card text-center cursor-pointer hover:border-accent">
                <Tag className="w-10 h-10 text-accent mx-auto mb-2" />
                <span className="font-semibold text-sm text-white block">
                  Besin Değerleri Etiketini Çek
                </span>
                <span className="text-xs text-zinc-400 mt-1 block">
                  Paketli ürünlerin arka etiketini oku ve "Ürünlerim"e kaydet
                </span>
                <input
                  ref={labelInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handleLabelPhotoUpload}
                  className="hidden"
                />
              </label>
            ) : (
              <div className="bg-card border border-accent/50 rounded-2xl p-4 space-y-3">
                <h3 className="font-bold text-accent text-sm">Okunan Etiket Değerleri (100g Bazında)</h3>
                <div className="space-y-2">
                  <input
                    type="text"
                    value={pendingLabel.name}
                    onChange={(e) => setPendingLabel({ ...pendingLabel, name: e.target.value })}
                    className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-white"
                    placeholder="Ürün Adı"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={pendingLabel.brand}
                      onChange={(e) => setPendingLabel({ ...pendingLabel, brand: e.target.value })}
                      className="bg-zinc-900 border border-zinc-700 rounded-lg px-3 py-2 text-xs text-white"
                      placeholder="Marka"
                    />
                    <div className="flex items-center gap-1 bg-zinc-900 border border-zinc-700 rounded-lg px-2">
                      <span className="text-[11px] text-zinc-400">Ölçek(g):</span>
                      <input
                        type="number"
                        value={pendingLabel.servingSizeGrams}
                        onChange={(e) =>
                          setPendingLabel({ ...pendingLabel, servingSizeGrams: Number(e.target.value) })
                        }
                        className="w-full bg-transparent text-xs text-white font-bold outline-none"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-4 gap-2 text-center pt-1">
                    <div>
                      <span className="text-[10px] text-zinc-400 block">100g Kcal</span>
                      <input
                        type="number"
                        value={pendingLabel.per100g.kcal}
                        onChange={(e) =>
                          setPendingLabel({
                            ...pendingLabel,
                            per100g: { ...pendingLabel.per100g, kcal: Number(e.target.value) }
                          })
                        }
                        className="w-full bg-zinc-900 border border-zinc-700 rounded py-1.5 text-center text-xs font-bold text-emerald-400"
                      />
                    </div>
                    <div>
                      <span className="text-[10px] text-zinc-400 block">Protein</span>
                      <input
                        type="number"
                        value={pendingLabel.per100g.protein}
                        onChange={(e) =>
                          setPendingLabel({
                            ...pendingLabel,
                            per100g: { ...pendingLabel.per100g, protein: Number(e.target.value) }
                          })
                        }
                        className="w-full bg-zinc-900 border border-zinc-700 rounded py-1.5 text-center text-xs font-bold text-blue-400"
                      />
                    </div>
                    <div>
                      <span className="text-[10px] text-zinc-400 block">Karb</span>
                      <input
                        type="number"
                        value={pendingLabel.per100g.carbs}
                        onChange={(e) =>
                          setPendingLabel({
                            ...pendingLabel,
                            per100g: { ...pendingLabel.per100g, carbs: Number(e.target.value) }
                          })
                        }
                        className="w-full bg-zinc-900 border border-zinc-700 rounded py-1.5 text-center text-xs font-bold text-amber-400"
                      />
                    </div>
                    <div>
                      <span className="text-[10px] text-zinc-400 block">Yağ</span>
                      <input
                        type="number"
                        value={pendingLabel.per100g.fat}
                        onChange={(e) =>
                          setPendingLabel({
                            ...pendingLabel,
                            per100g: { ...pendingLabel.per100g, fat: Number(e.target.value) }
                          })
                        }
                        className="w-full bg-zinc-900 border border-zinc-700 rounded py-1.5 text-center text-xs font-bold text-rose-400"
                      />
                    </div>
                  </div>
                </div>
                <button
                  onClick={confirmAndSaveLabel}
                  className="w-full py-3 bg-accent text-black font-bold rounded-xl text-sm"
                >
                  Onayla ve "Ürünlerim"e Kaydet
                </button>
              </div>
            )}
            {loading && (
              <div className="flex items-center justify-center gap-2 text-accent text-sm">
                <Loader2 className="w-5 h-5 animate-spin" /> Etiket okunuyor...
              </div>
            )}
          </div>
        )}

        {/* MOD 6: SIK YEDİKLERİM, SON EKLENENLER VE KAYITLI ÖĞÜNLER */}
        {mode === 'quick' && pendingItems.length === 0 && (
          <div className="space-y-5">
            {savedMeals.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-accent uppercase flex items-center gap-1">
                  <Bookmark className="w-3.5 h-3.5" /> Kayıtlı Öğünlerim
                </h4>
                {savedMeals.map((sm) => (
                  <button
                    key={sm.id}
                    onClick={() => {
                      const items = sm.items.map((i) => ({ ...i }));
                      setPendingItems(items);
                      void persistDraft(items);
                    }}
                    className="w-full text-left p-3 bg-card border border-border rounded-xl flex justify-between items-center"
                  >
                    <div>
                      <div className="font-semibold text-sm text-white">{sm.name}</div>
                      <div className="text-xs text-zinc-400">
                        {sm.items.length} besin •{' '}
                        {Math.round(sm.items.reduce((s, x) => s + x.kcal, 0))} kcal
                      </div>
                    </div>
                    <Plus className="w-5 h-5 text-accent" />
                  </button>
                ))}
              </div>
            )}

            {frequentFoods.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-zinc-400 uppercase flex items-center gap-1">
                  <Flame className="w-3.5 h-3.5 text-amber-400" /> Sık Yediklerim
                </h4>
                {frequentFoods.map((f) => (
                  <button
                    key={f.id}
                    onClick={() => {
                      const items: PendingFoodItem[] = [
                        {
                          name: f.name,
                          brand: f.brand,
                          grams: f.grams,
                          cookingState: f.cookingState,
                          kcal: f.kcal,
                          protein: f.protein,
                          carbs: f.carbs,
                          fat: f.fat,
                          source: f.source,
                          isLiquid: f.isLiquid,
                          volumeMl: f.volumeMl
                        }
                      ];
                      setPendingItems(items);
                      void persistDraft(items);
                    }}
                    className="w-full text-left p-3 bg-card border border-border rounded-xl flex justify-between items-center"
                  >
                    <div>
                      <div className="font-medium text-sm text-white">{f.name}</div>
                      <div className="text-xs text-zinc-400">
                        {f.grams}g • {f.kcal} kcal (P:{f.protein}g)
                      </div>
                    </div>
                    <span className="text-[10px] text-zinc-400 bg-zinc-800 px-2 py-0.5 rounded">
                      {f.source}
                    </span>
                  </button>
                ))}
              </div>
            )}

            {recentFoods.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-zinc-400 uppercase flex items-center gap-1">
                  <History className="w-3.5 h-3.5" /> Son Eklenenler
                </h4>
                {recentFoods.map((f) => (
                  <button
                    key={f.id}
                    onClick={() => {
                      const items: PendingFoodItem[] = [
                        {
                          name: f.name,
                          brand: f.brand,
                          grams: f.grams,
                          cookingState: f.cookingState,
                          kcal: f.kcal,
                          protein: f.protein,
                          carbs: f.carbs,
                          fat: f.fat,
                          source: f.source,
                          isLiquid: f.isLiquid,
                          volumeMl: f.volumeMl
                        }
                      ];
                      setPendingItems(items);
                      void persistDraft(items);
                    }}
                    className="w-full text-left p-3 bg-card border border-border rounded-xl flex justify-between items-center"
                  >
                    <div>
                      <div className="font-medium text-sm text-white">{f.name}</div>
                      <div className="text-xs text-zinc-400">
                        {f.grams}g • {f.kcal} kcal
                      </div>
                    </div>
                    <Plus className="w-4 h-4 text-zinc-400" />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};