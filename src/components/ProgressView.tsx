import React, { useState, useEffect } from 'react';
import { Scale, Plus, Trash2, Sparkles, Loader2 } from 'lucide-react';
import { BodyMeasurement, ProgressAiReview } from '../types';
import { dbService } from '../services/db';
import { generateProgressAiReview } from '../services/apiClient';

interface Props {
  date: string;
  onProfileWeightUpdated: () => void;
}

type MetricKey = 'weightKg' | 'bodyFatPct' | 'waistCm' | 'chestCm' | 'armCm' | 'legCm' | 'hipCm';

const METRIC_LABELS: Record<MetricKey, { label: string; unit: string; color: string }> = {
  weightKg: { label: 'Kilo', unit: 'kg', color: '#10b981' },
  bodyFatPct: { label: 'Yağ Oranı', unit: '%', color: '#f59e0b' },
  waistCm: { label: 'Bel', unit: 'cm', color: '#3b82f6' },
  chestCm: { label: 'Göğüs', unit: 'cm', color: '#8b5cf6' },
  armCm: { label: 'Kol', unit: 'cm', color: '#ec4899' },
  legCm: { label: 'Bacak', unit: 'cm', color: '#14b8a6' },
  hipCm: { label: 'Kalça', unit: 'cm', color: '#f97316' }
};

