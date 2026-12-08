const express = require('express');
const router = express.Router();
const {
  interviewerTurn, debrief, repairTranscript, cleanAccent, cleanSetup, getModel, isSearchEnabled,
} = require('../lib/openrouter');
const { transcribe, sttStatusReady } = require('../lib/transcribe');

const MAX_MESSAGES = 40;
const MAX_CHARS = 4000;
// ~3.5 minutes of 16 kHz mono 16-bit WAV, base64 encoded.
const MAX_AUDIO_B64 = 9 * 1024 * 1024;

function cleanHistory(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
    .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_CHARS) }))
    .filter((m) => m.content.trim())
    .slice(-MAX_MESSAGES);
}

function sendError(res, err, label) {
  console.error(`[interview] ${label} failed:`, err.status, err.message);
  res.status(err.status || 500).json({ error: err.message || `${label} failed.` });
}

router.get('/api/interview/config', async (_req, res) => {
  const stt = await sttStatusReady();
  res.json({
    model: getModel(),
    searchEnabled: isSearchEnabled(),
    llmConfigured: Boolean(process.env.OPENROUTER_API_KEY),
    serverStt: stt.available,
    sttModel: stt.model,
    sttReason: stt.reason,
  });
});

/**
 * With `repair: true` (the last answer came from the browser's speech
 * recognizer), fixes misheard words in that answer before the interviewer sees
 * it. Returns the corrected text, or null when nothing changed.
 */
async function repairLastAnswer(history, setup, body) {
  const last = history[history.length - 1];
  if (body?.repair !== true || last?.role !== 'user') return null;
  const question = [...history].reverse().find((m) => m.role === 'assistant')?.content || '';
  const fixed = await repairTranscript({ text: last.content, setup, lastQuestion: question, accent: cleanAccent(body.accent) });
  if (fixed === last.content.trim()) return null;
  history[history.length - 1] = { role: 'user', content: fixed };
  return fixed;
}

router.post('/api/interview/chat', async (req, res) => {
  try {
    const history = cleanHistory(req.body?.messages);
    const setup = cleanSetup(req.body?.setup);
    const heard = await repairLastAnswer(history, setup, req.body);
    const { reply, sources } = await interviewerTurn(history, setup);
    res.json({ reply, sources, heard });
  } catch (err) {
    sendError(res, err, 'chat');
  }
});

// Server-sent events: optional {type:"heard",text} (the corrected answer), then
// {type:"delta",text} ... then {type:"done",reply,sources} or {type:"error",error}
router.post('/api/interview/chat/stream', async (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  const send = (obj) => res.write(`data: ${JSON.stringify(obj)}\n\n`);
  const controller = new AbortController();
  res.on('close', () => controller.abort());

  try {
    const history = cleanHistory(req.body?.messages);
    const setup = cleanSetup(req.body?.setup);
    const heard = await repairLastAnswer(history, setup, req.body);
    if (heard) send({ type: 'heard', text: heard });
    const { reply, sources } = await interviewerTurn(
      history,
      setup,
      { onDelta: (text) => send({ type: 'delta', text }), signal: controller.signal },
    );
    send({ type: 'done', reply, sources });
  } catch (err) {
    if (!controller.signal.aborted) {
      console.error('[interview] stream failed:', err.status, err.message);
      send({ type: 'error', error: err.message || 'Interview turn failed.' });
    }
  }
  res.end();
});

router.post('/api/interview/transcribe', async (req, res) => {
  const audio = req.body?.audio;
  if (typeof audio !== 'string' || !audio || audio.length > MAX_AUDIO_B64 || !/^[A-Za-z0-9+/=]+$/.test(audio.slice(0, 200))) {
    return res.status(400).json({ error: 'audio must be a base64 WAV under ~3 minutes.' });
  }
  try {
    const text = await transcribe({
      audio,
      setup: cleanSetup(req.body?.setup),
      lastQuestion: typeof req.body?.lastQuestion === 'string' ? req.body.lastQuestion : '',
      accent: cleanAccent(req.body?.accent),
    });
    res.json({ text });
  } catch (err) {
    sendError(res, err, 'transcribe');
  }
});

router.post('/api/interview/debrief', async (req, res) => {
  const history = cleanHistory(req.body?.messages);
  if (!history.some((m) => m.role === 'user')) {
    return res.status(400).json({ error: 'Answer at least one question before asking for a debrief.' });
  }
  try {
    res.json(await debrief(history, cleanSetup(req.body?.setup)));
  } catch (err) {
    sendError(res, err, 'debrief');
  }
});

module.exports = router;
