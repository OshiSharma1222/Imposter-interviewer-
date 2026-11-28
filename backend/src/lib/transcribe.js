const { callOpenRouter, describeSetup } = require('./openrouter');

// Audio-capable model used for server-side speech-to-text.
const DEFAULT_STT_MODEL = 'google/gemini-2.5-flash';
const PROBE_TTL_MS = 10 * 60 * 1000;

function getSttModel() {
  return process.env.OPENROUTER_STT_MODEL || DEFAULT_STT_MODEL;
}

// null = unknown / probing, true = works, false = unavailable (e.g. no credit for audio)
let sttAvailable = null;
let sttReason = 'Checking…';
let probedAt = 0;
let probing = null;

/** 0.25s of 16 kHz mono silence as a WAV, used to check audio support cheaply. */
function silentWavBase64() {
  const samples = 4000;
  const buf = Buffer.alloc(44 + samples * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + samples * 2, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(16000, 24);
  buf.writeUInt32LE(32000, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(samples * 2, 40);
  return buf.toString('base64');
}

function markUnavailable(err) {
  sttAvailable = false;
  sttReason = err.status === 402
    ? 'OpenRouter needs at least $0.50 credit for audio models'
    : err.message;
  probedAt = Date.now();
}

async function probe() {
  if (!process.env.OPENROUTER_API_KEY || process.env.STT_PROVIDER === 'browser') {
    sttAvailable = false;
    sttReason = process.env.STT_PROVIDER === 'browser' ? 'Disabled (STT_PROVIDER=browser)' : 'No OpenRouter key';
    probedAt = Date.now();
    return;
  }
  try {
    await callOpenRouter({
      model: getSttModel(),
      max_tokens: 5,
      messages: [{
        role: 'user',
        content: [
          { type: 'text', text: 'Reply with OK.' },
          { type: 'input_audio', input_audio: { data: silentWavBase64(), format: 'wav' } },
        ],
      }],
    }, { timeout: 30000 });
    sttAvailable = true;
    sttReason = '';
    probedAt = Date.now();
  } catch (err) {
    markUnavailable(err);
  }
  console.log(`[stt] server transcription ${sttAvailable ? `enabled (${getSttModel()})` : `unavailable: ${sttReason}`}`);
}

function ensureProbe() {
  if (probing) return probing;
  if (sttAvailable !== null && Date.now() - probedAt < PROBE_TTL_MS) return Promise.resolve();
  probing = probe().finally(() => { probing = null; });
  return probing;
}

function sttStatus() {
  ensureProbe();
  return { available: sttAvailable === true, model: getSttModel(), reason: sttReason };
}

/**
 * Transcribes a base64 WAV answer. Context (role, last question) is given to the
 * model so technical terms and names are spelled correctly.
 */
async function transcribe({ audio, setup, lastQuestion }) {
  try {
    const data = await callOpenRouter({
      model: getSttModel(),
      temperature: 0,
      max_tokens: 1200,
      messages: [
        {
          role: 'system',
          content: `You are a precise speech-to-text engine for a mock job interview (${describeSetup(setup)}).
Transcribe the candidate's spoken answer verbatim in English.
- Spell technical terms, technologies, company names and complexity notation correctly (e.g. "hash set", "O(n log n)", "LRU cache", "Kafka", "Redis", "BFS").
- Keep the candidate's own words; do not fix their reasoning or add content.
- Drop pure filler sounds (um, uh) but keep meaningful phrases like "let me think".
- Output ONLY the transcript text. If there is no intelligible speech, output exactly: [inaudible]`,
        },
        {
          role: 'user',
          content: [
            { type: 'text', text: `The interviewer just asked: "${String(lastQuestion || '').slice(0, 600)}"\nTranscribe the candidate's answer.` },
            { type: 'input_audio', input_audio: { data: audio, format: 'wav' } },
          ],
        },
      ],
    });
    sttAvailable = true;
    const text = String(data?.choices?.[0]?.message?.content || '').trim();
    return /^\[?inaudible\]?\.?$/i.test(text) ? '' : text;
  } catch (err) {
    if (err.status === 402 || err.status === 401 || err.status === 404) markUnavailable(err);
    throw err;
  }
}

module.exports = { transcribe, sttStatus, ensureProbe };
