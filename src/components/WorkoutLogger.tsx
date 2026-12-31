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
  PenLine
} from 'lucide-react';
import {
  WorkoutEntry,
  WorkoutExercise,
  ClarificationQuestion,
  SavedWorkoutTemplate
} from '../types';
import { dbService } from '../services/db';
import { callAiApi, blobToBase64 } from '../services/apiClient';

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
  const [statusMsg, setStatusMsg] = useState('');

  const [templates, setTemplates] = useState<SavedWorkoutTemplate[]>([]);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const lastAudioRef = useRef<{ base64: string; mimeType: string } | null>(null);

  const [questions, setQuestions] = useState<ClarificationQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [pendingWorkout, setPendingWorkout] = useState<
    Omit<WorkoutEntry, 'id' | 'date' | 'timestamp'> | null
  >(null);

  useEffect(() => {
    void loadTemplates();
  }, []);

  async function loadTemplates() {
    const list = await dbService.getWorkoutTemplates();
    setTemplates(list);
  }

  function openManualWorkout() {
    setError('');
    setQuestions([]);
    setPendingWorkout({
      name: text.trim() || 'Manuel Antrenman',
      durationMinutes: 45,
      intensity: 'Orta-Yüksek',
      estimatedCalories: 320,
      exercises: [{ name: 'Bench Press', sets: 4, reps: 10, weightKg: 60 }]
    });
  }

  async function analyzeWorkout(overrideAnswers?: Record<string, string>) {
    setLoading(true);
    setError('');
    try {
      const res = await callAiApi({
        action: 'analyze_workout',
        text: text || undefined,
        mediaBase64: lastAudioRef.current?.base64,
        mimeType: lastAudioRef.current?.mimeType,
        clarificationAnswers:
          overrideAnswers || (Object.keys(answers).length > 0 ? answers : undefined),
        userWeightKg
      });

      setUnderstoodText(res.understoodText || '');

      if (res.needsClarification && res.questions?.length > 0) {
        setQuestions(res.questions);
        setPendingWorkout(null);
      } else {
        setQuestions([]);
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
    setQuestions([]);
    setAnswers({});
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
        setLoading(true);
        try {
          const base64 = await blobToBase64(blob);
          lastAudioRef.current = { base64, mimeType };
          await analyzeWorkout({});
        } catch (err: any) {
          setError(err.message);
          setLoading(false);
        }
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

  function updateExercise(idx: number, field: keyof WorkoutExercise, val: any) {
    if (!pendingWorkout) return;
    const updated = pendingWorkout.exercises.map((ex, i) =>
      i === idx ? { ...ex, [field]: val } : ex
    );
    setPendingWorkout({ ...pendingWorkout, exercises: updated });
  }

  function addEmptyExercise() {
    if (!pendingWorkout) return;
    setPendingWorkout({
      ...pendingWorkout,
      exercises: [
        ...pendingWorkout.exercises,
        { name: 'Yeni Hareket', sets: 3, reps: 10, weightKg: 20 }
      ]
    });
  }

  async function saveCurrentAsTemplate() {
    if (!pendingWorkout) return;
    const tpl: SavedWorkoutTemplate = {
      id: pendingWorkout.templateId || crypto.randomUUID(),
      name: pendingWorkout.name.trim() || 'Kayıtlı Antrenman',
      durationMinutes: pendingWorkout.durationMinutes,
      intensity: pendingWorkout.intensity,
      estimatedCalories: pendingWorkout.estimatedCalories,
      exercises: pendingWorkout.exercises,
      updatedAt: Date.now()
    };
    await dbService.saveWorkoutTemplate(tpl);
    await loadTemplates();
    setStatusMsg(`"${tpl.name}" şablon olarak kaydedildi.`);
    setTimeout(() => setStatusMsg(''), 3000);
  }

  function applyTemplate(tpl: SavedWorkoutTemplate) {
    setError('');
    setQuestions([]);
    setPendingWorkout({
      name: tpl.name,
      durationMinutes: tpl.durationMinutes,
      intensity: tpl.intensity,
      estimatedCalories: tpl.estimatedCalories,
      exercises: tpl.exercises.map((ex) => ({ ...ex })),
      templateId: tpl.id
    });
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
    lastAudioRef.current = null;
    onChanged();
  }

  return (
    <div className="space-y-4">
      {statusMsg && (
        <div className="p-3 bg-emerald-950 border border-emerald-700 text-emerald-300 rounded-xl text-xs font-semibold">
          {statusMsg}
        </div>
      )}

      {/* Kayıtlı Antrenman Şablonları */}
      {templates.length > 0 && (
        <div className="bg-card border border-border rounded-2xl p-3.5 space-y-2">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold text-accent uppercase flex items-center gap-1.5">
              <Bookmark className="w-3.5 h-3.5" /> Kayıtlı Antrenman Şablonları
            </h4>
            <span className="text-[11px] text-zinc-400">Tek tıkla seç</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {templates.map((tpl) => (
              <div
                key={tpl.id}
                className="flex items-center gap-1.5 bg-zinc-900 border border-zinc-700 rounded-xl px-2.5 py-1.5 text-xs"
              >
                <button
                  type="button"
                  onClick={() => applyTemplate(tpl)}
                  className="text-white font-semibold hover:text-accent text-left"
                >
                  {tpl.name}{' '}
                  <span className="text-zinc-400 font-normal">
                    ({tpl.durationMinutes} dk • {tpl.estimatedCalories} kcal)
                  </span>
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await dbService.deleteWorkoutTemplate(tpl.id);
                    await loadTemplates();
                  }}
                  className="text-zinc-500 hover:text-red-400 p-0.5"
                  title="Şablonu sil"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Giriş Kutusu */}
      <div className="bg-card border border-border rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-white flex items-center gap-2">
            <Dumbbell className="w-5 h-5 text-accent" /> Antrenman Ekle
          </h3>
          <button
            type="button"
            onClick={recording ? stopMic : startMic}
            className={`p-2.5 rounded-full ${
              recording ? 'bg-red-500 text-white animate-pulse' : 'bg-zinc-800 text-accent'
            }`}
          >
            {recording ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </button>
        </div>

        <textarea
          rows={2}
          placeholder="Örn: 45 dk göğüs antrenmanı, bench press 4 set 10 tekrar 70 kg..."
          value={text}
          onChange={(e) => setText(e.target.value)}
          className="w-full bg-zinc-900 border border-zinc-800 rounded-xl p-3 text-sm text-white outline-none focus:border-accent"
        />

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={openManualWorkout}
            className="py-3 bg-zinc-800 hover:bg-zinc-700 text-white font-bold rounded-xl text-sm flex items-center justify-center gap-2"
          >
            <PenLine className="w-4 h-4 text-accent" /> Manuel Ekle
          </button>
          <button
            type="button"
            disabled={loading || !text.trim()}
            onClick={() => {
              lastAudioRef.current = null;
              setQuestions([]);
              setAnswers({});
              void analyzeWorkout({});
            }}
            className="py-3 bg-accent disabled:opacity-50 text-black font-bold rounded-xl text-sm flex items-center justify-center gap-2"
          >
            {loading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Sparkles className="w-4 h-4" />
            )}
            AI ile Hesapla
          </button>
        </div>

        {error && <p className="text-xs text-red-400">{error}</p>}
        {understoodText && (
          <div className="text-xs bg-zinc-900 p-2.5 rounded-lg text-zinc-300 border border-zinc-800">
            <span className="text-accent font-semibold">Anlaşılan:</span> {understoodText}
          </div>
        )}
      </div>

      {/* Eksik Süre veya Şiddet Soruları */}
      {questions.length > 0 && (
        <div className="bg-card border border-amber-500/40 rounded-2xl p-4 space-y-3">
          <h4 className="text-sm font-semibold text-amber-400">Süre veya şiddeti netleştirelim:</h4>
          {questions.map((q) => (
            <div key={q.id} className="space-y-1.5">
              <p className="text-xs text-zinc-200">{q.question}</p>
              <div className="flex flex-wrap gap-2">
                {q.options.map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => setAnswers((p) => ({ ...p, [q.id]: opt }))}
                    className={`px-3 py-1.5 rounded-lg text-xs border ${
                      answers[q.id] === opt
                        ? 'bg-accent text-black border-accent font-bold'
                        : 'bg-zinc-900 text-zinc-300 border-zinc-700'
                    }`}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            </div>
          ))}
          <button
            type="button"
            onClick={() => void analyzeWorkout(answers)}
            className="w-full py-2.5 bg-accent text-black font-bold rounded-xl text-sm"
          >
            Hesapla
          </button>
        </div>
      )}

      {/* Antrenman Onay Kartı */}
      {pendingWorkout && (
        <div className="bg-card border border-accent/50 rounded-2xl p-4 space-y-3">
          <div className="flex justify-between items-center gap-2">
            <input
              type="text"
              value={pendingWorkout.name}
              onChange={(e) => setPendingWorkout({ ...pendingWorkout, name: e.target.value })}
              className="font-bold text-white bg-transparent border-b border-zinc-700 outline-none flex-1"
            />
            <span className="text-[11px] bg-amber-950 text-amber-300 border border-amber-800 px-2 py-0.5 rounded-full shrink-0">
              Tahmini: {pendingWorkout.estimatedCalories} kcal
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2 text-xs">
            <div>
              <label className="text-zinc-400 block text-[10px]">Süre (dk)</label>
              <input
                type="number"
                value={pendingWorkout.durationMinutes}
                onChange={(e) =>
                  setPendingWorkout({
                    ...pendingWorkout,
                    durationMinutes: Number(e.target.value)
                  })
                }
                className="w-full bg-zinc-900 border border-zinc-700 rounded p-1.5 text-white font-bold"
              />
            </div>
            <div>
              <label className="text-zinc-400 block text-[10px]">Şiddet</label>
              <input
                type="text"
                value={pendingWorkout.intensity}
                onChange={(e) => setPendingWorkout({ ...pendingWorkout, intensity: e.target.value })}
                className="w-full bg-zinc-900 border border-zinc-700 rounded p-1.5 text-white"
              />
            </div>
            <div>
              <label className="text-zinc-400 block text-[10px]">Tahmini Kcal</label>
              <input
                type="number"
                value={pendingWorkout.estimatedCalories}
                onChange={(e) =>
                  setPendingWorkout({
                    ...pendingWorkout,
                    estimatedCalories: Number(e.target.value)
                  })
                }
                className="w-full bg-zinc-900 border border-zinc-700 rounded p-1.5 text-amber-400 font-bold"
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex justify-between items-center">
              <span className="text-xs font-semibold text-zinc-400">
                Hareketler (Set / Tekrar / Kg)
              </span>
              <button
                type="button"
                onClick={addEmptyExercise}
                className="text-xs text-accent flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> Hareket Ekle
              </button>
            </div>
            {pendingWorkout.exercises.map((ex, idx) => (
              <div
                key={idx}
                className="grid grid-cols-12 gap-1.5 items-center bg-zinc-900 p-2 rounded-lg"
              >
                <input
                  type="text"
                  value={ex.name}
                  onChange={(e) => updateExercise(idx, 'name', e.target.value)}
                  className="col-span-6 bg-transparent text-xs text-white outline-none"
                />
                <input
                  type="number"
                  value={ex.sets}
                  onChange={(e) => updateExercise(idx, 'sets', Number(e.target.value))}
                  className="col-span-2 bg-zinc-950 rounded py-1 text-center text-xs text-white"
                  placeholder="Set"
                />
                <input
                  type="number"
                  value={ex.reps}
                  onChange={(e) => updateExercise(idx, 'reps', Number(e.target.value))}
                  className="col-span-2 bg-zinc-950 rounded py-1 text-center text-xs text-white"
                  placeholder="Tekrar"
                />
                <input
                  type="number"
                  value={ex.weightKg}
                  onChange={(e) => updateExercise(idx, 'weightKg', Number(e.target.value))}
                  className="col-span-2 bg-zinc-950 rounded py-1 text-center text-xs text-accent font-bold"
                  placeholder="Kg"
                />
              </div>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => void saveCurrentAsTemplate()}
              className="py-3 bg-zinc-800 hover:bg-zinc-700 text-zinc-100 font-semibold rounded-xl text-sm flex items-center justify-center gap-1.5"
            >
              <Bookmark className="w-4 h-4 text-accent" /> Şablon Olarak Kaydet
            </button>
            <button
              type="button"
              onClick={() => void saveWorkout()}
              className="py-3 bg-accent text-black font-bold rounded-xl text-sm flex items-center justify-center gap-2"
            >
              <Check className="w-4 h-4" /> Antrenmanı Kaydet
            </button>
          </div>
        </div>
      )}

      {/* Günün Kayıtlı Antrenmanları */}
      <div className="space-y-2">
        <h4 className="text-xs font-semibold text-zinc-400 uppercase">Bugünkü Antrenmanlar</h4>
        {workouts.length === 0 ? (
          <p className="text-xs text-zinc-500 bg-card p-4 rounded-xl border border-border text-center">
            Henüz antrenman kaydı yok.
          </p>
        ) : (
          workouts.map((w) => (
            <div key={w.id} className="bg-card border border-border rounded-xl p-3.5 space-y-2">
              <div className="flex justify-between items-start">
                <div>
                  <div className="font-bold text-sm text-white">{w.name}</div>
                  <div className="text-xs text-zinc-400">
                    {w.durationMinutes} dk • {w.intensity} •{' '}
                    <span className="text-amber-400 font-medium">
                      {w.estimatedCalories} kcal (Tahmini)
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await dbService.deleteWorkout(w.id);
                    onChanged();
                  }}
                  className="text-zinc-500 hover:text-red-400 p-1"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
              {w.exercises?.length > 0 && (
                <div className="border-t border-zinc-800 pt-2 space-y-1">
                  {w.exercises.map((ex, i) => (
                    <div key={i} className="flex justify-between text-xs text-zinc-300">
                      <span>{ex.name}</span>
                      <span className="text-zinc-400">
                        {ex.sets}x{ex.reps} @{' '}
                        <strong className="text-white">{ex.weightKg} kg</strong>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
};