import type { ChatMessage, Debrief, InterviewSetup } from './use-voice-interview';

export type SessionRecord = {
  id: string;
  date: string; // ISO
  setup: InterviewSetup;
  messages: ChatMessage[];
  debrief: Debrief | null;
};

const KEY = 'interview-history';
const MAX = 20;

export function loadHistory(): SessionRecord[] {
  try {
    const raw = localStorage.getItem(KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((r) => r && r.id && Array.isArray(r.messages)) : [];
  } catch (_) {
    return [];
  }
}

/** Inserts or replaces a record by id (newest first) and returns the new list. */
export function saveRecord(rec: SessionRecord): SessionRecord[] {
  const next = [rec, ...loadHistory().filter((r) => r.id !== rec.id)].slice(0, MAX);
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch (_) { /* storage full or blocked */ }
  return next;
}

export function clearHistory(): SessionRecord[] {
  try { localStorage.removeItem(KEY); } catch (_) { /* storage blocked */ }
  return [];
}

export function transcriptText(rec: SessionRecord, labels: { level: string; type: string }): string {
  const s = rec.setup;
  const lines = [
    'Imposter Interviewer transcript',
    `${s.company || 'Any company'} · ${s.role} · ${labels.level} · ${labels.type}`,
    new Date(rec.date).toLocaleString(),
    '',
    ...rec.messages.map((m) => `${m.role === 'assistant' ? 'INTERVIEWER' : 'YOU'}: ${m.content}\n`),
  ];
  const d = rec.debrief;
  if (d) {
    lines.push('', '--- SCORECARD ---', `Score: ${d.overall_score ?? '-'}/10 (${d.verdict})`, d.summary, '');
    if (d.strengths.length) lines.push('Strengths:', ...d.strengths.map((x) => `- ${x}`), '');
    if (d.improvements.length) lines.push('Fix next time:', ...d.improvements.map((x) => `- ${x}`), '');
    d.questions.forEach((q) => lines.push(`[${q.score ?? '-'}/10] ${q.question}`, `  ${q.feedback}`));
    if (d.practice_next.length) lines.push('', 'Practice next:', ...d.practice_next.map((x) => `- ${x}`));
  }
  return lines.join('\n');
}
