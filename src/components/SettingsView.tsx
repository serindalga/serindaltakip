import React, { useState, useRef } from 'react';
import { Lock, UserCheck, Check, Sparkles, Loader2, StopCircle } from 'lucide-react';
import { UserProfile, ActivityLevel } from '../types';
import { dbService } from '../services/db';
import {
  getStoredPassword,
  setStoredPassword,
  calculateTdeeStats,
  estimateTdeeWithAi,
  WeightGoal
} from '../services/apiClient';

interface Props {
  profile: UserProfile;
  tdee: number;
  onUpdated: () => void;
}

export const SettingsView: React.FC<Props> = ({ profile, tdee, onUpdated }) => {
  const initialStats = calculateTdeeStats(profile);
  const [form, setForm] = useState<UserProfile>({
    ...profile,
    macroRatios: { ...profile.macroRatios }
  });

  const [goal, setGoal] = useState<WeightGoal>('maintain');
  const [proteinG, setProteinG] = useState<number>(initialStats.proteinGrams || 0);
  const [carbsG, setCarbsG] = useState<number>(initialStats.carbsGrams || 0);
  const [fatG, setFatG] = useState<number>(initialStats.fatGrams || 0);

  const [password, setPassword] = useState(getStoredPassword());
  const [msg, setMsg] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiNotes, setAiNotes] = useState('');
  const aiControllerRef = useRef<AbortController | null>(null);

  const macroDerivedKcal = Math.max(0, Math.round(proteinG * 4 + carbsG * 4 + fatG * 9));

  function updateMacroGrams(nextP: number, nextC: number, nextF: number) {
    const p = Math.max(0, nextP);
    const c = Math.max(0, nextC);
    const f = Math.max(0, nextF);
    setProteinG(p);
    setCarbsG(c);
    setFatG(f);

    const sumKcal = Math.max(1, p * 4 + c * 4 + f * 9);
    const pPct = Math.round(((p * 4) / sumKcal) * 100);
    const fPct = Math.round(((f * 9) / sumKcal) * 100);
    const cPct = Math.max(0, 100 - pPct - fPct);

    setForm((prev) => ({
      ...prev,
      customCalorieTarget: sumKcal,
      macroRatios: { proteinPct: pPct, carbsPct: cPct, fatPct: fPct }
    }));
  }

  async function handleAiTdeeEstimate() {
    aiControllerRef.current?.abort();
    const ctrl = new AbortController();
    aiControllerRef.current = ctrl;
    setAiLoading(true);
    setMsg('');
    try {
      const today = new Date().toISOString().slice(0, 10);
      const workouts = await dbService.getWorkoutsByDate(today);
      const estimate = await estimateTdeeWithAi({
        profile: form,
        recentWorkouts: workouts,
        goal,
        extraNotes: aiNotes,
        signal: ctrl.signal
      });
      setProteinG(estimate.proteinGrams);
      setCarbsG(estimate.carbsGrams);
      setFatG(estimate.fatGrams);
      const derived = estimate.proteinGrams * 4 + estimate.carbsGrams * 4 + estimate.fatGrams * 9;
      setForm((prev) => ({
        ...prev,
        aiTdeeEstimate: {
          estimatedTdeeKcal: estimate.estimatedTdeeKcal,
          bmrKcal: estimate.bmrKcal,
          reasoning: estimate.reasoning,
          updatedAt: Date.now()
        },
        customCalorieTarget: derived
      }));
      setMsg(
        `Optimal hedef: ${derived} kcal (P:${estimate.proteinGrams}g K:${estimate.carbsGrams}g Y:${estimate.fatGrams}g)`
      );
    } catch (err: any) {
      setMsg(err?.message || 'Durduruldu.');
    } finally {
      setAiLoading(false);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setStoredPassword(password);
    const finalProfile: UserProfile = {
      ...form,
      customCalorieTarget: macroDerivedKcal
    };
    await dbService.saveProfile(finalProfile);
    onUpdated();
    setMsg('Ayarlar kaydedildi.');
    setTimeout(() => setMsg(''), 3000);
  }

  return (
    <div className="space-y-4">
      {msg && (
        <div className="p-3 bg-emerald-950 border border-emerald-700 text-emerald-300 rounded-xl text-xs font-semibold">
          {msg}
        </div>
      )}

      <div className="bg-card border border-border rounded-2xl p-4 space-y-2">
        <h3 className="font-bold text-sm text-white flex items-center gap-2">
          <Lock className="w-4 h-4 text-accent" /> Sunucu Erişim Şifresi
        </h3>
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Vercel APP_PASSWORD"
          className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2.5 text-sm text-white"
        />
      </div>

      <form
        onSubmit={(e) => void handleSave(e)}
        className="bg-card border border-border rounded-2xl p-4 space-y-3"
      >
        <div className="flex justify-between items-center">
          <h3 className="font-bold text-sm text-white flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-accent" /> Kişisel Bilgiler & Makrolar
          </h3>
          <span className="text-xs bg-zinc-900 px-2.5 py-1 rounded-lg text-accent font-bold">
            {macroDerivedKcal > 0
              ? `${macroDerivedKcal} kcal`
              : tdee > 0
              ? `${tdee} kcal`
              : 'Girilmedi'}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2.5 text-xs">
          <div>
            <label className="text-zinc-400 block mb-1">Cinsiyet</label>
            <select
              value={form.gender}
              onChange={(e) =>
                setForm({ ...form, gender: e.target.value as 'male' | 'female' })
              }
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
              placeholder="Giriniz"
              value={form.age || ''}
              onChange={(e) => setForm({ ...form, age: Number(e.target.value) || 0 })}
              className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2.5 text-white"
            />
          </div>
          <div>
            <label className="text-zinc-400 block mb-1">Boy (cm)</label>
            <input
              type="number"
              placeholder="Giriniz"
              value={form.heightCm || ''}
              onChange={(e) => setForm({ ...form, heightCm: Number(e.target.value) || 0 })}
              className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2.5 text-white"
            />
          </div>
          <div>
            <label className="text-zinc-400 block mb-1">Kilo (kg)</label>
            <input
              type="number"
              step="0.1"
              placeholder="Giriniz"
              value={form.weightKg || ''}
              onChange={(e) => setForm({ ...form, weightKg: Number(e.target.value) || 0 })}
              className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2.5 text-white"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 text-xs">
          <div>
            <label className="text-zinc-400 block mb-1">Günlük Aktivite</label>
            <select
              value={form.activityLevel}
              onChange={(e) =>
                setForm({ ...form, activityLevel: e.target.value as ActivityLevel })
              }
              className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2.5 text-white"
            >
              <option value="sedentary">Masa Başı (x1.2)</option>
              <option value="light">Hafif (x1.375)</option>
              <option value="moderate">Orta (x1.55)</option>
              <option value="active">Aktif (x1.725)</option>
              <option value="very_active">Çok Aktif (x1.9)</option>
            </select>
          </div>
          <div>
            <label className="text-zinc-400 block mb-1">Hedef Odak</label>
            <select
              value={goal}
              onChange={(e) => setGoal(e.target.value as WeightGoal)}
              className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2.5 text-white"
            >
              <option value="cut">Kilo Verme</option>
              <option value="maintain">Koruma</option>
              <option value="bulk">Kilo Alma</option>
            </select>
          </div>
        </div>

        <div className="bg-zinc-900/80 border border-zinc-800 rounded-xl p-3 space-y-2 text-xs">
          <input
            type="text"
            value={aiNotes}
            onChange={(e) => setAiNotes(e.target.value)}
            placeholder="Hedef / antrenman notu"
            className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-2 text-white"
          />
          <div className="flex gap-2">
            <button
              type="button"
              disabled={aiLoading}
              onClick={() => void handleAiTdeeEstimate()}
              className="flex-1 py-2 bg-zinc-800 text-accent font-semibold rounded-lg flex items-center justify-center gap-1.5"
            >
              {aiLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              AI ile Optimal Harcama & Makro Bul
            </button>
            {aiLoading && (
              <button
                type="button"
                onClick={() => {
                  aiControllerRef.current?.abort();
                  setAiLoading(false);
                }}
                className="px-3 py-2 bg-rose-950 text-rose-300 border border-rose-700 rounded-lg font-bold flex items-center gap-1"
              >
                <StopCircle className="w-3.5 h-3.5" /> Durdur
              </button>
            )}
          </div>
        </div>

        <div className="bg-zinc-900/80 border border-zinc-800 rounded-xl p-3 space-y-2.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-white">Makro Hedefleri (Gram)</span>
            <span className="text-[11px] text-emerald-400 font-bold">
              Toplam: {macroDerivedKcal} kcal
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2 text-center">
            <div>
              <label className="text-[10px] text-blue-400 block mb-1">Protein (g)</label>
              <input
                type="number"
                value={proteinG}
                onChange={(e) => updateMacroGrams(Number(e.target.value), carbsG, fatG)}
                className="w-full bg-zinc-950 border border-zinc-700 rounded-lg py-2 text-center font-bold text-white"
              />
            </div>
            <div>
              <label className="text-[10px] text-amber-400 block mb-1">Karb (g)</label>
              <input
                type="number"
                value={carbsG}
                onChange={(e) => updateMacroGrams(proteinG, Number(e.target.value), fatG)}
                className="w-full bg-zinc-950 border border-zinc-700 rounded-lg py-2 text-center font-bold text-white"
              />
            </div>
            <div>
              <label className="text-[10px] text-rose-400 block mb-1">Yağ (g)</label>
              <input
                type="number"
                value={fatG}
                onChange={(e) => updateMacroGrams(proteinG, carbsG, Number(e.target.value))}
                className="w-full bg-zinc-950 border border-zinc-700 rounded-lg py-2 text-center font-bold text-white"
              />
            </div>
          </div>

          <div>
            <label className="text-[10px] text-zinc-400 block mb-1">Su Hedefi (L)</label>
            <input
              type="number"
              step="0.1"
              value={form.waterGoalLiters}
              onChange={(e) => setForm({ ...form, waterGoalLiters: Number(e.target.value) })}
              className="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-2.5 py-2 text-white"
            />
          </div>
        </div>

        <button
          type="submit"
          className="w-full py-3 bg-accent text-black font-bold rounded-xl text-sm flex items-center justify-center gap-2"
        >
          <Check className="w-4 h-4" /> Kaydet
        </button>
      </form>
    </div>
  );
};