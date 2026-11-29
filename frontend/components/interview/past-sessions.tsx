'use client';

import type { SessionRecord } from '@/lib/history';

function scoreColor(score: number | null | undefined) {
  if (score == null) return '#6B6B6B';
  if (score >= 8) return '#22C55E';
  if (score >= 5) return '#EAB308';
  return '#DC2626';
}

type Props = {
  history: SessionRecord[];
  onOpen: (rec: SessionRecord) => void;
  onClear: () => void;
};

export default function PastSessions({ history, onOpen, onClear }: Props) {
  if (!history.length) return null;

  const scores = history
    .map((r) => r.debrief?.overall_score)
    .filter((s): s is number => typeof s === 'number')
    .slice(0, 6)
    .reverse();

  return (
    <div className="w-full max-w-md mt-10">
      <div className="flex items-center justify-between mb-3">
        <p className="text-[10px] font-mono text-[#8A8A8A] uppercase tracking-[0.2em]">Past interviews</p>
        <button
          onClick={onClear}
          className="text-[9px] font-mono text-[#6B6B6B] uppercase tracking-widest hover:text-[#DC2626] transition-colors"
        >
          Clear
        </button>
      </div>

      {scores.length > 1 && (
        <p className="text-[11px] font-mono text-[#8A8A8A] mb-3">
          Trend:{' '}
          {scores.map((s, i) => (
            <span key={i}>
              {i > 0 && <span className="text-[#4A4A4A]"> → </span>}
              <span style={{ color: scoreColor(s) }}>{s}</span>
            </span>
          ))}
        </p>
      )}

      <ul className="border border-[#1E1E1E] divide-y divide-[#1E1E1E] max-h-60 overflow-y-auto">
        {history.slice(0, 10).map((r) => {
          const answers = r.messages.filter((m) => m.role === 'user').length;
          const score = r.debrief?.overall_score;
          return (
            <li key={r.id}>
              <button
                onClick={() => onOpen(r)}
                className="w-full flex items-center justify-between gap-4 px-4 py-3 text-left hover:bg-[#111] transition-colors"
              >
                <div className="min-w-0">
                  <p className="text-sm text-[#F0EDE8] truncate">
                    {[r.setup.company, r.setup.role].filter(Boolean).join(' · ')}
                  </p>
                  <p className="text-[10px] font-mono text-[#6B6B6B] uppercase tracking-wider">
                    {new Date(r.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                    {' · '}{r.setup.level} · {answers} answer{answers === 1 ? '' : 's'}
                  </p>
                </div>
                <span className="shrink-0 text-sm font-mono" style={{ color: scoreColor(score) }}>
                  {score != null ? `${score}/10` : 'Score →'}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
