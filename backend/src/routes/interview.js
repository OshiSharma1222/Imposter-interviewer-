const express = require('express');
const router = express.Router();
const { interviewerTurn, debrief, cleanSetup, getModel, isSearchEnabled } = require('../lib/openrouter');
const { transcribe, sttStatus } = require('../lib/transcribe');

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

router.get('/api/interview/config', (_req, res) => {
  const stt = sttStatus();
  res.json({
    model: getModel(),
    searchEnabled: isSearchEnabled(),
    llmConfigured: Boolean(process.env.OPENROUTER_API_KEY),
    serverStt: stt.available,
    sttModel: stt.model,
    sttReason: stt.reason,
  });
});

router.post('/api/interview/chat', async (req, res) => {
  try {
    const { reply, sources } = await interviewerTurn(cleanHistory(req.body?.messages), cleanSetup(req.body?.setup));
    res.json({ reply, sources });
  } catch (err) {
    sendError(res, err, 'chat');
  }
});

// Server-sent events: {type:"delta",text} ... then {type:"done",reply,sources} or {type:"error",error}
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
    const { reply, sources } = await interviewerTurn(
      cleanHistory(req.body?.messages),
      cleanSetup(req.body?.setup),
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
