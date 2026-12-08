'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { MicRecorder } from './mic-recorder';
import { DEFAULT_VOICE_PREFS, pickVoice, resolveAccent, type VoicePrefs } from './voices';

export const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

export type Phase = 'idle' | 'thinking' | 'speaking' | 'listening' | 'transcribing';
export type ChatMessage = { role: 'user' | 'assistant'; content: string };
export type SendMode = 'auto' | 'manual';
type AskOptions = { repair?: boolean };

export type InterviewSetup = {
  company: string;
  role: string;
  level: string;
  type: string;
  toughness: string;
};

export type Debrief = {
  overall_score: number | null;
  verdict: string;
  summary: string;
  strengths: string[];
  improvements: string[];
  practice_next: string[];
  questions: { question: string; score: number | null; feedback: string }[];
};

/* ── End-of-answer detection ─────────────────────────────── */
const TICK_MS = 50;
const BASE_SILENCE_MS = 1800;        // pause that ends a normal answer
const SHORT_ANSWER_BONUS_MS = 1500;  // extra patience while the answer is still short
const TRAILING_WORD_BONUS_MS = 2000; // extra patience after "and", "so", "um", ...
const SHORT_ANSWER_MS = 3000;
const MIN_VOICED_MS = 150;           // ignore clicks and coughs
const MAX_ANSWER_MS = 180000;
const NUDGE_AFTER_MS = 20000;
const MAX_UPLOAD_B64 = 4_200_000;    // keeps /transcribe requests under a 4.5 MB body limit

const TRAILING_WORDS = new Set([
  'um', 'uh', 'umm', 'hmm', 'er', 'so', 'and', 'but', 'because', 'like', 'then', 'or',
  'the', 'a', 'an', 'to', 'of', 'is', 'if', 'with', 'which', 'that', 'where', 'when', 'basically',
]);
const FILLER_ONLY = /^(?:\s*(?:um+|uh+|hmm+|er+|ah+|okay|ok|so|yeah|right|let me think|give me a (?:second|moment|sec))[\s.,!?]*)+$/i;

function trailingWordPause(text: string) {
  const t = text.trim().toLowerCase();
  if (!t) return false;
  if (/(let me think|give me a (second|moment|sec)|one sec(ond)?)\W*$/.test(t)) return true;
  const last = t.split(/\s+/).pop()?.replace(/[^a-z]/g, '') || '';
  return TRAILING_WORDS.has(last);
}

/* ── Browser speech recognition (live captions / fallback transcript) ── */
/* eslint-disable @typescript-eslint/no-explicit-any */
function getRecognitionCtor(): any {
  if (typeof window === 'undefined') return null;
  const w = window as any;
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}


async function postJson<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `Request failed (${res.status})`), { status: res.status });
  return data as T;
}

export function fetchDebrief(messages: ChatMessage[], setup: InterviewSetup) {
  return postJson<Debrief>('/api/interview/debrief', { messages, setup });
}

type Options = { serverStt: boolean; sendMode: SendMode; voice?: VoicePrefs };

