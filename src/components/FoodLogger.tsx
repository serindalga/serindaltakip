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
  CustomProduct,
  FoodLogEntry,
  DataSourceType,
  ClarificationQuestion,
  SavedMeal
} from '../types';
import { dbService } from '../services/db';
import {
  callAiApi,
  searchFoodDatabase,
  compressImageToBase64,
  blobToBase64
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
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  source: DataSourceType;
  isLiquid?: boolean;
  volumeMl?: number;
  basePer100g?: { kcal: number; protein: number; carbs: number; fat: number };
}

export const FoodLogger: React.FC<Props> = ({ date, initialMeal, onClose, onSaved }) => {
  const [meal, setMeal] = useState<MealType>(initialMeal);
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
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [understoodText, setUnderstoodText] = useState('');

  // Mikrofon (iOS Safari MediaRecorder uyumlu)
  const [recording, setRecording] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const lastMediaRef = useRef<{ base64: string; mimeType: string } | null>(null);

  // Belirsizlik Soruları
  const [questions, setQuestions] = useState<ClarificationQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});

  // Onay ve Elle Düzenleme Listesi (Hiçbir şey onaysız kaydedilmez!)
  const [pendingItems, setPendingItems] = useState<PendingFoodItem[]>([]);

  // Etiket Okuma Onayı
  const [pendingLabel, setPendingLabel] = useState<Omit<CustomProduct, 'id' | 'createdAt'> | null>(null);

  useEffect(() => {
    loadLocalLists();
  }, []);

  async function loadLocalLists() {
    const [prods, meals, allLogs] = await Promise.all([
      dbService.getCustomProducts(),
      dbService.getSavedMeals(),
      dbService.getAllFoodLogs()
    ]);
    setCustomProducts(prods);
    setSavedMeals(meals);

    // Son eklenenler (tekilleştirilmiş)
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

    // Sık yediklerim
    const countMap = new Map<string, { count: number; sample: FoodLogEntry }>();
    for (const item of sorted) {
      const existing = countMap.get(item.name);
      if (existing) {
        existing.count += 1;
      } else {
        countMap.set(item.name, { count: 1, sample: item });
      }
    }
    const freq = Array.from(countMap.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 10)
      .map((x) => x.sample);
    setFrequentFoods(freq);
  }

  // Open Food Facts + USDA Arama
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

  // Veritabanı veya Özel Ürünü Onay Ekranına Al
  function selectDatabaseProduct(prod: any) {
    const grams = prod.servingSizeGrams || 100;
    const factor = grams / 100;
    setPendingItems([
      {
        name: prod.name,
        brand: prod.brand,
        grams,
        kcal: Math.round(prod.per100g.kcal * factor),
        protein: Math.round(prod.per100g.protein * factor * 10) / 10,
        carbs: Math.round(prod.per100g.carbs * factor * 10) / 10,
        fat: Math.round(prod.per100g.fat * factor * 10) / 10,
        source: prod.source || 'Veritabanı',
        basePer100g: prod.per100g
      }
    ]);
  }

  // AI Yemek Analizi Çalıştır
  async function runAiFoodAnalysis(overrideAnswers?: Record<string, string>) {
    setLoading(true);
    setError('');
    try {
      const res = await callAiApi({
        action: 'analyze_food',
        text: aiText || undefined,
        mediaBase64: lastMediaRef.current?.base64,
        mimeType: lastMediaRef.current?.mimeType,
        clarificationAnswers: overrideAnswers || (Object.keys(answers).length > 0 ? answers : undefined)
      });

      setUnderstoodText(res.understoodText || '');

      if (res.needsClarification && Array.isArray(res.questions) && res.questions.length > 0) {
        setQuestions(res.questions);
        setPendingItems([]);
      } else {
        setQuestions([]);
        setPendingItems(
          (res.items || []).map((it: any) => ({
            ...it,
            source: 'AI Tahmini' as DataSourceType
          }))
        );
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  // Yemek Fotoğrafı Seçildiğinde
  async function handleFoodPhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setLoading(true);
    setError('');
    try {
      const compressed = await compressImageToBase64(file);
      lastMediaRef.current = compressed;
      setQuestions([]);
      setAnswers({});
      await runAiFoodAnalysis({});
    } catch (err: any) {
      setError(err.message);
      setLoading(false);
    }
  }

  // Besin Etiketi Fotoğrafı Okuma (HIQ, Proteinocean, BigJoy vb.)
  async function handleLabelPhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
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

  // Okunan Etiketi "Ürünlerim"e Kaydet ve Onay Ekranına Aktar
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

  // iPhone Safari & PWA Uyumlu Mikrofon Kaydı
  async function startRecording() {
    setError('');
    setUnderstoodText('');
    setQuestions([]);
    setAnswers({});
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      // iOS Safari MP4/AAC destekler, Chrome WebM destekler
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
          lastMediaRef.current = { base64, mimeType: actualMime };
          await runAiFoodAnalysis({});
        } catch (err: any) {
          setError(err.message);
          setLoading(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch (err: any) {
      setError('Mikrofon izni alınamadı. iPhone Ayarlar > Safari > Mikrofon iznini kontrol et.');
    }
  }

  function stopRecording() {
    if (mediaRecorderRef.current && recording) {
      mediaRecorderRef.current.stop();
      setRecording(false);
    }
  }

  // Onay Ekranında Gram Değişince Makroları Orantılı Güncelle
  function updatePendingItem(index: number, field: keyof PendingFoodItem, value: any) {
    setPendingItems((prev) =>
      prev.map((item, idx) => {
        if (idx !== index) return item;
        if (field === 'grams') {
          const newGrams = Number(value) || 0;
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
      })
    );
  }

  // Nihai Onay ve IndexedDB'ye Kayıt
  async function handleConfirmSave() {
    for (const item of pendingItems) {
      await dbService.addFoodLog({
        id: crypto.randomUUID(),
        date,
        meal,
        name: item.name,
        brand: item.brand,
        grams: Number(item.grams),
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
    onSaved();
    onClose();
  }

  return (
    <div className="fixed inset-0 z-50 bg-bg flex flex-col pt-safe pb-safe overflow-y-auto">
      {/* Üst Bar */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-card sticky top-0 z-10">
        <div>
          <h2 className="font-bold text-lg text-white">Besin Ekle</h2>
          <select
            value={meal}
            onChange={(e) => setMeal(e.target.value as MealType)}
            className="bg-zinc-800 text-accent text-xs font-semibold px-2 py-1 rounded mt-0.5 outline-none"
          >
            {(['Kahvaltı', 'Öğle', 'Akşam', 'Ara Öğün'] as MealType[]).map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </div>
        <button onClick={onClose} className="p-2 bg-zinc-800 rounded-full text-zinc-300">
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* 4 Ana Yol + Etiket + Hızlı Seçim Sekmeleri */}
      <div className="grid grid-cols-6 gap-1 p-2 bg-card border-b border-border text-[11px]">
        <button
          onClick={() => { setMode('search'); setPendingItems([]); setQuestions([]); }}
          className={`flex flex-col items-center py-2 rounded-lg ${mode === 'search' ? 'bg-accent text-black font-bold' : 'text-zinc-400'}`}
        >
          <Search className="w-4 h-4 mb-1" />
          Ara
        </button>
        <button
          onClick={() => { setMode('ai_text'); lastMediaRef.current = null; setPendingItems([]); setQuestions([]); }}
          className={`flex flex-col items-center py-2 rounded-lg ${mode === 'ai_text' ? 'bg-accent text-black font-bold' : 'text-zinc-400'}`}
        >
          <Sparkles className="w-4 h-4 mb-1" />
          AI Yazı
        </button>
        <button
          onClick={() => { setMode('photo'); setPendingItems([]); setQuestions([]); }}
          className={`flex flex-col items-center py-2 rounded-lg ${mode === 'photo' ? 'bg-accent text-black font-bold' : 'text-zinc-400'}`}
        >
          <Camera className="w-4 h-4 mb-1" />
          Fotoğraf
        </button>
        <button
          onClick={() => { setMode('mic'); setPendingItems([]); setQuestions([]); }}
          className={`flex flex-col items-center py-2 rounded-lg ${mode === 'mic' ? 'bg-accent text-black font-bold' : 'text-zinc-400'}`}
        >
          <Mic className="w-4 h-4 mb-1" />
          Ses
        </button>
        <button
          onClick={() => { setMode('label'); setPendingItems([]); setQuestions([]); }}
          className={`flex flex-col items-center py-2 rounded-lg ${mode === 'label' ? 'bg-accent text-black font-bold' : 'text-zinc-400'}`}
        >
          <Tag className="w-4 h-4 mb-1" />
          Etiket
        </button>
        <button
          onClick={() => { setMode('quick'); setPendingItems([]); setQuestions([]); }}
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

        {/* Ne Anladığını Göster Kutusu */}
        {understoodText && (
          <div className="p-3 bg-zinc-900 border border-zinc-700 rounded-xl text-sm">
            <span className="text-xs text-accent font-semibold block mb-1">AI Ne Anladı:</span>
            <p className="text-zinc-200">"{understoodText}"</p>
          </div>
        )}

        {/* BELİRSİZLİK SORULARI (Butonlarla Sor) */}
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
            <button
              disabled={loading}
              onClick={() => runAiFoodAnalysis(answers)}
              className="w-full py-3 bg-accent text-black font-bold rounded-xl flex items-center justify-center gap-2"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
              Yanıtlarla Hesapla
            </button>
          </div>
        )}

        {/* ONAY VE ELLE DÜZENLEME EKRANI (Hiçbir şey onaysız kaydedilmez) */}
        {pendingItems.length > 0 && (
          <div className="space-y-3 bg-card p-4 rounded-2xl border border-accent/50">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-accent text-sm flex items-center gap-1.5">
                <Edit3 className="w-4 h-4" /> Onay ve Düzenleme
              </h3>
              <span className="text-[11px] text-zinc-400">Tüm kutulara dokunup düzeltebilirsin</span>
            </div>

            {pendingItems.map((item, idx) => (
              <div key={idx} className="p-3 bg-zinc-900 rounded-xl border border-zinc-800 space-y-2.5">
                <div className="flex justify-between items-start gap-2">
                  <input
                    type="text"
                    value={item.name}
                    onChange={(e) => updatePendingItem(idx, 'name', e.target.value)}
                    className="bg-transparent font-semibold text-white text-sm border-b border-zinc-700 focus:border-accent outline-none flex-1"
                  />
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
                onClick={() => setPendingItems([])}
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
                  placeholder="Ürün veya temel gıda ara (ör. Yulaf, Tavuk Göğsü)..."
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

            {/* Ürünlerim (Etiketle Eklenenler) */}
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

            {/* Open Food Facts ve USDA Sonuçları */}
            {searchResults.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">
                  Veritabanı Sonuçları
                </h4>
                {searchResults.map((item) => (
                  <button
                    key={item.id}
                    onClick={() => selectDatabaseProduct(item)}
                    className="w-full text-left p-3 bg-card hover:bg-cardHover border border-border rounded-xl flex justify-between items-center"
                  >
                    <div className="pr-2">
                      <div className="font-semibold text-sm text-white">{item.name}</div>
                      <div className="text-xs text-zinc-400">
                        {item.databaseName} • 100g: {item.per100g.kcal} kcal (P:{item.per100g.protein}g K:{item.per100g.carbs}g Y:{item.per100g.fat}g)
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
              placeholder="Örn: 1 tabak pilav, 150g tavuk göğsü ve 1 ölçek HIQ whey protein..."
              value={aiText}
              onChange={(e) => setAiText(e.target.value)}
              className="w-full bg-card border border-border rounded-xl p-3 text-sm text-white outline-none focus:border-accent"
            />
            <button
              disabled={loading || !aiText.trim()}
              onClick={() => {
                setQuestions([]);
                setAnswers({});
                runAiFoodAnalysis({});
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
                Tabaktaki yemekleri tanır, belirsiz gramajları sorar
              </span>
              <input
                type="file"
                accept="image/*"
                capture="environment"
                onChange={handleFoodPhotoUpload}
                className="hidden"
              />
            </label>
            {loading && (
              <div className="flex items-center justify-center gap-2 text-accent text-sm py-2">
                <Loader2 className="w-5 h-5 animate-spin" /> Fotoğraf analiz ediliyor...
              </div>
            )}
          </div>
        )}

        {/* MOD 4: MİKROFON (SES KAYDI) */}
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

        {/* MOD 5: BESİN ETİKETİ OKUMA (HIQ, Proteinocean, BigJoy vb.) */}
        {mode === 'label' && pendingItems.length === 0 && (
          <div className="space-y-4">
            {!pendingLabel ? (
              <label className="block border-2 border-dashed border-zinc-700 rounded-2xl p-8 bg-card text-center cursor-pointer hover:border-accent">
                <Tag className="w-10 h-10 text-accent mx-auto mb-2" />
                <span className="font-semibold text-sm text-white block">
                  Besin Değerleri Etiketini Çek
                </span>
                <span className="text-xs text-zinc-400 mt-1 block">
                  HIQ, Proteinocean, BigJoy veya veritabanında olmayan paketli ürünlerin arka etiketini oku ve "Ürünlerim"e kaydet
                </span>
                <input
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
                    onClick={() =>
                      setPendingItems(
                        sm.items.map((i) => ({
                          ...i
                        }))
                      )
                    }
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
                    onClick={() =>
                      setPendingItems([
                        {
                          name: f.name,
                          brand: f.brand,
                          grams: f.grams,
                          kcal: f.kcal,
                          protein: f.protein,
                          carbs: f.carbs,
                          fat: f.fat,
                          source: f.source,
                          isLiquid: f.isLiquid,
                          volumeMl: f.volumeMl
                        }
                      ])
                    }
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
                    onClick={() =>
                      setPendingItems([
                        {
                          name: f.name,
                          brand: f.brand,
                          grams: f.grams,
                          kcal: f.kcal,
                          protein: f.protein,
                          carbs: f.carbs,
                          fat: f.fat,
                          source: f.source,
                          isLiquid: f.isLiquid,
                          volumeMl: f.volumeMl
                        }
                      ])
                    }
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