'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  API_URL,
  fetchDebrief,
  useVoiceInterview,
  type Debrief,
  type InterviewSetup,
  type Phase,
  type SendMode,
} from '@/lib/use-voice-interview';
import SetupForm, { DEFAULT_SETUP, LEVELS, Segmented, TOUGHNESS, TYPES } from '@/components/interview/setup-form';
import MicMeter from '@/components/interview/mic-meter';
import Scorecard from '@/components/interview/scorecard';
import VoiceSettings from '@/components/interview/voice-settings';
import { DEFAULT_VOICE_PREFS, type VoicePrefs } from '@/lib/voices';
import { clearHistory, loadHistory, saveRecord, transcriptText, type SessionRecord } from '@/lib/history';
import PastSessions from '@/components/interview/past-sessions';
import MicCheck from '@/components/interview/mic-check';

const TIPS = [
  'Think out loud: say your approach before details',
  'Pausing is fine. "Um" or "and" buys you extra time',
  'Answer fully, it will probe weak spots',
  'Ask for a debrief or end the session for a scorecard',
];

const BARS: { h: number; d: number }[] = [
  { h: 0.40, d: 0.55 }, { h: 0.75, d: 0.62 }, { h: 0.50, d: 0.48 },
  { h: 1.00, d: 0.70 }, { h: 0.65, d: 0.58 }, { h: 0.85, d: 0.65 },
  { h: 0.45, d: 0.52 }, { h: 0.80, d: 0.68 }, { h: 0.55, d: 0.45 },
  { h: 0.70, d: 0.60 }, { h: 0.40, d: 0.72 }, { h: 0.90, d: 0.50 },
  { h: 0.60, d: 0.63 },
];

const SEND_MODES = [
  ['auto', 'Auto-send on pause'],
  ['manual', 'Tap when done'],
] as const;

const WALKTHROUGH_STEPS = [
  {
    title: 'No more guessing.',
    desc: 'Set your target company, role and level. The interviewer tailors every question to them, and with web search enabled it pulls real questions from Glassdoor, Reddit and Blind.',
  },
  {
    title: 'Speak, don\'t type.',
    desc: 'Tap the mic and answer out loud. The bars show it can hear you. When you pause it counts down and sends, or switch to "Tap when done" and press Space.',
  },
  {
    title: 'It doesn\'t go easy.',
    desc: 'One question at a time. It listens to your answer, finds weak spots, and pushes back, just like a real interviewer.',
  },
  {
    title: 'Get your scorecard.',
    desc: 'End the session to get a score, question-by-question feedback, and what to practice next.',
  },
];

const PHASE_LABEL: Record<Phase, string> = {
  idle: 'Tap the mic to begin',
  thinking: 'Thinking…',
  speaking: 'Interviewer speaking',
  listening: 'Listening…',
  transcribing: 'Catching your answer…',
};

const STT_LABEL = { server: 'Gemini (server)', browser: 'Browser (Chrome/Edge)', typed: 'Typed answers' } as const;

type BackendConfig = {
  model: string;
  searchEnabled: boolean;
  llmConfigured: boolean;
  serverStt: boolean;
  sttModel: string;
  sttReason: string;
};

type DebriefState = { open: boolean; status: 'loading' | 'ready' | 'error'; data: Debrief | null; error: string | null };

function readStored<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? { ...fallback, ...JSON.parse(raw) } : fallback;
  } catch (_) {
    return fallback;
  }
}

function writeStored(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch (_) { /* storage blocked */ }
}

function labelOf(list: readonly (readonly [string, string])[], v: string) {
  return list.find(([k]) => k === v)?.[1] ?? v;
}

