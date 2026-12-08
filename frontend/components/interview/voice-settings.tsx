'use client';

import { useEffect, useState } from 'react';
import { ACCENTS, previewVoice, resolveAccent, useVoices, type VoicePrefs } from '@/lib/voices';
import { Segmented } from './setup-form';

const RATES = [
  ['0.9', '0.9x'],
  ['1.05', '1x'],
  ['1.2', '1.2x'],
  ['1.35', '1.35x'],
] as const;

const label = 'block text-[10px] font-mono text-[#8A8A8A] uppercase tracking-[0.18em] mb-2';

export default function VoiceSettings({ value, onChange }: { value: VoicePrefs; onChange: (v: VoicePrefs) => void }) {
  const voices = useVoices();
  // Read the browser language after mount, so server and client render the same HTML.
  const [detected, setDetected] = useState('');
  useEffect(() => setDetected(resolveAccent('')), []);
  if (typeof window !== 'undefined' && !window.speechSynthesis) return null;

  return (
    <div className="mb-10 -mt-4 space-y-4">
      <div>
        <label htmlFor="voice" className={label}>Interviewer voice</label>
        <div className="flex gap-2">
          <select
            id="voice"
            value={value.voiceName}
            onChange={(e) => onChange({ ...value, voiceName: e.target.value })}
            className="flex-1 min-w-0 bg-[#0D0D0D] border border-[#2A2A2A] px-3 py-2.5 text-sm text-[#F0EDE8] focus:outline-none focus:border-[#DC2626]/60"
          >
            <option value="">Auto (most natural)</option>
            {voices.map((v) => (
              <option key={v.name} value={v.name}>{v.name} ({v.lang})</option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => previewVoice(value)}
            className="shrink-0 text-[10px] font-mono uppercase tracking-widest text-[#8A8A8A] hover:text-[#F0EDE8] border border-[#2A2A2A] px-3"
          >
            Preview
          </button>
        </div>
      </div>
      <div>
        <span className={label}>Speaking speed</span>
        <Segmented
          options={RATES}
          value={String(value.rate)}
          onChange={(r) => onChange({ ...value, rate: Number(r) })}
          ariaLabel="Interviewer speaking speed"
          size="sm"
        />
      </div>
      <div>
        <span className={label}>Your accent</span>
        <Segmented
          options={ACCENTS}
          value={value.accent}
          onChange={(a) => onChange({ ...value, accent: a })}
          ariaLabel="Your accent, used to recognise your speech"
          size="sm"
        />
        {!value.accent && detected && (
          <p className="mt-2 text-[10px] font-mono text-[#6B6B6B]">Detected from your browser: {detected}</p>
        )}
      </div>
    </div>
  );
}
