import React, { useState, useEffect } from 'react';
import { Scale, Plus, Trash2 } from 'lucide-react';
import { BodyMeasurement } from '../types';
import { dbService } from '../services/db';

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
    load();
  }, []);

  async function load() {
    const data = await dbService.getMeasurements();
    setList(data);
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

  // Seçili metrik için grafik verisi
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
          <div key={m.id} className="bg-card border border-border rounded-xl p-3 flex justify-between items-center">
            <div className="text-xs space-y-1">
              <div className="font-bold text-white">{m.date}</div>
              <div className="text-zinc-400 flex flex-wrap gap-x-3 gap-y-1">
                {m.weightKg && <span>Kilo: <strong className="text-emerald-400">{m.weightKg}kg</strong></span>}
                {m.bodyFatPct && <span>Yağ: <strong className="text-amber-400">%{m.bodyFatPct}</strong></span>}
                {m.waistCm && <span>Bel: {m.waistCm}cm</span>}
                {m.chestCm && <span>Göğüs: {m.chestCm}cm</span>}
                {m.armCm && <span>Kol: {m.armCm}cm</span>}
                {m.legCm && <span>Bacak: {m.legCm}cm</span>}
                {m.hipCm && <span>Kalça: {m.hipCm}cm</span>}
              </div>
            </div>
            <button
              onClick={async () => {
                await dbService.deleteMeasurement(m.id);
                load();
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