export function useVoiceInterview({ serverStt, sendMode, voice = DEFAULT_VOICE_PREFS }: Options) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [interim, setInterim] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [micReady, setMicReady] = useState(false);
  const [captionsSupported, setCaptionsSupported] = useState(false);
  const [heard, setHeard] = useState(false);
  const [autoSendIn, setAutoSendIn] = useState<number | null>(null);
  const [sources, setSources] = useState<string[]>([]);
  const [sttEngine, setSttEngine] = useState<'server' | 'browser' | 'typed'>('typed');

  const activeRef = useRef(false);
  const phaseRef = useRef<Phase>('idle');
  const messagesRef = useRef<ChatMessage[]>([]);
  const setupRef = useRef<InterviewSetup | null>(null);
  const sendModeRef = useRef<SendMode>(sendMode);
  sendModeRef.current = sendMode;
  const voiceRef = useRef<VoicePrefs>(voice);
  voiceRef.current = voice;
  const serverSttRef = useRef(serverStt);
  useEffect(() => { serverSttRef.current = serverStt; }, [serverStt]);

  const micRef = useRef<MicRecorder | null>(null);
  const recogRef = useRef<any>(null);
  const captionsOkRef = useRef(false);
  const finalTextRef = useRef('');
  const interimRef = useRef('');
  const vadTimer = useRef<ReturnType<typeof setInterval>>();
  const speakTimer = useRef<ReturnType<typeof setTimeout>>();
  const askRef = useRef<(h: ChatMessage[], opts?: AskOptions) => void>(() => {});
  const listenRef = useRef<() => void>(() => {});
  const finishRef = useRef<() => void>(() => {});

  const updatePhase = (p: Phase) => {
    phaseRef.current = p;
    setPhase(p);
  };

  const pushMessage = (m: ChatMessage) => {
    messagesRef.current = [...messagesRef.current, m];
    setMessages(messagesRef.current);
    return messagesRef.current;
  };

  useEffect(() => {
    const ok = Boolean(getRecognitionCtor());
    captionsOkRef.current = ok;
    setCaptionsSupported(ok);
    window.speechSynthesis?.getVoices(); // voices load asynchronously in Chrome
  }, []);

  const canTranscribe = () => Boolean(micRef.current?.isOpen) && (serverSttRef.current || captionsOkRef.current);

  const engine = (): 'server' | 'browser' | 'typed' =>
    !micRef.current?.isOpen ? 'typed' : serverSttRef.current ? 'server' : captionsOkRef.current ? 'browser' : 'typed';

  /* ── live captions ── */
  const startCaptions = useCallback(() => {
    finalTextRef.current = '';
    interimRef.current = '';
    setInterim('');
    if (!captionsOkRef.current) return;
    const Ctor = getRecognitionCtor();
    const r = new Ctor();
    r.lang = resolveAccent(voiceRef.current.accent);
    r.continuous = true;
    r.interimResults = true;
    r.maxAlternatives = 1;
    r.onresult = (e: any) => {
      let live = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) finalTextRef.current += ` ${t}`;
        else live += t;
      }
      interimRef.current = live;
      setInterim(`${finalTextRef.current} ${live}`.trim());
    };
    r.onerror = (e: any) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      console.warn('[speech] captions error:', e.error);
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed' || e.error === 'network') {
        captionsOkRef.current = false;
        setCaptionsSupported(false);
        setSttEngine(engine());
      }
    };
    // Chrome ends recognition after a pause; restart while still listening.
    r.onend = () => {
      if (recogRef.current === r && activeRef.current && phaseRef.current === 'listening') {
        try { r.start(); } catch (_) { /* ignore */ }
      }
    };
    recogRef.current = r;
    try { r.start(); } catch (_) { /* ignore */ }
  }, []);

  /** Stops captions, waiting briefly for the last final result. */
  const stopCaptions = useCallback((wait: boolean): Promise<string> => {
    const r = recogRef.current;
    recogRef.current = null;
    const collect = () => `${finalTextRef.current} ${interimRef.current}`.replace(/\s+/g, ' ').trim();
    if (!r) return Promise.resolve(collect());
    return new Promise((resolve) => {
      let done = false;
      const finish = () => { if (!done) { done = true; resolve(collect()); } };
      r.onend = finish;
      r.onerror = finish;
      try { wait ? r.stop() : r.abort(); } catch (_) { finish(); }
      setTimeout(finish, wait ? 1200 : 0);
    });
  }, []);

  const stopVad = () => {
    clearInterval(vadTimer.current);
    vadTimer.current = undefined;
    setAutoSendIn(null);
  };

  /* ── listening with voice activity detection ── */
  const listen = useCallback(() => {
    if (!activeRef.current) return;
    updatePhase('listening');
    setHeard(false);
    setAutoSendIn(null);
    setSttEngine(engine());

    const mic = micRef.current;
    if (!mic?.isOpen || !canTranscribe()) return; // typed answers only

    mic.startRecording();
    startCaptions();

    const startedAt = Date.now();
    let noiseFloor = 0.01;
    let voicedRun = 0;
    let speechMs = 0;
    let speechStarted = false;
    let lastVoiceAt = 0;
    let lastShown: number | null = null;
    let nudged = false;

    stopVad();
    vadTimer.current = setInterval(() => {
      if (phaseRef.current !== 'listening') { stopVad(); return; }
      const now = Date.now();
      const lvl = mic.level();
      const threshold = Math.min(0.08, Math.max(0.015, noiseFloor * 3));

      if (lvl > threshold) {
        voicedRun += TICK_MS;
        if (voicedRun >= MIN_VOICED_MS) {
          if (!speechStarted) { speechStarted = true; setHeard(true); setNotice(null); }
          lastVoiceAt = now;
          speechMs += TICK_MS;
        }
      } else {
        voicedRun = 0;
        // Track background noise slowly while nobody is talking.
        noiseFloor = noiseFloor * 0.98 + lvl * 0.02;
      }

      if (now - startedAt > MAX_ANSWER_MS) { finishRef.current(); return; }

      if (!speechStarted) {
        if (!nudged && now - startedAt > NUDGE_AFTER_MS) {
          nudged = true;
          setNotice("I can't hear anything yet. Check your mic, speak up, or type your answer.");
        }
        return;
      }

      if (sendModeRef.current !== 'auto') return;

      const silence = now - lastVoiceAt;
      let needed = BASE_SILENCE_MS;
      if (speechMs < SHORT_ANSWER_MS) needed += SHORT_ANSWER_BONUS_MS;
      if (trailingWordPause(`${finalTextRef.current} ${interimRef.current}`)) needed += TRAILING_WORD_BONUS_MS;

      const remaining = needed - silence;
      const shown = silence > 700 ? Math.max(0, Math.ceil(remaining / 100) / 10) : null;
      if (shown !== lastShown) { lastShown = shown; setAutoSendIn(shown); }
      if (remaining <= 0) finishRef.current();
    }, TICK_MS);
  }, [startCaptions]);

  listenRef.current = listen;

  /** Ends the current spoken answer: transcribe it, then send to the interviewer. */
  const finishAnswer = useCallback(async () => {
    if (!activeRef.current || phaseRef.current !== 'listening') return;
    stopVad();
    updatePhase('transcribing');

    const audio = micRef.current?.stopRecording() ?? { base64: '', seconds: 0 };
    const captionText = await stopCaptions(true);
    if (!activeRef.current) return;

    let text = '';
    let fromBrowser = false; // browser captions mishear more, so the server repairs them
    // Serverless hosts reject request bodies over 4.5 MB (about 1.5 minutes of audio);
    // longer answers use the browser's own transcript instead.
    const fitsUpload = audio.base64.length < MAX_UPLOAD_B64;
    if (serverSttRef.current && audio.base64 && audio.seconds > 0.4 && fitsUpload) {
      try {
        const last = [...messagesRef.current].reverse().find((m) => m.role === 'assistant');
        const out = await postJson<{ text: string }>('/api/interview/transcribe', {
          audio: audio.base64,
          setup: setupRef.current,
          lastQuestion: last?.content || '',
          accent: resolveAccent(voiceRef.current.accent),
        });
        text = out.text;
      } catch (err) {
        console.warn('[stt] server transcription failed, using browser captions:', err);
        if ((err as { status?: number }).status === 402) serverSttRef.current = false;
        text = captionText;
        fromBrowser = true;
      }
    } else {
      text = captionText;
      fromBrowser = true;
    }
    if (!activeRef.current) return;

    text = text.replace(/\s+/g, ' ').trim();
    if (!text || FILLER_ONLY.test(text)) {
      setNotice(text
        ? 'Take your time. Answer when you are ready.'
        : "I didn't catch that. Try again a little louder or closer to the mic, or type it below.");
      listenRef.current();
      return;
    }

    setNotice(null);
    setInterim('');
    askRef.current(pushMessage({ role: 'user', content: text }), { repair: fromBrowser });
  }, [stopCaptions]);

  finishRef.current = finishAnswer;

  /** Typed answer (works while listening or while the interviewer is talking). */
  const submitText = useCallback((typed: string) => {
    if (!activeRef.current) return;
    if (phaseRef.current !== 'listening' && phaseRef.current !== 'speaking') return;
    const text = typed.trim();
    if (!text) return;
    cancelSpeech();
    streamAbort.current?.abort();
    stopVad();
    micRef.current?.discardRecording();
    stopCaptions(false);
    setInterim('');
    setNotice(null);
    askRef.current(pushMessage({ role: 'user', content: text }));
  }, [stopCaptions]);

  /**
   * Speaks text as it streams in: each complete sentence is queued right away,
   * and onAllDone fires once the stream has ended and everything was spoken.
   */
  const makeSpeaker = (onAllDone: () => void) => {
    const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined;
    const prefs = voiceRef.current;
    const voice = pickVoice(prefs.voiceName);
    let buffer = '';
    let pending = 0;
    let ended = false;
    let finished = false;
    let words = 0;
    const startedAt = Date.now();
    synth?.cancel();

    const finish = () => {
      if (finished) return;
      finished = true;
      clearTimeout(speakTimer.current);
      onAllDone();
    };
    const check = () => { if (ended && pending === 0) finish(); };

    const say = (text: string) => {
      const t = text.trim();
      if (!t || finished || !synth) return;
      if (phaseRef.current === 'thinking') updatePhase('speaking');
      pending++;
      const u = new SpeechSynthesisUtterance(t);
      if (voice) u.voice = voice;
      u.rate = prefs.rate;
      u.onend = u.onerror = () => { pending--; check(); };
      synth.speak(u);
      // Safety net for environments where speech events never fire.
      words += t.split(/\s+/).length;
      clearTimeout(speakTimer.current);
      speakTimer.current = setTimeout(finish, startedAt + (words * 450) / prefs.rate + 4000 - Date.now());
    };

    return {
      push(text: string) {
        if (finished) return;
        buffer += text;
        // Emit complete sentences (ending punctuation followed by whitespace).
        let m: RegExpMatchArray | null;
        while ((m = buffer.match(/^([\s\S]*?[.!?]["')\]]?)\s+/)) && m[1].trim().length >= 12) {
          say(m[1]);
          buffer = buffer.slice(m[0].length);
        }
      },
      end() {
        say(buffer);
        buffer = '';
        ended = true;
        check();
      },
      cancel() {
        finished = true;
        clearTimeout(speakTimer.current);
        synth?.cancel();
      },
    };
  };

  const speakerRef = useRef<ReturnType<typeof makeSpeaker> | null>(null);
  const streamAbort = useRef<AbortController | null>(null);

  const cancelSpeech = () => {
    speakerRef.current?.cancel();
    speakerRef.current = null;
  };

  const ask = useCallback(async (history: ChatMessage[], opts: AskOptions = {}) => {
    updatePhase('thinking');
    setError(null);
    cancelSpeech();
    streamAbort.current?.abort();
    const controller = new AbortController();
    streamAbort.current = controller;

    const speaker = makeSpeaker(() => {
      if (speakerRef.current === speaker) speakerRef.current = null;
      if (activeRef.current && (phaseRef.current === 'speaking' || phaseRef.current === 'thinking')) listenRef.current();
    });
    speakerRef.current = speaker;

    let text = '';
    let started = false;
    const showText = (t: string) => {
      if (!started) {
        started = true;
        pushMessage({ role: 'assistant', content: t });
      } else {
        messagesRef.current = [...messagesRef.current.slice(0, -1), { role: 'assistant', content: t }];
        setMessages(messagesRef.current);
      }
    };

    /** Swaps the candidate's last answer for the server's corrected transcript. */
    const showHeard = (fixed?: string | null) => {
      if (!fixed) return;
      const i = messagesRef.current.map((m) => m.role).lastIndexOf('user');
      if (i < 0) return;
      messagesRef.current = messagesRef.current.map((m, j) => (j === i ? { role: 'user', content: fixed } : m));
      setMessages(messagesRef.current);
    };
    const body = {
      messages: history,
      setup: setupRef.current,
      repair: Boolean(opts.repair),
      accent: resolveAccent(voiceRef.current.accent),
    };

    try {
      const res = await fetch(`${API_URL}/api/interview/chat/stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      if (!res.ok || !res.body) {
        // Backend without streaming: fall back to the plain endpoint.
        const data = await postJson<{ reply: string; sources?: string[]; heard?: string | null }>('/api/interview/chat', body);
        if (!activeRef.current) return;
        showHeard(data.heard);
        if (data.sources?.length) setSources((s) => Array.from(new Set([...s, ...data.sources!])));
        showText(data.reply);
        speaker.push(data.reply);
        speaker.end();
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      let streamError = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let sep: number;
        while ((sep = buf.indexOf('\n\n')) >= 0) {
          const line = buf.slice(0, sep).trim();
          buf = buf.slice(sep + 2);
          if (!line.startsWith('data:')) continue;
          let evt: { type: string; text?: string; reply?: string; sources?: string[]; error?: string };
          try { evt = JSON.parse(line.slice(5)); } catch (_) { continue; }
          if (!activeRef.current) return;
          if (evt.type === 'heard') {
            showHeard(evt.text);
          } else if (evt.type === 'delta' && evt.text) {
            text += evt.text;
            showText(text);
            speaker.push(evt.text);
          } else if (evt.type === 'done') {
            if (evt.sources?.length) setSources((s) => Array.from(new Set([...s, ...evt.sources!])));
          } else if (evt.type === 'error') {
            streamError = evt.error || 'Interview turn failed.';
          }
        }
      }
      if (!activeRef.current) return;
      if (!text.trim()) throw new Error(streamError || 'The interviewer did not respond.');
      if (streamError) setError(streamError);
      speaker.end();
    } catch (err) {
      if (controller.signal.aborted || !activeRef.current) return;
      speaker.cancel();
      setError(err instanceof Error ? err.message : 'Something went wrong.');
      listenRef.current(); // let the candidate retry
    } finally {
      if (streamAbort.current === controller) streamAbort.current = null;
    }
  }, []);

  askRef.current = ask;

  const start = useCallback(async (setup: InterviewSetup) => {
    if (activeRef.current) return;
    activeRef.current = true;
    setupRef.current = setup;
    serverSttRef.current = serverStt;
    messagesRef.current = [];
    setMessages([]);
    setSources([]);
    setError(null);
    setNotice(null);
    updatePhase('thinking');

    if (!micRef.current) micRef.current = new MicRecorder();
    try {
      await micRef.current.open();
      setMicReady(true);
    } catch (err) {
      console.warn('[mic] unavailable:', err);
      setMicReady(false);
      setNotice('Microphone is blocked or unavailable, so this session uses typed answers. Allow the mic and start again to talk.');
    }
    if (micRef.current.isOpen && !canTranscribe()) {
      setNotice("This browser can't transcribe speech. Type your answers, or use Chrome or Edge.");
    }
    setSttEngine(engine());
    if (!activeRef.current) return;
    ask([]);
  }, [ask, serverStt]);

  const stop = useCallback(() => {
    activeRef.current = false;
    cancelSpeech();
    streamAbort.current?.abort();
    stopVad();
    stopCaptions(false);
    micRef.current?.close();
    setMicReady(false);
    setInterim('');
    setNotice(null);
    updatePhase('idle');
  }, [stopCaptions]);

  /** Stop the interviewer talking and go straight to answering. */
  const skipSpeaking = useCallback(() => {
    if (phaseRef.current !== 'speaking') return;
    cancelSpeech();
    listenRef.current();
  }, []);

  const reset = useCallback(() => {
    messagesRef.current = [];
    setMessages([]);
    setSources([]);
    setError(null);
  }, []);

  const getLevel = useCallback(() => micRef.current?.level() ?? 0, []);

  useEffect(() => () => {
    activeRef.current = false;
    window.speechSynthesis?.cancel();
    streamAbort.current?.abort();
    clearInterval(vadTimer.current);
    recogRef.current?.abort?.();
    micRef.current?.close();
  }, []);

  return {
    phase,
    active: phase !== 'idle',
    messages,
    interim,
    error,
    notice,
    micReady,
    captionsSupported,
    heard,
    autoSendIn,
    sources,
    sttEngine,
    voiceAnswers: sttEngine !== 'typed',
    start,
    stop,
    reset,
    skipSpeaking,
    finishAnswer,
    submitText,
    getLevel,
  };
}
