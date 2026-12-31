import React, { useState, useMemo } from 'react';
import { Lock, Download, Upload, UserCheck, Check, Sparkles, Loader2 } from 'lucide-react';
import { UserProfile, ActivityLevel, MacroLockMode } from '../types';
import { dbService } from '../services/db';
import {
  getStoredPassword,
  setStoredPassword,
  calculateTdeeStats,
  recalculateMacrosFromGrams,
  estimateTdeeWithAi
} from '../services/apiClient';

interface Props {
  profile: UserProfile;
  tdee: number;
  onUpdated: () => void;
}

export const SettingsView: React.FC<Props> = ({ profile, tdee, onUpdated }) => {
  const [form, setForm] = useState<UserProfile>({
    ...profile,
    macroRatios: { ...profile.macroRatios },
    macroLockMode: profile.macroLockMode || 'auto_kcal'
  });
  const [password, setPassword] = useState(getStoredPassword());
  const [msg, setMsg] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiNotes, setAiNotes] = useState('');

  const stats = useMemo(() => calculateTdeeStats(form), [form]);

  function handleMacroGramChange(
    changedMacro: 'protein' | 'carbs' | 'fat',
    nextGrams: number
  ) {
    const currentP = changedMacro === 'protein' ? nextGrams : stats.proteinGrams;
    const currentC = changedMacro === 'carbs' ? nextGrams : stats.carbsGrams;
    const currentF = changedMacro === 'fat' ? nextGrams : stats.fatGrams;

    const lockMode: MacroLockMode = form.macroLockMode || 'auto_kcal';
    const lockedKcal =
      lockMode === 'auto_kcal'
        ? undefined
        : form.customCalorieTarget || stats.targetKcal;

    const recalculated = recalculateMacrosFromGrams({
      proteinGrams: currentP,
      carbsGrams: currentC,
      fatGrams: currentF,
      lockedKcal,
      changedMacro
    });

    setForm((prev) => ({
      ...prev,
      customCalorieTarget:
        lockMode === 'auto_kcal' ? recalculated.kcal : prev.customCalorieTarget || recalculated.kcal,
      macroRatios: recalculated.macroRatios
    }));
  }

  async function handleAiTdeeEstimate() {
    setAiLoading(true);
    setMsg('');
    try {
      const today = new Date().toISOString().slice(0, 10);
      const allWorkouts = await dbService.getWorkoutsByDate(today);
      const estimate = await estimateTdeeWithAi({
        profile: form,
        recentWorkouts: allWorkouts,
        extraNotes: aiNotes
      });
      setForm((prev) => ({
        ...prev,
        aiTdeeEstimate: estimate,
        customCalorieTarget: estimate.estimatedTdeeKcal
      }));
      setMsg(`AI Tahmini: ${estimate.estimatedTdeeKcal} kcal/gün (BMH: ${estimate.bmrKcal} kcal).`);
    } catch (err: any) {
      setMsg('AI TDEE hatası: ' + (err?.message || 'Bilinmeyen hata'));
    } finally {
      setAiLoading(false);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setStoredPassword(password);
    await dbService.saveProfile(form);
    onUpdated();
    setMsg('Ayarlar, makro hedefleri ve şifre kaydedildi.');
    setTimeout(() => setMsg(''), 3500);
  }

  async function handleExport() {
    const json = await dbService.exportBackup();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `makrotakip-yedek-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      await dbService.importBackup(text);
      onUpdated();
      setMsg('Yedek başarıyla geri yüklendi!');
    } catch (err: any) {
      setMsg('Hata: ' + err.message);
    }
  }

  return (
    <div className="space-y-4">
      {msg && (
        <div className="p-3 bg-emerald-950 border border-emerald-700 text-emerald-300 rounded-xl text-xs font-semibold">
          {msg}
        </div>
      )}

      {/* Uygulama Şifresi */}
      <div className="bg-card border border-border rounded-2xl p-4 space-y-2">
        <h3 className="font-bold text-sm text-white flex items-center gap-2">
          <Lock className="w-4 h-4 text-accent" /> Sunucu Erişim Şifresi
        </h3>
        <p className="text-xs text-zinc-400">
          Vercel'de tanımladığın <code>APP_PASSWORD</code> değerini buraya gir.
        </p>
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Vercel APP_PASSWORD şifren"
          className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2.5 text-sm text-white outline-none focus:border-accent"
        />
      </div>

      {/* Profil, AI TDEE ve Makro Hedefleri */}
      <form onSubmit={handleSave} className="bg-card border border-border rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap justify-between items-center gap-2">
          <h3 className="font-bold text-sm text-white flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-accent" /> Vücut, AI Harcama & Makrolar
          </h3>
          <span className="text-xs bg-zinc-900 px-2.5 py-1 rounded-lg text-accent font-bold">
            Bazal+Aktivite: {stats.calculatedTdeeKcal || tdee} kcal
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2.5 text-xs">
          <div>
            <label className="text-zinc-400 block mb-1">Cinsiyet</label>
            <select
              value={form.gender}
              onChange={(e) => setForm({ ...form, gender: e.target.value as 'male' | 'female' })}
              className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2.5 text-white"
            >
              <option value="male">Erkek</option>
              <option value="female">Kadın</option>
            </select>
          </div>
          <div>
            <label className="text-zinc-400 block mb-1">Yaş</label>
            <input
              type="number"
              value={form.age}
              onChange={(e) => setForm({ ...form, age: Number(e.target.value) })}
              className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2.5 text-white"
            />
          </div>
          <div>
            <label className="text-zinc-400 block mb-1">Boy (cm)</label>
            <input
              type="number"
              value={form.heightCm}
              onChange={(e) => setForm({ ...form, heightCm: Number(e.target.value) })}
              className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2.5 text-white"
            />
          </div>
          <div>
            <label className="text-zinc-400 block mb-1">Kilo (kg)</label>
            <input
              type="number"
              step="0.1"
              value={form.weightKg}
              onChange={(e) => setForm({ ...form, weightKg: Number(e.target.value) })}
              className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2.5 text-white"
            />
          </div>
        </div>

        <div className="text-xs">
          <label className="text-zinc-400 block mb-1">Günlük Aktivite (Spor Hariç Yaşam Tarzı)</label>
          <select
            value={form.activityLevel}
            onChange={(e) => setForm({ ...form, activityLevel: e.target.value as ActivityLevel })}
            className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2.5 text-white"
          >
            <option value="sedentary">Masa Başı / Hareketsiz (x1.2)</option>
            <option value="light">Hafif Hareketli (x1.375)</option>
            <option value="moderate">Orta Hareketli (x1.55)</option>
            <option value="active">Çok Hareketli İş/Gün (x1.725)</option>
            <option value="very_active">Çok Yoğun Fiziksel Tempo (x1.9)</option>
          </select>
        </div>

        {/* AI TDEE Hesaplayıcı */}
        <div className="bg-zinc-900/80 border border-zinc-800 rounded-xl p-3 space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-accent flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" /> AI Günlük Harcama Tahmini
            </span>
            {form.aiTdeeEstimate && (
              <span className="text-[11px] text-zinc-400">
                Son: {form.aiTdeeEstimate.estimatedTdeeKcal} kcal
              </span>
            )}
          </div>
          <input
            type="text"
            value={aiNotes}
            onChange={(e) => setAiNotes(e.target.value)}
            placeholder="Opsiyonel not (ör. haftada 5 gün ağırlık, 8000 adım)"
            className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-2 text-white outline-none focus:border-accent"
          />
          <button
            type="button"
            disabled={aiLoading}
            onClick={handleAiTdeeEstimate}
            className="w-full py-2 bg-zinc-800 hover:bg-zinc-700 text-accent font-semibold rounded-lg flex items-center justify-center gap-1.5"
          >
            {aiLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            AI ile Günlük Harcamamı Hesapla
          </button>
          {form.aiTdeeEstimate?.reasoning && (
            <p className="text-[11px] text-zinc-400">{form.aiTdeeEstimate.reasoning}</p>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2.5 text-xs">
          <div>
            <label className="text-zinc-400 block mb-1">Su Hedefi (Litre)</label>
            <input
              type="number"
              step="0.1"
              value={form.waterGoalLiters}
              onChange={(e) => setForm({ ...form, waterGoalLiters: Number(e.target.value) })}
              className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2.5 text-white"
            />
          </div>
          <div>
            <label className="text-zinc-400 block mb-1">Özel Kalori Hedefi (kcal)</label>
            <input
              type="number"
              placeholder="Otomatik"
              value={form.customCalorieTarget || ''}
              onChange={(e) =>
                setForm({
                  ...form,
                  customCalorieTarget: e.target.value ? Number(e.target.value) : undefined
                })
              }
              className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2.5 text-white"
            />
          </div>
        </div>

        {/* Makro Gram & Kalori Senkron Modu */}
        <div className="bg-zinc-900/80 border border-zinc-800 rounded-xl p-3 space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-white">Makro Hedefleri (4/4/9 Hatasız Senkron)</span>
            <select
              value={form.macroLockMode || 'auto_kcal'}
              onChange={(e) =>
                setForm({ ...form, macroLockMode: e.target.value as MacroLockMode })
              }
              className="bg-zinc-950 border border-zinc-700 rounded-lg px-2 py-1 text-[11px] text-zinc-200"
            >
              <option value="auto_kcal">Makro değişince Kcal güncellensin</option>
              <option value="lock_kcal_balance_carbs">Kcal kilitli (Karb dengeler)</option>
              <option value="lock_kcal_balance_fat">Kcal kilitli (Yağ dengeler)</option>
            </select>
          </div>

          <div className="grid grid-cols-3 gap-2 text-center">
            <div>
              <label className="text-[10px] text-blue-400 block mb-1">
                Protein (g) • %{form.macroRatios.proteinPct}
              </label>
              <input
                type="number"
                value={stats.proteinGrams}
                onChange={(e) => handleMacroGramChange('protein', Number(e.target.value) || 0)}
                className="w-full bg-zinc-950 border border-zinc-700 rounded-lg py-2 text-center font-bold text-white"
              />
            </div>
            <div>
              <label className="text-[10px] text-amber-400 block mb-1">
                Karb (g) • %{form.macroRatios.carbsPct}
              </label>
              <input
                type="number"
                value={stats.carbsGrams}
                onChange={(e) => handleMacroGramChange('carbs', Number(e.target.value) || 0)}
                className="w-full bg-zinc-950 border border-zinc-700 rounded-lg py-2 text-center font-bold text-white"
              />
            </div>
            <div>
              <label className="text-[10px] text-rose-400 block mb-1">
                Yağ (g) • %{form.macroRatios.fatPct}
              </label>
              <input
                type="number"
                value={stats.fatGrams}
                onChange={(e) => handleMacroGramChange('fat', Number(e.target.value) || 0)}
                className="w-full bg-zinc-950 border border-zinc-700 rounded-lg py-2 text-center font-bold text-white"
              />
            </div>
          </div>

          <div className="text-[11px] text-zinc-400 flex justify-between">
            <span>Hesaplanan Toplam: {stats.proteinGrams * 4 + stats.carbsGrams * 4 + stats.fatGrams * 9} kcal</span>
            <span>Hedef Kcal: {stats.targetKcal} kcal</span>
          </div>
        </div>

        <button
          type="submit"
          className="w-full py-3 bg-accent text-black font-bold rounded-xl text-sm flex items-center justify-center gap-2"
        >
          <Check className="w-4 h-4" /> Kaydet
        </button>
      </form>

      {/* JSON Yedekleme ve Geri Yükleme */}
      <div className="bg-card border border-border rounded-2xl p-4 space-y-3">
        <h3 className="font-bold text-sm text-white">Veri Yedekleme (JSON)</h3>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleExport}
            className="py-2.5 bg-zinc-800 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5"
          >
            <Download className="w-4 h-4 text-accent" /> Yedek İndir
          </button>
          <label className="py-2.5 bg-zinc-800 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer">
            <Upload className="w-4 h-4 text-blue-400" /> Yedek Yükle
            <input type="file" accept="application/json" onChange={handleImport} className="hidden" />
          </label>
        </div>
      </div>
    </div>
  );
};