function Walkthrough({ onDone }: { onDone: () => void }) {
  const [step, setStep] = useState(0);
  const current = WALKTHROUGH_STEPS[step];
  const isLast = step === WALKTHROUGH_STEPS.length - 1;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center">
      <div className="absolute inset-0 bg-black/80 backdrop-blur-sm" onClick={onDone} />
      <div className="relative bg-[#111] border border-[#2A2A2A] max-w-sm w-full mx-6 p-8 fade-up">
        <div className="flex items-center gap-2 mb-6">
          {WALKTHROUGH_STEPS.map((_, i) => (
            <div
              key={i}
              className={`h-1 flex-1 rounded-full transition-colors duration-300 ${i <= step ? 'bg-[#DC2626]' : 'bg-[#2A2A2A]'}`}
            />
          ))}
        </div>
        <span className="text-[10px] font-mono text-[#DC2626] uppercase tracking-[0.2em] mb-4 block">
          Step {String(step + 1).padStart(2, '0')} of {String(WALKTHROUGH_STEPS.length).padStart(2, '0')}
        </span>
        <h3 className="font-serif text-2xl text-[#F0EDE8] italic mb-3">{current.title}</h3>
        <p className="text-[#8A8A8A] text-sm leading-relaxed mb-8">{current.desc}</p>
        <div className="flex items-center justify-between">
          <button
            onClick={onDone}
            className="text-[10px] font-mono text-[#8A8A8A] uppercase tracking-widest hover:text-[#F0EDE8] transition-colors"
          >
            Skip
          </button>
          <div className="flex items-center gap-3">
            {step > 0 && (
              <button
                onClick={() => setStep(step - 1)}
                className="text-[11px] font-mono text-[#8A8A8A] uppercase tracking-widest hover:text-[#F0EDE8] transition-colors px-4 py-2"
              >
                Back
              </button>
            )}
            <button
              onClick={() => (isLast ? onDone() : setStep(step + 1))}
              className="text-[11px] font-mono uppercase tracking-widest bg-[#DC2626] text-white px-6 py-2.5 hover:bg-[#B91C1C] transition-colors inline-flex items-center gap-2 group"
            >
              {isLast ? 'Got it' : 'Next'}
              {!isLast && <span className="group-hover:translate-x-0.5 transition-transform inline-block">&rarr;</span>}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function InterviewPage() {
  const [showWalkthrough, setShowWalkthrough] = useState(false);
  const [config, setConfig] = useState<BackendConfig | null>(null);
  const [backendDown, setBackendDown] = useState(false);
  const [draft, setDraft] = useState('');
  const [setup, setSetup] = useState<InterviewSetup>(DEFAULT_SETUP);
  const [sendMode, setSendMode] = useState<SendMode>('auto');
  const [debrief, setDebrief] = useState<DebriefState | null>(null);
  const [voicePrefs, setVoicePrefs] = useState<VoicePrefs>(DEFAULT_VOICE_PREFS);
  const transcriptBox = useRef<HTMLDivElement>(null);
  const sessionSetup = useRef<InterviewSetup>(DEFAULT_SETUP);
  const sessionId = useRef('');
  const [history, setHistory] = useState<SessionRecord[]>([]);
  const [scoreRecord, setScoreRecord] = useState<SessionRecord | null>(null);

  const {
    phase, active, messages, interim, error, notice, heard, autoSendIn, sources, sttEngine, voiceAnswers,
    start, stop, reset, skipSpeaking, finishAnswer, submitText, getLevel,
  } = useVoiceInterview({ serverStt: Boolean(config?.serverStt), sendMode, voice: voicePrefs });
  const isConnected = active;
  const answered = messages.some((m) => m.role === 'user');

  useEffect(() => {
    try {
      if (!localStorage.getItem('walkthrough-seen')) setShowWalkthrough(true);
    } catch (_) { /* storage blocked */ }
    setSetup(readStored('interview-setup', DEFAULT_SETUP));
    setSendMode(readStored<{ mode: SendMode }>('interview-send-mode', { mode: 'auto' }).mode);
    setVoicePrefs(readStored('interview-voice', DEFAULT_VOICE_PREFS));
    setHistory(loadHistory());
  }, []);

  const dismissWalkthrough = useCallback(() => {
    setShowWalkthrough(false);
    try { localStorage.setItem('walkthrough-seen', '1'); } catch (_) { /* storage blocked */ }
  }, []);

  const loadConfig = useCallback(() => {
    fetch(`${API_URL}/api/interview/config`)
      .then((r) => r.json())
      .then((c: BackendConfig) => { setConfig(c); setBackendDown(false); })
      .catch(() => setBackendDown(true));
  }, []);

  useEffect(() => {
    loadConfig();
    // The backend checks audio-model access in the background; refresh once it has an answer.
    const t = setTimeout(loadConfig, 20000);
    return () => clearTimeout(t);
  }, [loadConfig]);

  useEffect(() => {
    const box = transcriptBox.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [messages, interim, phase]);

  const updateSetup = (next: InterviewSetup) => {
    setSetup(next);
    writeStored('interview-setup', next);
  };

  const updateVoicePrefs = (next: VoicePrefs) => {
    setVoicePrefs(next);
    writeStored('interview-voice', next);
  };

  const updateSendMode = (mode: SendMode) => {
    setSendMode(mode);
    writeStored('interview-send-mode', { mode });
  };

  const ready = !backendDown && (config?.llmConfigured ?? true) && Boolean(setup.role.trim());

  const currentRecord = useCallback((): SessionRecord => ({
    id: sessionId.current,
    date: new Date().toISOString(),
    setup: sessionSetup.current,
    messages,
    debrief: null,
  }), [messages]);

  /** Generates (and saves) the scorecard for a session record. */
  const loadDebrief = useCallback((rec: SessionRecord) => {
    setScoreRecord(rec);
    setDebrief({ open: true, status: 'loading', data: null, error: null });
    fetchDebrief(rec.messages, rec.setup)
      .then((data) => {
        const updated = { ...rec, debrief: data };
        setHistory(saveRecord(updated));
        setScoreRecord(updated);
        setDebrief({ open: true, status: 'ready', data, error: null });
      })
      .catch((err) => setDebrief({ open: true, status: 'error', data: null, error: err.message }));
  }, []);

  const openRecord = useCallback((rec: SessionRecord) => {
    if (rec.debrief) {
      setScoreRecord(rec);
      setDebrief({ open: true, status: 'ready', data: rec.debrief, error: null });
    } else {
      loadDebrief(rec);
    }
  }, [loadDebrief]);

  const handleMicClick = useCallback(() => {
    if (isConnected) {
      stop();
      if (answered) {
        const rec = currentRecord();
        setHistory(saveRecord(rec));
        loadDebrief(rec);
      }
    } else if (ready) {
      sessionSetup.current = setup;
      sessionId.current = Date.now().toString(36);
      setDebrief(null);
      setScoreRecord(null);
      start(setup);
    }
  }, [isConnected, ready, answered, start, stop, setup, loadDebrief, currentRecord]);

  // Save the session after every turn, so a refresh or a closed tab doesn't lose it.
  // An unfinished session shows up in "Past interviews" and can still be scored.
  useEffect(() => {
    if (!isConnected || !answered || (phase !== 'listening' && phase !== 'thinking')) return;
    setHistory(saveRecord(currentRecord()));
    // Only on turn boundaries, not on every streamed token.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  // Leaving the page ends the interview, so ask first once there is something to lose.
  useEffect(() => {
    if (!isConnected || !answered) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [isConnected, answered]);

  // Space finishes the current spoken answer (unless typing in a field).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || phase !== 'listening' || !voiceAnswers) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON') return;
      e.preventDefault();
      finishAnswer();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, voiceAnswers, finishAnswer]);

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    submitText(draft.trim());
    setDraft('');
  };

  const downloadTranscript = () => {
    const rec = scoreRecord ?? { ...currentRecord(), debrief: debrief?.data ?? null };
    const text = transcriptText(rec, { level: labelOf(LEVELS, rec.setup.level), type: labelOf(TYPES, rec.setup.type) });
    const blob = new Blob([text], { type: 'text/plain' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `interview-${(rec.setup.company || 'practice').toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${rec.date.slice(0, 10)}.txt`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  const newInterview = () => {
    setDebrief(null);
    setScoreRecord(null);
    reset();
  };

  const statusText = backendDown
    ? `Cannot reach the backend at ${API_URL}. Start it with "npm run dev:backend" and reload.`
    : config && !config.llmConfigured
    ? 'Set OPENROUTER_API_KEY in the root .env file and restart the backend.'
    : isConnected
    ? 'Answer out loud and think aloud. It will push back on weak answers.'
    : 'Set your target below, then tap the mic. The interviewer will grill you one question at a time.';

  const listeningLine = !heard
    ? 'Listening… start speaking'
    : autoSendIn !== null && sendMode === 'auto'
    ? `Sending in ${autoSendIn.toFixed(1)}s · keep talking to continue`
    : 'Hearing you…';

  return (
    <main className="min-h-screen bg-[#080808] flex flex-col md:flex-row">
      {showWalkthrough && <Walkthrough onDone={dismissWalkthrough} />}

      {debrief?.open && (
        <Scorecard
          status={debrief.status}
          data={debrief.data}
          error={debrief.error}
          onRetry={() => loadDebrief(scoreRecord ?? currentRecord())}
          onClose={() => setDebrief({ ...debrief, open: false })}
          onNewInterview={newInterview}
          onDownload={downloadTranscript}
        />
      )}

      {/* ── LEFT PANEL ── */}
      <div className={`md:w-1/2 flex-col p-6 sm:p-8 md:p-12 border-b md:border-b-0 md:border-r border-[#1E1E1E] ${
        isConnected ? 'hidden md:flex' : 'flex'
      }`}>
        <div className="flex items-center justify-between mb-10">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-[10px] font-mono text-[#8A8A8A] uppercase tracking-widest hover:text-[#F0EDE8] transition-colors group"
          >
            <span className="group-hover:-translate-x-0.5 transition-transform inline-block">&larr;</span>
            Back
          </Link>
          <button
            onClick={() => setShowWalkthrough(true)}
            className="text-[10px] font-mono text-[#8A8A8A] uppercase tracking-widest hover:text-[#F0EDE8] transition-colors"
          >
            ? Guide
          </button>
        </div>

        <div className="flex-1 flex flex-col justify-center max-w-md">
          <div className="flex items-center gap-3 mb-6">
            <div className="relative flex items-center justify-center w-2 h-2">
              <span className={`w-2 h-2 rounded-full transition-colors duration-500 ${isConnected ? 'bg-[#DC2626]' : 'bg-[#2A2A2A]'}`} />
              {isConnected && <span className="absolute inset-0 rounded-full bg-[#DC2626] animate-ping opacity-40" />}
            </div>
            <span className="text-[10px] font-mono text-[#8A8A8A] uppercase tracking-[0.18em]">
              {isConnected ? 'Session Active' : 'Voice Interview Agent'}
            </span>
          </div>

          <h1 className="font-serif text-4xl md:text-5xl text-[#F0EDE8] italic mb-4 leading-tight">
            {isConnected ? "You're in the hot seat." : 'Ready when you are.'}
          </h1>

          <p className="text-[#8A8A8A] text-sm leading-relaxed mb-8 max-w-sm font-light">{statusText}</p>

          {isConnected ? (
            <>
              <p className="text-[11px] font-mono text-[#F0EDE8] mb-6">
                {[sessionSetup.current.company, sessionSetup.current.role, labelOf(LEVELS, sessionSetup.current.level),
                  labelOf(TYPES, sessionSetup.current.type), labelOf(TOUGHNESS, sessionSetup.current.toughness)]
                  .filter(Boolean).join(' · ')}
              </p>
              <div className="space-y-3 mb-10">
                {TIPS.map((tip, i) => (
                  <div key={i} className="flex items-start gap-3">
                    <span className="text-[10px] font-mono text-[#DC2626] mt-0.5 shrink-0 tabular-nums">
                      {String(i + 1).padStart(2, '0')}
                    </span>
                    <span className="text-xs font-mono text-[#8A8A8A] leading-relaxed">{tip}</span>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <>
              <SetupForm value={setup} onChange={updateSetup} />
              <VoiceSettings value={voicePrefs} onChange={updateVoicePrefs} />
            </>
          )}

          {/* Session info card */}
          <div className={`border p-5 transition-all duration-500 ${isConnected ? 'border-[#DC2626]/20' : 'border-[#1E1E1E]'}`}
            style={isConnected ? { backgroundColor: 'rgba(220,38,38,0.03)' } : {}}>
            <p className="text-[9px] font-mono text-[#8A8A8A] uppercase tracking-[0.22em] mb-5">Session Info</p>
            <div className="space-y-3">
              {[
                ['Speech-to-text', isConnected ? STT_LABEL[sttEngine] : config?.serverStt ? STT_LABEL.server : STT_LABEL.browser],
                ['Interviewer LLM', config?.model ?? '…'],
                ['Question Source', config?.searchEnabled ? 'Live Web Search' : 'Model Knowledge'],
                ...(sources.length ? [['Platforms', sources.join(', ')]] : []),
              ].map(([label, value]) => (
                <div key={label} className="flex justify-between items-center gap-4">
                  <span className="text-[11px] font-mono text-[#8A8A8A] shrink-0">{label}</span>
                  <span className="text-[11px] font-mono text-[#F0EDE8] truncate">{value}</span>
                </div>
              ))}
              {config && !config.serverStt && config.sttReason && (
                <p className="text-[10px] font-mono text-[#8A8A8A] leading-relaxed">
                  Server transcription off: {config.sttReason}.
                </p>
              )}
              <div className="pt-3 mt-1 border-t border-[#1E1E1E] flex justify-between items-center">
                <span className="text-[11px] font-mono text-[#8A8A8A]">Status</span>
                <div className="flex items-center gap-1.5">
                  <span className={`inline-block w-1.5 h-1.5 rounded-full ${isConnected ? 'bg-[#DC2626] animate-pulse' : 'bg-[#2A2A2A]'}`} />
                  <span className={`text-[11px] font-mono ${isConnected ? 'text-[#DC2626]' : 'text-[#8A8A8A]'}`}>
                    {isConnected ? 'Live' : 'Idle'}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ── RIGHT PANEL ── */}
      <div className="md:w-1/2 flex flex-col items-center justify-center p-6 sm:p-8 md:p-12 min-h-[70vh] md:min-h-screen">
        {/* Voice label */}
        <div className="text-center mb-10 h-12 flex flex-col items-center justify-center">
          <p className="text-[9px] font-mono text-[#8A8A8A] uppercase tracking-[0.22em] mb-3">Voice Interface</p>
          {phase === 'speaking' ? (
            <div className="flex flex-col items-center gap-2">
              <div className="flex items-end justify-center gap-[3px] h-6" aria-hidden="true">
                {BARS.map(({ h, d }, i) => (
                  <div
                    key={i}
                    className="w-[3px] rounded-sm audio-bar bg-[#DC2626]"
                    style={{ height: `${h * 22}px`, animationDelay: `${i * 0.065}s`, animationDuration: `${d}s` }}
                  />
                ))}
              </div>
              <span className="text-[10px] font-mono text-[#8A8A8A] uppercase tracking-widest">{PHASE_LABEL.speaking}</span>
            </div>
          ) : phase === 'listening' && voiceAnswers ? (
            <div className="flex flex-col items-center gap-2">
              <MicMeter getLevel={getLevel} active />
              <span className="text-[10px] font-mono text-[#8A8A8A] uppercase tracking-widest" aria-live="polite">
                {listeningLine}
              </span>
            </div>
          ) : (
            <h2 className="font-serif text-xl text-[#F0EDE8] italic">
              {phase === 'listening' ? 'Your turn: type your answer' : PHASE_LABEL[phase]}
            </h2>
          )}
        </div>

        {/* ── ORB ── */}
        <div className="relative flex items-center justify-center mb-10">
          <div className={`absolute w-72 h-72 rounded-full border transition-all duration-[2000ms] ping-slow ${
            isConnected ? 'border-[#DC2626]/15 opacity-100' : 'border-[#1E1E1E]/40 opacity-60'
          }`} />
          {isConnected && <div className="absolute w-56 h-56 rounded-full border border-[#DC2626]/20 ring-expand" />}
          <div className={`absolute w-52 h-52 rounded-full border transition-all duration-700 ${
            isConnected ? 'border-[#DC2626]/25 opacity-100' : 'border-[#1E1E1E] opacity-25'
          }`} />
          <div className={`absolute w-40 h-40 rounded-full border transition-all duration-500 ${
            isConnected ? 'border-[#DC2626]/40 opacity-80' : 'border-[#1E1E1E] opacity-20'
          }`} />

          <button
            onClick={handleMicClick}
            aria-label={isConnected ? 'End interview' : 'Start interview'}
            disabled={!isConnected && !ready}
            style={isConnected ? {
              boxShadow: '0 0 55px rgba(220,38,38,0.55), 0 0 110px rgba(220,38,38,0.2), 0 0 4px rgba(220,38,38,0.9)',
            } : {}}
            className={`relative w-32 h-32 rounded-full flex items-center justify-center transition-all duration-500 cursor-pointer group disabled:cursor-not-allowed disabled:opacity-40 ${
              isConnected ? 'bg-[#DC2626]' : 'bg-[#0D0D0D] border border-[#2A2A2A] hover:border-[#DC2626]/50 hover:bg-[#111]'
            }`}
          >
            {isConnected && <span className="absolute inset-0 rounded-full bg-[#DC2626] animate-ping opacity-10" />}
            {isConnected ? (
              <span className="w-4 h-4 bg-white rounded-[3px]" />
            ) : (
              <svg xmlns="http://www.w3.org/2000/svg" className="w-7 h-7 text-[#6B6B6B] group-hover:text-[#DC2626] transition-colors duration-300"
                fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                <path strokeLinecap="round" strokeLinejoin="round"
                  d="M12 18.75a6 6 0 0 0 6-6v-1.5m-6 7.5a6 6 0 0 1-6-6v-1.5m6 7.5v3.75m-3.75 0h7.5M12 15.75a3 3 0 0 1-3-3V4.5a3 3 0 1 1 6 0v8.25a3 3 0 0 1-3 3Z" />
              </svg>
            )}
          </button>
        </div>

        <div className="w-full max-w-md flex flex-col items-center gap-3 mb-5">
          {phase === 'listening' && voiceAnswers && (
            <button
              onClick={finishAnswer}
              className="text-[11px] font-mono uppercase tracking-widest border border-[#DC2626]/60 text-[#F0EDE8] px-6 py-2.5 hover:bg-[#DC2626] transition-colors"
            >
              Done answering <span className="text-[#8A8A8A] ml-1 hidden sm:inline">(Space)</span>
            </button>
          )}
          {phase === 'speaking' && (
            <button
              onClick={skipSpeaking}
              className="text-[10px] font-mono text-[#8A8A8A] uppercase tracking-widest hover:text-[#F0EDE8] transition-colors"
            >
              Skip to my answer &rarr;
            </button>
          )}
          {(isConnected ? voiceAnswers : true) && (
            <Segmented options={SEND_MODES} value={sendMode} onChange={updateSendMode} ariaLabel="When to send your answer" size="sm" />
          )}
        </div>

        {isConnected || messages.length ? (
          <div className="w-full max-w-md">
            <div ref={transcriptBox} className="border border-[#1E1E1E] max-h-64 overflow-y-auto p-4 space-y-4 mb-3">
              {messages.map((m, i) => (
                <div key={i}>
                  <p className={`text-[9px] font-mono uppercase tracking-[0.2em] mb-1 ${m.role === 'assistant' ? 'text-[#DC2626]' : 'text-[#8A8A8A]'}`}>
                    {m.role === 'assistant' ? 'Interviewer' : 'You'}
                  </p>
                  <p className="text-sm text-[#F0EDE8]/90 leading-relaxed">{m.content}</p>
                </div>
              ))}
              {(phase === 'listening' || phase === 'transcribing') && interim && (
                <div>
                  <p className="text-[9px] font-mono uppercase tracking-[0.2em] mb-1 text-[#8A8A8A]">You (live)</p>
                  <p className="text-sm text-[#8A8A8A] italic leading-relaxed">{interim}</p>
                </div>
              )}
              {(phase === 'thinking' || phase === 'transcribing') && (
                <p className="text-[10px] font-mono text-[#8A8A8A] uppercase tracking-widest">{PHASE_LABEL[phase]}</p>
              )}
            </div>

            {notice && <p className="text-[11px] font-mono text-[#EAB308] mb-3 leading-relaxed" aria-live="polite">{notice}</p>}
            {error && <p className="text-[11px] font-mono text-[#DC2626] mb-3 leading-relaxed">{error}</p>}

            {isConnected ? (
              <form onSubmit={handleSend} className="flex gap-2">
                <input
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder={voiceAnswers ? 'Or type your answer…' : 'Type your answer…'}
                  aria-label="Your answer"
                  className="flex-1 min-w-0 bg-[#0D0D0D] border border-[#2A2A2A] px-3 py-2 text-sm text-[#F0EDE8] placeholder:text-[#4A4A4A] focus:outline-none focus:border-[#DC2626]/50"
                />
                <button
                  type="submit"
                  disabled={phase === 'thinking' || phase === 'transcribing' || !draft.trim()}
                  className="text-[11px] font-mono uppercase tracking-widest bg-[#DC2626] text-white px-4 hover:bg-[#B91C1C] transition-colors disabled:opacity-40"
                >
                  Send
                </button>
              </form>
            ) : answered ? (
              <div className="flex flex-wrap gap-3 justify-center mt-2">
                <button
                  onClick={() => (debrief ? setDebrief({ ...debrief, open: true }) : loadDebrief(currentRecord()))}
                  className="text-[11px] font-mono uppercase tracking-widest bg-[#DC2626] text-white px-6 py-2.5 hover:bg-[#B91C1C]"
                >
                  View scorecard
                </button>
                <button
                  onClick={newInterview}
                  className="text-[11px] font-mono uppercase tracking-widest text-[#8A8A8A] hover:text-[#F0EDE8] px-4 py-2.5 border border-[#2A2A2A]"
                >
                  New interview
                </button>
              </div>
            ) : null}
          </div>
        ) : (
          <>
            <MicCheck serverStt={Boolean(config?.serverStt)} />
            <p className="text-[10px] font-mono text-[#8A8A8A] text-center max-w-xs uppercase tracking-wider leading-relaxed">
              {!setup.role.trim()
                ? 'Enter a role to start.'
                : config?.searchEnabled
                ? 'Questions sourced live from Glassdoor, Reddit, and Blind. Every session is unique.'
                : 'Powered by OpenRouter. Every session is unique.'}
            </p>
            <PastSessions history={history} onOpen={openRecord} onClear={() => setHistory(clearHistory())} />
          </>
        )}
      </div>
    </main>
  );
}
