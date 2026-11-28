'use client';

import type { Debrief } from '@/lib/use-voice-interview';

type Props = {
  status: 'loading' | 'ready' | 'error';
  data: Debrief | null;
  error: string | null;
  onRetry: () => void;
  onClose: () => void;
  onNewInterview: () => void;
  onDownload: () => void;
};

function scoreColor(score: number | null) {
  if (score === null) return '#6B6B6B';
  if (score >= 8) return '#22C55E';
  if (score >= 5) return '#EAB308';
  return '#DC2626';
}

function List({ title, items, accent }: { title: string; items: string[]; accent: string }) {
  if (!items.length) return null;
  return (
    <div>
      <p className="text-[10px] font-mono uppercase tracking-[0.2em] mb-3" style={{ color: accent }}>{title}</p>
      <ul className="space-y-2">
        {items.map((s, i) => (
          <li key={i} className="flex gap-2 text-sm text-[#D4D0CB] leading-relaxed">
            <span className="shrink-0 mt-2 w-1 h-1 rounded-full" style={{ backgroundColor: accent }} />
            {s}
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function Scorecard({ status, data, error, onRetry, onClose, onNewInterview, onDownload }: Props) {
  return (
    <div className="fixed inset-0 z-[90] flex items-start sm:items-center justify-center overflow-y-auto">
      <div className="fixed inset-0 bg-black/85 backdrop-blur-sm" onClick={onClose} />

      <div
        role="dialog"
        aria-modal="true"
        aria-label="Interview scorecard"
        className="relative bg-[#0E0E0E] border border-[#2A2A2A] w-full max-w-2xl mx-4 my-8 p-6 sm:p-10 fade-up"
      >
        <div className="flex items-start justify-between gap-4 mb-8">
          <div>
            <p className="text-[10px] font-mono text-[#DC2626] uppercase tracking-[0.22em] mb-2">Debrief</p>
            <h2 className="font-serif text-3xl text-[#F0EDE8] italic">Your scorecard</h2>
          </div>
          <button
            onClick={onClose}
            aria-label="Close scorecard"
            className="text-[#6B6B6B] hover:text-[#F0EDE8] text-xl leading-none px-2"
          >
            ×
          </button>
        </div>

        {status === 'loading' && (
          <div className="py-16 text-center">
            <div className="mx-auto mb-4 w-8 h-8 rounded-full border-2 border-[#2A2A2A] border-t-[#DC2626] animate-spin" />
            <p className="text-[11px] font-mono text-[#8A8A8A] uppercase tracking-widest">Reviewing your answers…</p>
          </div>
        )}

        {status === 'error' && (
          <div className="py-10 text-center">
            <p className="text-sm text-[#DC2626] mb-6">{error || 'Could not generate the debrief.'}</p>
            <button
              onClick={onRetry}
              className="text-[11px] font-mono uppercase tracking-widest bg-[#DC2626] text-white px-6 py-2.5 hover:bg-[#B91C1C]"
            >
              Try again
            </button>
          </div>
        )}

        {status === 'ready' && data && (
          <div className="space-y-8">
            <div className="flex flex-col sm:flex-row sm:items-center gap-6 border border-[#1E1E1E] p-5">
              <div className="flex items-baseline gap-1 shrink-0">
                <span className="font-serif text-6xl italic" style={{ color: scoreColor(data.overall_score) }}>
                  {data.overall_score ?? '–'}
                </span>
                <span className="text-sm font-mono text-[#6B6B6B]">/10</span>
              </div>
              <div>
                {data.verdict && (
                  <p className="text-[11px] font-mono uppercase tracking-[0.2em] mb-2" style={{ color: scoreColor(data.overall_score) }}>
                    {data.verdict}
                  </p>
                )}
                <p className="text-sm text-[#D4D0CB] leading-relaxed">{data.summary}</p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-8">
              <List title="Strengths" items={data.strengths} accent="#22C55E" />
              <List title="Fix next time" items={data.improvements} accent="#DC2626" />
            </div>

            {data.questions.length > 0 && (
              <div>
                <p className="text-[10px] font-mono text-[#8A8A8A] uppercase tracking-[0.2em] mb-3">Question by question</p>
                <div className="space-y-3">
                  {data.questions.map((q, i) => (
                    <div key={i} className="border border-[#1E1E1E] p-4">
                      <div className="flex items-start justify-between gap-4 mb-2">
                        <p className="text-sm text-[#F0EDE8] leading-snug">{q.question}</p>
                        <span className="shrink-0 text-sm font-mono" style={{ color: scoreColor(q.score) }}>
                          {q.score ?? '–'}/10
                        </span>
                      </div>
                      <div className="h-1 bg-[#1E1E1E] mb-3">
                        <div className="h-1" style={{ width: `${(q.score ?? 0) * 10}%`, backgroundColor: scoreColor(q.score) }} />
                      </div>
                      <p className="text-xs text-[#8A8A8A] leading-relaxed">{q.feedback}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <List title="Practice next" items={data.practice_next} accent="#EAB308" />
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-3 mt-10 pt-6 border-t border-[#1E1E1E]">
          <button
            onClick={onDownload}
            className="text-[11px] font-mono uppercase tracking-widest text-[#8A8A8A] hover:text-[#F0EDE8] px-4 py-2.5 border border-[#2A2A2A]"
          >
            Download transcript
          </button>
          <button
            onClick={onNewInterview}
            className="text-[11px] font-mono uppercase tracking-widest bg-[#DC2626] text-white px-6 py-2.5 hover:bg-[#B91C1C]"
          >
            New interview
          </button>
        </div>
      </div>
    </div>
  );
}
