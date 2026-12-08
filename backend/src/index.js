const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });
const express = require('express');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const searchRoutes = require('./routes/search');
const interviewRoutes = require('./routes/interview');

const app = express();
const PORT = process.env.PORT || 3001;

// Behind a hosting proxy (Railway, Render, etc.) every request arrives from the
// proxy's address; without this the rate limiter treats all users as one client.
// TRUST_PROXY is the number of proxy hops in front of the app (0 to disable).
app.set('trust proxy', Number(process.env.TRUST_PROXY ?? 1));

// CORS_ORIGINS: comma-separated allow-list, e.g. https://your-app.vercel.app.
// Unset means any origin (fine for local development).
const allowedOrigins = (process.env.CORS_ORIGINS || '')
  .split(',')
  .map((o) => o.trim().replace(/\/$/, ''))
  .filter(Boolean);
app.use(cors(allowedOrigins.length ? { origin: allowedOrigins } : undefined));
// Large limit so recorded answers (base64 WAV) fit.
app.use(express.json({ type: '*/*', limit: '12mb' }));
app.use(express.urlencoded({ extended: true }));

// Fallback: if body is a raw string that looks like JSON, parse it
app.use((req, _res, next) => {
  if (typeof req.body === 'string') {
    try { req.body = JSON.parse(req.body); } catch (_) { /* keep as-is */ }
  }
  next();
});

const limiter = rateLimit({
  windowMs: 60 * 1000,
  max: Number(process.env.RATE_LIMIT_PER_MIN) || 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many requests. Wait a minute and try again.' },
});
app.use(limiter);

app.use('/', searchRoutes);
app.use('/', interviewRoutes);

app.get('/health', (_, res) => res.json({ status: 'ok', timestamp: new Date().toISOString() }));

if (!process.env.OPENROUTER_API_KEY) {
  console.warn('[warn] OPENROUTER_API_KEY is not set: the interviewer cannot respond');
}

if (!process.env.FIRECRAWL_API_KEY || process.env.FIRECRAWL_API_KEY === 'fc-your-key-here') {
  console.warn('[warn] FIRECRAWL_API_KEY is not set: interviewer will use model knowledge instead of live web search');
}

// On Vercel the exported app is served as a function; elsewhere, listen as usual.
// (On Vercel the speech-to-text check runs on the first /api/interview/config call.)
if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`[server] running on http://localhost:${PORT}`);
    // Check in the background whether server-side speech-to-text is usable.
    require('./lib/transcribe').ensureProbe();
  });
}

module.exports = app;
