'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { MicRecorder } from '@/lib/mic-recorder';
import MicMeter from './mic-meter';

type PermState = 'granted' | 'denied' | 'prompt' | 'unknown';
const TEST_MS = 8000;

function hasRecognition() {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const w = window as any;
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
}

/** Pre-flight check: mic permission, transcription support, and a live mic test. */
export default function MicCheck({ serverStt }: { serverStt: boolean }) {
  const [perm, setPerm] = useState<PermState>('unknown');
  const [support, setSupport] = useState({ mic: true, recognition: true });
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<'ok' | 'quiet' | 'error' | null>(null);
  const mic = useRef<MicRecorder | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const poll = useRef<ReturnType<typeof setInterval>>();
  const peak = useRef(0);

  useEffect(() => {
    setSupport({ mic: Boolean(navigator.mediaDevices?.getUserMedia), recognition: hasRecognition() });
    navigator.permissions
      ?.query({ name: 'microphone' as PermissionName })
      .then((s) => {
        setPerm(s.state as PermState);
        s.onchange = () => setPerm(s.state as PermState);
      })
      .catch(() => setPerm('unknown'));
  }, []);

  const stopTest = useCallback(() => {
    clearTimeout(timer.current);
    clearInterval(poll.current);
    mic.current?.close();
    mic.current = null;
    setTesting(false);
  }, []);

  useEffect(() => stopTest, [stopTest]);

  const startTest = async () => {
    setResult(null);
    peak.current = 0;
    const m = new MicRecorder();
    try {
      await m.open();
    } catch (_) {
      setResult('error');
      setPerm('denied');
      return;
    }
    mic.current = m;
    setPerm('granted');
    setTesting(true);
    poll.current = setInterval(() => {
      const lvl = m.level();
      peak.current = Math.max(peak.current, lvl);
      if (peak.current > 0.03) {
        setResult('ok');
      }
    }, 50);
    timer.current = setTimeout(() => {
      setResult((r) => r ?? 'quiet');
      stopTest();
    }, TEST_MS);
  };

  const getLevel = useCallback(() => mic.current?.level() ?? 0, []);

  const stt = !support.mic
    ? { text: 'Not supported here, answers are typed', color: '#EAB308' }
    : serverStt
    ? { text: 'Gemini (server)', color: '#22C55E' }
    : support.recognition
    ? { text: 'Browser recognizer', color: '#F0EDE8' }
    : { text: 'Unavailable in this browser, answers are typed. Use Chrome or Edge', color: '#EAB308' };

  const micText =
    perm === 'denied'
      ? { text: 'Blocked. Allow it from the lock icon in the address bar', color: '#DC2626' }
      : perm === 'granted'
      ? { text: 'Allowed', color: '#22C55E' }
      : { text: 'Will ask when you start', color: '#F0EDE8' };

  return (
    <div className="w-full max-w-md border border-[#1E1E1E] p-4 mb-6">
      <div className="space-y-2 mb-4">
        <div className="flex justify-between gap-4 text-[11px] font-mono">
          <span className="text-[#8A8A8A] shrink-0">Microphone</span>
          <span className="text-right" style={{ color: micText.color }}>{micText.text}</span>
        </div>
        <div className="flex justify-between gap-4 text-[11px] font-mono">
          <span className="text-[#8A8A8A] shrink-0">Speech-to-text</span>
          <span className="text-right" style={{ color: stt.color }}>{stt.text}</span>
        </div>
      </div>

      {support.mic && (
        <div className="flex items-center justify-between gap-4">
          {testing ? (
            <div className="flex items-center gap-3">
              <MicMeter getLevel={getLevel} active />
              <span className="text-[10px] font-mono text-[#8A8A8A] uppercase tracking-widest">
                {result === 'ok' ? 'We hear you' : 'Say something…'}
              </span>
            </div>
          ) : (
            <span className="text-[10px] font-mono uppercase tracking-widest" aria-live="polite" style={{
              color: result === 'ok' ? '#22C55E' : result ? '#EAB308' : '#6B6B6B',
            }}>
              {result === 'ok'
                ? 'Mic works'
                : result === 'quiet'
                ? 'Too quiet. Check the input device'
                : result === 'error'
                ? 'Could not open the mic'
                : 'Check your mic before starting'}
            </span>
          )}
          <button
            type="button"
            onClick={testing ? stopTest : startTest}
            className="shrink-0 text-[10px] font-mono uppercase tracking-widest text-[#8A8A8A] hover:text-[#F0EDE8] border border-[#2A2A2A] px-3 py-1.5"
          >
            {testing ? 'Stop' : 'Test mic'}
          </button>
        </div>
      )}
    </div>
  );
}
