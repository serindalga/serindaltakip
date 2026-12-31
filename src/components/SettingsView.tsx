import React, { useState } from 'react';
import { Lock, Download, Upload, UserCheck, Check } from 'lucide-react';
import { UserProfile, ActivityLevel } from '../types';
import { dbService } from '../services/db';
import { getStoredPassword, setStoredPassword } from '../services/apiClient';

interface Props {
  profile: UserProfile;
  tdee: number;
  onUpdated: () => void;
}

export const SettingsView: React.FC<Props> = ({ profile, tdee, onUpdated }) => {
  const [form, setForm] = useState<UserProfile>(profile);
  const [password, setPassword] = useState(getStoredPassword());
  const [msg, setMsg] = useState('');

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setStoredPassword(password);
    await dbService.saveProfile(form);
    onUpdated();
    setMsg('Ayarlar ve şifre kaydedildi.');
    setTimeout(() => setMsg(''), 3000);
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

      {/* Uygulama Şifresi (APP_PASSWORD) */}
      <div className="bg-card border border-border rounded-2xl p-4 space-y-2">
        <h3 className="font-bold text-sm text-white flex items-center gap-2">
          <Lock className="w-4 h-4 text-accent" /> Sunucu Erişim Şifresi
        </h3>
        <p className="text-xs text-zinc-400">
          Vercel'de tanımladığın <code>APP_PASSWORD</code> değerini buraya gir. Başkası API kotanı kullanamaz.
        </p>
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Vercel APP_PASSWORD şifren"
          className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2.5 text-sm text-white outline-none focus:border-accent"
        />
      </div>

      {/* Profil ve Günlük Enerji İhtiyacı */}
      <form onSubmit={handleSave} className="bg-card border border-border rounded-2xl p-4 space-y-3">
        <div className="flex justify-between items-center">
          <h3 className="font-bold text-sm text-white flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-accent" /> Vücut & Günlük Harcama
          </h3>
          <span className="text-xs bg-zinc-900 px-2.5 py-1 rounded-lg text-accent font-bold">
            Bazal+Aktivite: {tdee} kcal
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
            <option value="light">Hafif Hareketli (x1.35)</option>
            <option value="moderate">Orta Hareketli (x1.5)</option>
            <option value="active">Çok Hareketli İş/Gün (x1.65)</option>
          </select>
          <p className="text-[11px] text-zinc-500 mt-1">
            Not: Eklediğin antrenmanların kalorisi bu tabanın üzerine ayrı eklenir, iki kez sayılmaz.
          </p>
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
            <label className="text-zinc-400 block mb-1">Özel Kalori Hedefi (Opsiyonel)</label>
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