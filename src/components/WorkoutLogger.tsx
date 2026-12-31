import React, { useState, useRef, useEffect } from 'react';
import {
  Dumbbell,
  Mic,
  Square,
  Sparkles,
  Check,
  Trash2,
  Loader2,
  Plus,
  Bookmark,
  PenLine,
  Edit3,
  X
} from 'lucide-react';
import {
  WorkoutEntry,
  WorkoutExercise,
  ClarificationQuestion,
  SavedWorkoutTemplate
} from '../types';
import { dbService } from '../services/db';
import { callAiApi, blobToBase64, cancelActiveAiRequest, startPhotoAnalysisSignal } from '../services/apiClient';

interface Props {
  date: string;
  userWeightKg: number;
  workouts: WorkoutEntry[];
  onChanged: () => void;
}

export const WorkoutLogger: React.FC<Props> = ({ date, userWeightKg, workouts, onChanged }) => {
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [understoodText, setUnderstoodText] = useState('');
  const [recording, setRecording] = useState(false);
  const [templates, setTemplates] = useState<SavedWorkoutTemplate[]>([]);
  const [editingWorkout, setEditingWorkout] = useState<WorkoutEntry | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const lastAudioRef = useRef<{ base64: string; mimeType: string } | null>(null);

  const [questions, setQuestions] = useState<ClarificationQuestion[]>([]);
  const [pendingWorkout, setPendingWorkout] = useState<
    Omit<WorkoutEntry, 'id' | 'date' | 'timestamp'> | null
  >(null);

  useEffect(() => {
    void loadTemplates();
    return () => cancelActiveAiRequest();
  }, []);

  async function loadTemplates() {
    setTemplates(await dbService.getWorkoutTemplates());
  }

  function openManualWorkout() {
    setError('');
    setQuestions([]);
    setPendingWorkout({
      name: text.trim() || 'Koşu / Antrenman',
      durationMinutes: 45,
      intensity: 'Orta',
      estimatedCalories: 350,
      exercises: []
    });
  }

  async function analyzeWorkout() {
    const signal = startPhotoAnalysisSignal();
    setLoading(true);
    setError('');
    try {
      const res = await callAiApi(
        {
          action: 'analyze_workout',
          text: text || undefined,
          mediaBase64: lastAudioRef.current?.base64,
          mimeType: lastAudioRef.current?.mimeType,
          userWeightKg
        },
        { signal, timeoutMs: 20000, maxRetries: 0 }
      );
      setUnderstoodText(res.understoodText || '');
      if (res.needsClarification && res.questions?.length > 0) {
        setQuestions(res.questions);
      } else {
        setPendingWorkout(res.workout);
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function startMic() {
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/mp4') ? 'audio/mp4' : 'audio/webm';
      const recorder = new MediaRecorder(stream, { mimeType });
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: mimeType });
        lastAudioRef.current = { base64: await blobToBase64(blob), mimeType };
        await analyzeWorkout();
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      setError('Mikrofon erişimi reddedildi.');
    }
  }

  function stopMic() {
    if (mediaRecorderRef.current && recording) {
      mediaRecorderRef.current.stop();
      setRecording(false);
    }
  }

  async function saveWorkout() {
    if (!pendingWorkout) return;
    await dbService.addWorkout({
      ...pendingWorkout,
      id: crypto.randomUUID(),
      date,
      timestamp: Date.now()
    });
    setPendingWorkout(null);
    setText('');
    setUnderstoodText('');
    onChanged();
  }

  async function saveEditedWorkout() {
    if (!editingWorkout) return;
    await dbService.addWorkout(editingWorkout);
    setEditingWorkout(null);
    onChanged();
  }

  return (
    <div className="space-y-4">
      {templates.length > 0 && (
        <div className="bg-card border border-border rounded-2xl p-3.5 space-y-2">
          <div className="text-xs font-bold text-accent uppercase flex items-center gap-1.5">
            <Bookmark className="w-3.5 h-3.5" /> Kayıtlı Şablonlar
          </div>
          <div className="flex flex-wrap gap-2">
            {templates.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() =>
                  setPendingWorkout({
                    name: tpl.name,
                    durationMinutes: tpl.durationMinutes,
                    intensity: tpl.intensity,
                    estimatedCalories: tpl.estimatedCalories,
                    exercises: tpl.exercises.map((e: WorkoutExercise) => ({ ...e }))
                  })
                }
                className="px-3 py-1.5 rounded-xl bg-zinc-900 border border-zinc-700 text-xs text-white font-semibold hover:border-accent"
              >
                {tpl.name} ({tpl.durationMinutes} dk)
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="bg-card border border-border rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-white flex items-center gap-2">
            <Dumbbell className="w-5 h-5 text-accent" /> Antrenman Ekle
          </h3>
          <button
            type="button"
            onClick={recording ? stopMic : () => void startMic()}
            className={`p-2.5 rounded-full ${recording ? 'bg-red-500 text-white animate-pulse' : 'bg-zinc-900 border border-zinc-700 text-accent'}`}
          >
            {recording ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </button>
        </div>

        <textarea
          rows={2}
          placeholder="Örn: 45 dk koşu, 4 set bench press..."
          value={text}
          onChange={(e) => setText(e.target.value)}
          className="w-full bg-zinc-900 border border-zinc-800 rounded-xl p-3 text-sm text-white outline-none focus:border-accent"
        />

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={openManualWorkout}
            className="py-3 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-white font-bold rounded-xl text-sm flex items-center justify-center gap-2"
          >
            <PenLine className="w-4 h-4 text-accent" /> Manuel Ekle
          </button>
          <button
            type="button"
            disabled={loading || !text.trim()}
            onClick={() => void analyzeWorkout()}
            className="py-3 bg-accent disabled:opacity-50 text-black font-bold rounded-xl text-sm flex items-center justify-center gap-2"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            AI ile Hesapla
          </button>
        </div>

        {error && <p className="text-xs text-red-400">{error}</p>}
        {understoodText && <p className="text-xs text-zinc-300 bg-zinc-900 p-2.5 rounded-xl">{understoodText}</p>}
      </div>

      {pendingWorkout && (
        <div className="bg-card border border-accent/50 rounded-2xl p-4 space-y-3">
          <input
            type="text"
            value={pendingWorkout.name}
            onChange={(e) => setPendingWorkout({ ...pendingWorkout, name: e.target.value })}
            className="w-full font-bold text-white bg-zinc-900 border border-zinc-700 rounded-xl px-3 py-2 text-sm"
          />
          <div className="grid grid-cols-3 gap-2 text-xs">
            <div>
              <label className="text-zinc-400 block text-[10px]">Süre (dk)</label>
              <input
                type="number"
                value={pendingWorkout.durationMinutes}
                onChange={(e) => {
                  const nextMin = Math.max(1, Number(e.target.value) || 1);
                  const ratio = pendingWorkout.durationMinutes > 0 ? nextMin / pendingWorkout.durationMinutes : 1;
                  setPendingWorkout({
                    ...pendingWorkout,
                    durationMinutes: nextMin,
                    estimatedCalories: Math.round(pendingWorkout.estimatedCalories * ratio)
                  });
                }}
                className="w-full bg-zinc-900 border border-zinc-700 rounded-xl p-2 text-white font-bold"
              />
            </div>
            <div>
              <label className="text-zinc-400 block text-[10px]">Şiddet</label>
              <input
                type="text"
                value={pendingWorkout.intensity}
                onChange={(e) => setPendingWorkout({ ...pendingWorkout, intensity: e.target.value })}
                className="w-full bg-zinc-900 border border-zinc-700 rounded-xl p-2 text-white"
              />
            </div>
            <div>
              <label className="text-zinc-400 block text-[10px]">Tahmini Kcal</label>
              <input
                type="number"
                value={pendingWorkout.estimatedCalories}
                onChange={(e) => setPendingWorkout({ ...pendingWorkout, estimatedCalories: Number(e.target.value) || 0 })}
                className="w-full bg-zinc-900 border border-zinc-700 rounded-xl p-2 text-amber-400 font-bold"
              />
            </div>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={async () => {
                await dbService.saveWorkoutTemplate({
                  id: crypto.randomUUID(),
                  name: pendingWorkout.name,
                  durationMinutes: pendingWorkout.durationMinutes,
                  intensity: pendingWorkout.intensity,
                  estimatedCalories: pendingWorkout.estimatedCalories,
                  exercises: pendingWorkout.exercises,
                  updatedAt: Date.now()
                });
                await loadTemplates();
              }}
              className="flex-1 py-3 bg-zinc-900 border border-zinc-700 text-zinc-200 rounded-xl text-xs font-bold flex items-center justify-center gap-1"
            >
              <Plus className="w-4 h-4 text-accent" /> Şablon Yap
            </button>
            <button
              type="button"
              onClick={() => void saveWorkout()}
              className="flex-[2] py-3 bg-accent text-black font-bold rounded-xl text-sm flex items-center justify-center gap-2"
            >
              <Check className="w-4 h-4" /> Kaydet
            </button>
          </div>
        </div>
      )}

      <div className="space-y-2">
        {workouts.map((w) => (
          <div key={w.id} className="bg-card border border-border rounded-xl p-3.5 flex justify-between items-center">
            <div>
              <div className="font-bold text-sm text-white">{w.name}</div>
              <div className="text-xs text-zinc-400">
                {w.durationMinutes} dk • {w.intensity} • <span className="text-amber-400 font-semibold">{w.estimatedCalories} kcal</span>
              </div>
            </div>
            <div className="flex items-center gap-1">
              <button type="button" onClick={() => setEditingWorkout(w)} className="p-1.5 text-zinc-400 hover:text-accent">
                <Edit3 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={async () => {
                  await dbService.deleteWorkout(w.id);
                  onChanged();
                }}
                className="p-1.5 text-zinc-500 hover:text-red-400"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </div>
        ))}
      </div>

      {editingWorkout && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-card border border-border rounded-2xl p-4 w-full max-w-sm space-y-3">
            <div className="flex justify-between items-center">
              <h4 className="font-bold text-sm text-white">Antrenmanı Düzenle</h4>
              <button type="button" onClick={() => setEditingWorkout(null)} className="text-zinc-400">
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="text"
              value={editingWorkout.name}
              onChange={(e) => setEditingWorkout({ ...editingWorkout, name: e.target.value })}
              className="w-full bg-zinc-900 border border-zinc-700 rounded-xl px-3 py-2 text-sm text-white"
            />
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div>
                <label className="text-zinc-400 block mb-1">Süre (dk)</label>
                <input
                  type="number"
                  value={editingWorkout.durationMinutes}
                  onChange={(e) => {
                    const nextMin = Math.max(1, Number(e.target.value) || 1);
                    const ratio = editingWorkout.durationMinutes > 0 ? nextMin / editingWorkout.durationMinutes : 1;
                    setEditingWorkout({
                      ...editingWorkout,
                      durationMinutes: nextMin,
                      estimatedCalories: Math.round(editingWorkout.estimatedCalories * ratio)
                    });
                  }}
                  className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-2.5 py-2 text-white font-bold"
                />
              </div>
              <div>
                <label className="text-zinc-400 block mb-1">Kcal</label>
                <input
                  type="number"
                  value={editingWorkout.estimatedCalories}
                  onChange={(e) => setEditingWorkout({ ...editingWorkout, estimatedCalories: Number(e.target.value) || 0 })}
                  className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-2.5 py-2 text-amber-400 font-bold"
                />
              </div>
            </div>
            <button type="button" onClick={() => void saveEditedWorkout()} className="w-full py-2.5 bg-accent text-black rounded-xl text-xs font-bold">
              Güncelle
            </button>
          </div>
        </div>
      )}
    </div>
  );
};