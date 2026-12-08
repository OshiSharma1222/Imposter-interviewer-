'use client';

import { useEffect, useState } from 'react';

/** accent: speech-recognition language for the candidate, '' = detect from the browser. */
export type VoicePrefs = { voiceName: string; rate: number; accent: string };
export const DEFAULT_VOICE_PREFS: VoicePrefs = { voiceName: '', rate: 1.05, accent: '' };

export const ACCENTS = [
  ['', 'Auto'],
  ['en-US', 'US'],
  ['en-GB', 'UK'],
  ['en-IN', 'India'],
  ['en-AU', 'Australia'],
] as const;

/** The accent to recognise: the chosen one, else the browser's English locale, else en-US. */
export function resolveAccent(pref: string): string {
  const supported: string[] = ACCENTS.map(([v]) => v).filter(Boolean);
  if (supported.includes(pref)) return pref;
  if (typeof navigator !== 'undefined') {
    for (const lang of navigator.languages?.length ? navigator.languages : [navigator.language]) {
      const hit = supported.find((s) => s.toLowerCase() === String(lang).toLowerCase());
      if (hit) return hit;
    }
  }
  return 'en-US';
}

function englishVoices(): SpeechSynthesisVoice[] {
  if (typeof window === 'undefined' || !window.speechSynthesis) return [];
  return window.speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith('en'));
}

/** Preferred voice by name, else the most natural-sounding English voice available. */
export function pickVoice(name?: string): SpeechSynthesisVoice | null {
  const voices = englishVoices();
  return (
    (name && voices.find((v) => v.name === name)) ||
    voices.find((v) => /natural|neural/i.test(v.name)) ||
    voices.find((v) => /google us english/i.test(v.name)) ||
    voices.find((v) => v.lang === 'en-US') ||
    voices[0] ||
    null
  );
}

/** English voices installed in this browser; updates when Chrome finishes loading them. */
export function useVoices() {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  useEffect(() => {
    const synth = window.speechSynthesis;
    if (!synth) return;
    const load = () => setVoices(englishVoices());
    load();
    synth.addEventListener('voiceschanged', load);
    return () => synth.removeEventListener('voiceschanged', load);
  }, []);
  return voices;
}

export function previewVoice(prefs: VoicePrefs) {
  const synth = window.speechSynthesis;
  if (!synth) return;
  synth.cancel();
  const u = new SpeechSynthesisUtterance("Hi, I'm your interviewer. Let's see what you've got.");
  const v = pickVoice(prefs.voiceName);
  if (v) u.voice = v;
  u.rate = prefs.rate;
  synth.speak(u);
}
