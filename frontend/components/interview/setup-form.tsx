'use client';

import type { InterviewSetup } from '@/lib/use-voice-interview';

export const LEVELS = [
  ['intern', 'Intern'],
  ['new grad', 'New grad'],
  ['mid-level', 'Mid-level'],
  ['senior', 'Senior'],
  ['staff+', 'Staff+'],
] as const;

export const TYPES = [
  ['mixed', 'Mixed'],
  ['dsa', 'DSA / Coding'],
  ['system design', 'System design'],
  ['behavioral', 'Behavioral'],
  ['frontend', 'Frontend'],
  ['backend', 'Backend'],
] as const;

export const TOUGHNESS = [
  ['fair', 'Fair'],
  ['tough', 'Tough'],
  ['brutal', 'Brutal'],
] as const;

export const DEFAULT_SETUP: InterviewSetup = {
  company: '',
  role: 'Software Engineer',
  level: 'new grad',
  type: 'mixed',
  toughness: 'tough',
};

const label = 'block text-[10px] font-mono text-[#8A8A8A] uppercase tracking-[0.18em] mb-2';
const field =
  'w-full bg-[#0D0D0D] border border-[#2A2A2A] px-3 py-2.5 text-sm text-[#F0EDE8] placeholder:text-[#4A4A4A] focus:outline-none focus:border-[#DC2626]/60 transition-colors';

type Props = {
  value: InterviewSetup;
  onChange: (next: InterviewSetup) => void;
};

export default function SetupForm({ value, onChange }: Props) {
  const set = (key: keyof InterviewSetup) => (v: string) => onChange({ ...value, [key]: v });

  return (
    <div className="space-y-5 mb-10">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label htmlFor="company" className={label}>Company</label>
          <input
            id="company"
            value={value.company}
            onChange={(e) => set('company')(e.target.value)}
            placeholder="e.g. Amazon"
            maxLength={80}
            className={field}
          />
        </div>
        <div>
          <label htmlFor="role" className={label}>Role</label>
          <input
            id="role"
            value={value.role}
            onChange={(e) => set('role')(e.target.value)}
            placeholder="e.g. SDE Intern"
            maxLength={80}
            className={field}
          />
        </div>
        <div>
          <label htmlFor="level" className={label}>Level</label>
          <select id="level" value={value.level} onChange={(e) => set('level')(e.target.value)} className={field}>
            {LEVELS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="type" className={label}>Interview type</label>
          <select id="type" value={value.type} onChange={(e) => set('type')(e.target.value)} className={field}>
            {TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
      </div>

      <div>
        <span className={label}>Interviewer</span>
        <Segmented options={TOUGHNESS} value={value.toughness} onChange={set('toughness')} ariaLabel="Interviewer toughness" />
      </div>
    </div>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  size = 'md',
}: {
  options: readonly (readonly [T, string])[];
  value: string;
  onChange: (v: T) => void;
  ariaLabel: string;
  size?: 'sm' | 'md';
}) {
  return (
    <div role="radiogroup" aria-label={ariaLabel} className="inline-flex border border-[#2A2A2A]">
      {options.map(([v, l]) => {
        const on = v === value;
        return (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(v)}
            className={`font-mono uppercase tracking-widest transition-colors ${
              size === 'sm' ? 'text-[9px] px-3 py-1.5' : 'text-[10px] px-4 py-2'
            } ${on ? 'bg-[#DC2626] text-white' : 'text-[#8A8A8A] hover:text-[#F0EDE8]'}`}
          >
            {l}
          </button>
        );
      })}
    </div>
  );
}