export const ProgressView: React.FC<Props> = ({ date, onProfileWeightUpdated }) => {
  const [list, setList] = useState<BodyMeasurement[]>([]);
  const [selectedMetric, setSelectedMetric] = useState<MetricKey>('weightKg');
  const [aiReview, setAiReview] = useState<ProgressAiReview | null>(null);
  const [aiLoadingPeriod, setAiLoadingPeriod] = useState<'daily' | 'weekly' | null>(null);

  const [form, setForm] = useState<Record<MetricKey, string>>({
    weightKg: '',
    bodyFatPct: '',
    waistCm: '',
    chestCm: '',
    armCm: '',
    legCm: '',
    hipCm: ''
  });

  useEffect(() => {
    void load();
  }, []);

  async function load() {
    const data = await dbService.getMeasurements();
    setList(data);
  }

  async function handleAiReview(period: 'daily' | 'weekly') {
    setAiLoadingPeriod(period);
    try {
      const [profile, allFoods, todayWorkouts, measurements] = await Promise.all([
        dbService.getProfile(),
        dbService.getAllFoodLogs(),
        dbService.getWorkoutsByDate(date),
        dbService.getMeasurements()
      ]);

      const cutoff = new Date(`${date}T00:00:00`);
      if (period === 'weekly') {
        cutoff.setDate(cutoff.getDate() - 6);
      }
      const cutoffStr = cutoff.toISOString().slice(0, 10);

      const filteredFoods = allFoods.filter((f) =>
        period === 'daily' ? f.date === date : f.date >= cutoffStr && f.date <= date
      );

      const review = await generateProgressAiReview({
        period,
        profile,
        foodLogs: filteredFoods,
        workouts: todayWorkouts,
        measurements
      });
      setAiReview(review);
    } finally {
      setAiLoadingPeriod(null);
    }
  }

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    const entry: BodyMeasurement = {
      id: crypto.randomUUID(),
      date,
      weightKg: form.weightKg ? Number(form.weightKg) : undefined,
      bodyFatPct: form.bodyFatPct ? Number(form.bodyFatPct) : undefined,
      waistCm: form.waistCm ? Number(form.waistCm) : undefined,
      chestCm: form.chestCm ? Number(form.chestCm) : undefined,
      armCm: form.armCm ? Number(form.armCm) : undefined,
      legCm: form.legCm ? Number(form.legCm) : undefined,
      hipCm: form.hipCm ? Number(form.hipCm) : undefined
    };
    await dbService.saveMeasurement(entry);
    setForm({
      weightKg: '',
      bodyFatPct: '',
      waistCm: '',
      chestCm: '',
      armCm: '',
      legCm: '',
      hipCm: ''
    });
    await load();
    onProfileWeightUpdated();
  }

  const chartPoints = list
    .filter((m) => typeof m[selectedMetric] === 'number')
    .map((m) => ({ date: m.date, value: m[selectedMetric] as number }));

  function renderChart() {
    if (chartPoints.length < 2) {
      return (
        <div className="h-36 flex items-center justify-center text-xs text-zinc-500 bg-zinc-900/50 rounded-xl">
          Grafik çizimi için bu ölçümden en az 2 kayıt girin.
        </div>
      );
    }

    const values = chartPoints.map((p) => p.value);
    const min = Math.min(...values);
    const max = Math.max(...values);
    const range = max - min || 1;
    const width = 320;
    const height = 130;
    const pad = 20;

    const coords = chartPoints.map((p, i) => {
      const x = pad + (i / (chartPoints.length - 1)) * (width - pad * 2);
      const y = height - pad - ((p.value - min) / range) * (height - pad * 2);
      return { x, y, ...p };
    });

    const polyline = coords.map((c) => `${c.x},${c.y}`).join(' ');
    const meta = METRIC_LABELS[selectedMetric];

    return (
      <div className="bg-zinc-900/70 rounded-xl p-2">
        <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-36 overflow-visible">
          <polyline
            fill="none"
            stroke={meta.color}
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={polyline}
          />
          {coords.map((c, i) => (
            <g key={i}>
              <circle cx={c.x} cy={c.y} r="4" fill={meta.color} />
              <text
                x={c.x}
                y={c.y - 8}
                textAnchor="middle"
                fill="#e4e4e7"
                fontSize="10"
                fontWeight="bold"
              >
                {c.value}
              </text>
              <text x={c.x} y={height - 2} textAnchor="middle" fill="#71717a" fontSize="8">
                {c.date.slice(5)}
              </text>
            </g>
          ))}
        </svg>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* AI Gelişim Yorumu */}
      <div className="bg-card border border-border rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold text-white flex items-center gap-2 text-sm">
            <Sparkles className="w-4 h-4 text-accent" /> AI Gelişim Yorumu
          </h3>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={aiLoadingPeriod !== null}
              onClick={() => void handleAiReview('daily')}
              className="px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-semibold text-white flex items-center gap-1.5"
            >
              {aiLoadingPeriod === 'daily' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Günlük Yorumla
            </button>
            <button
              type="button"
              disabled={aiLoadingPeriod !== null}
              onClick={() => void handleAiReview('weekly')}
              className="px-3 py-1.5 rounded-xl bg-accent hover:opacity-90 text-xs font-bold text-black flex items-center gap-1.5"
            >
              {aiLoadingPeriod === 'weekly' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Haftalık Yorumla
            </button>
          </div>
        </div>

        {aiReview ? (
          <div className="bg-zinc-900/80 border border-zinc-800 rounded-xl p-3 space-y-2 text-xs">
            <div className="flex items-center justify-between text-[11px] text-accent font-semibold">
              <span>{aiReview.period === 'daily' ? 'Günlük Analiz' : 'Haftalık Analiz'}</span>
              <span>{new Date(aiReview.generatedAt).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}</span>
            </div>
            <p className="text-zinc-200 leading-relaxed">{aiReview.summary}</p>
            {aiReview.highlights.length > 0 && (
              <ul className="space-y-1 text-zinc-300 list-disc list-inside">
                {aiReview.highlights.map((h, i) => (
                  <li key={i}>{h}</li>
                ))}
              </ul>
            )}
            {aiReview.adjustments.length > 0 && (
              <div className="pt-1 border-t border-zinc-800 space-y-1 text-emerald-300">
                {aiReview.adjustments.map((a, i) => (
                  <p key={i}>• {a}</p>
                ))}
              </div>
            )}
          </div>
        ) : (
          <p className="text-xs text-zinc-400">
            Günlük veya haftalık butonuna basarak kalori, protein, antrenman ve ölçüm trendini AI ile yorumlat.
          </p>
        )}
      </div>

      {/* Grafik Bölümü */}
      <div className="bg-card border border-border rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-white flex items-center gap-2">
            <Scale className="w-5 h-5 text-accent" /> Gelişim Grafiği
          </h3>
          <span className="text-xs text-zinc-400">
            {METRIC_LABELS[selectedMetric].label} ({METRIC_LABELS[selectedMetric].unit})
          </span>
        </div>

        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {(Object.keys(METRIC_LABELS) as MetricKey[]).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setSelectedMetric(k)}
              className={`px-3 py-1.5 rounded-lg text-xs whitespace-nowrap font-medium ${
                selectedMetric === k ? 'bg-accent text-black font-bold' : 'bg-zinc-900 text-zinc-400'
              }`}
            >
              {METRIC_LABELS[k].label}
            </button>
          ))}
        </div>

        {renderChart()}
      </div>

      {/* Yeni Ölçüm Ekle */}
      <form onSubmit={handleAdd} className="bg-card border border-border rounded-2xl p-4 space-y-3">
        <h4 className="font-bold text-sm text-white">Yeni Ölçüm Kaydet ({date})</h4>
        <div className="grid grid-cols-2 gap-2.5">
          {(Object.keys(METRIC_LABELS) as MetricKey[]).map((k) => (
            <div key={k}>
              <label className="text-[11px] text-zinc-400 block mb-1">
                {METRIC_LABELS[k].label} ({METRIC_LABELS[k].unit})
              </label>
              <input
                type="number"
                step="0.1"
                placeholder="-"
                value={form[k]}
                onChange={(e) => setForm({ ...form, [k]: e.target.value })}
                className="w-full bg-zinc-900 border border-zinc-800 rounded-xl px-3 py-2 text-sm text-white outline-none focus:border-accent"
              />
            </div>
          ))}
        </div>
        <button
          type="submit"
          className="w-full py-3 bg-accent text-black font-bold rounded-xl text-sm flex items-center justify-center gap-2"
        >
          <Plus className="w-4 h-4" /> Ölçümleri Kaydet
        </button>
      </form>

      {/* Geçmiş Ölçümler */}
      <div className="space-y-2">
        <h4 className="text-xs font-semibold text-zinc-400 uppercase">Ölçüm Geçmişi</h4>
        {[...list].reverse().map((m) => (
          <div
            key={m.id}
            className="bg-card border border-border rounded-xl p-3 flex justify-between items-center"
          >
            <div className="text-xs space-y-1">
              <div className="font-bold text-white">{m.date}</div>
              <div className="text-zinc-400 flex flex-wrap gap-x-3 gap-y-1">
                {m.weightKg && (
                  <span>
                    Kilo: <strong className="text-emerald-400">{m.weightKg}kg</strong>
                  </span>
                )}
                {m.bodyFatPct && (
                  <span>
                    Yağ: <strong className="text-amber-400">%{m.bodyFatPct}</strong>
                  </span>
                )}
                {m.waistCm && <span>Bel: {m.waistCm}cm</span>}
                {m.chestCm && <span>Göğüs: {m.chestCm}cm</span>}
                {m.armCm && <span>Kol: {m.armCm}cm</span>}
                {m.legCm && <span>Bacak: {m.legCm}cm</span>}
                {m.hipCm && <span>Kalça: {m.hipCm}cm</span>}
              </div>
            </div>
            <button
              type="button"
              onClick={async () => {
                await dbService.deleteMeasurement(m.id);
                void load();
              }}
              className="text-zinc-500 hover:text-red-400 p-1"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};