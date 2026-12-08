# Imposter Interviewer

AI voice interview practice that uses live web data instead of static question banks.

It combines:
- OpenRouter LLM (the interviewer brain, any OpenRouter model, default `openai/gpt-4o-mini`)
- Browser Web Speech API (speech-to-text for your answers, text-to-speech for the interviewer)
- Firecrawl search, optional (real interview reports from community platforms, exposed to the LLM as tools)
- Next.js frontend (landing + interview UI)
- Express backend (OpenRouter chat orchestration + search normalization)

## What This App Does

- You start a voice interview session in the browser (Chrome or Edge recommended for speech recognition).
- The interviewer, an OpenRouter model called through the backend, asks for company, role and level.
- If `FIRECRAWL_API_KEY` is set, the model calls a `search_questions` tool that queries Firecrawl across Glassdoor, Reddit, Blind, Quora, etc. Without it, the model uses its own knowledge.
- Your spoken answer is transcribed in the browser, sent after ~2.5s of silence, and the reply is read aloud.
- You can also type answers at any time.
- Answers are recorded in the browser and transcribed by an audio model on OpenRouter (default `~google/gemini-flash-latest`, with `google/gemini-3.5-flash-lite` as a backup), with the role, the last question and your accent as context so technical terms come out right. If no audio model is usable, it falls back to the browser recognizer, and the backend fixes misheard words in those transcripts before the interviewer sees them. Pick your accent (US, UK, India, Australia) in the voice settings.
- End-of-answer detection uses the real mic volume: it waits ~1.8s of silence, longer while the answer is still short or ends on "and", "so", "um". You can switch to "Tap when done" (Space).
- Before starting you pick company, role, level, interview type and toughness; ending the session produces a scorecard with per-question feedback and a downloadable transcript.

## Tech Stack

### Frontend
- Next.js 14 (App Router)
- React 18 + TypeScript
- Tailwind CSS
- Web Speech API (SpeechRecognition + speechSynthesis)

### Backend
- Node.js + Express
- Axios
- express-rate-limit
- dotenv + cors

### Integrations
- OpenRouter Chat Completions API (with tool calling)
- Firecrawl Search API (optional)

## Repository Structure

```text
.
├─ backend/
│  ├─ src/
│  │  ├─ index.js
│  │  ├─ lib/
│  │  │  ├─ firecrawl.js
│  │  │  └─ openrouter.js
│  │  └─ routes/
│  │     ├─ search.js
│  │     └─ interview.js
│  └─ package.json
├─ frontend/
│  ├─ app/
│  │  ├─ page.tsx
│  │  ├─ layout.tsx
│  │  └─ interview/page.tsx
│  ├─ components/
│  ├─ lib/use-voice-interview.ts
│  └─ package.json
├─ package.json
├─ railway.json
└─ vercel.json
```

## Architecture

### 1) High-Level System Architecture

```mermaid
graph TD
    U[User Browser] -->|mic| SR[Web Speech: SpeechRecognition]
    SR --> FE[Next.js Frontend]
    FE -->|POST /api/interview/chat| BE[Express Backend]
    BE --> OR[OpenRouter LLM]
    OR -->|tool call| BE
    BE --> FC[Firecrawl API, optional]
    FC --> WEB[Web Sources\nGlassdoor, Reddit, Blind, Quora, etc.]
    BE -->|reply text| FE
    FE --> TTS[Web Speech: speechSynthesis]
    TTS -->|speaker| U
```

### 2) Backend Internal Architecture

```mermaid
graph LR
    A[index.js\nExpress bootstrap]
    B[routes/search.js\n/search-questions\n/search-followup]
    C[lib/firecrawl.js\nquery strategy + dedupe + error wrapping]
    D[Firecrawl API]

    A --> B
    B --> C
    C --> D
```

### 3) Interview Request Flow (Sequence)

```mermaid
sequenceDiagram
    participant User
    participant Frontend as Next.js UI (Web Speech)
    participant Backend as Express API
    participant LLM as OpenRouter
    participant Firecrawl as Firecrawl (optional)

    User->>Frontend: Open /interview, tap mic
    Frontend->>Backend: POST /api/interview/chat (empty history)
    Backend->>LLM: system prompt + history
    LLM-->>Backend: greeting
    Backend-->>Frontend: reply
    Frontend->>User: Speak greeting, then listen

    User->>Frontend: "Amazon, SDE intern"
    Frontend->>Backend: POST /api/interview/chat
    Backend->>LLM: history + tools
    LLM-->>Backend: tool call search_questions
    Backend->>Firecrawl: Multiple targeted queries
    Firecrawl-->>Backend: URL + title + markdown snippets
    Backend->>LLM: tool result
    LLM-->>Backend: hard question
    Backend-->>Frontend: reply + sources
    Frontend->>User: Speak question, listen for answer
```

### 4) Deployment Architecture

```mermaid
graph TD
    subgraph Client
      B[Browser]
    end

    subgraph Frontend Hosting
      V[Vercel - Next.js]
    end

    subgraph Backend Hosting
      R[Railway - Node/Express]
    end

    subgraph External APIs
      O[OpenRouter]
      F[Firecrawl]
    end

    B --> V
    B --> R
    R --> O
    R --> F
```


## Runtime Components

### Frontend
- Landing page: bold marketing-style single page with CTA to interview mode.
- Interview page:
  - `lib/use-voice-interview.ts` runs the loop: speak reply, listen, send answer after silence, repeat.
  - Mic orb starts/ends the session; a transcript panel and text box allow typed answers.
  - Falls back to typed answers when speech recognition is unavailable or the mic is blocked.
  - Shows first-time walkthrough via localStorage.

### Backend
- Global middleware:
  - CORS: any origin by default, or the `CORS_ORIGINS` allow-list.
  - JSON and URL-encoded body parsing.
  - String-body JSON fallback parser (robust against webhook payload variations).
  - Rate limiter: 30 requests/minute per client IP (`RATE_LIMIT_PER_MIN`). `TRUST_PROXY` (default 1) makes the IP come from the hosting proxy's `X-Forwarded-For`, so users behind Railway are limited separately.
- Endpoints:
  - GET /api/interview/config (model name, whether search is enabled)
  - POST /api/interview/chat (body: `{ messages: [{ role, content }] }`, returns `{ reply, sources }`)
  - POST /api/interview/chat/stream (same body, server-sent events: `delta`, then `done` or `error`)
  - POST /api/interview/transcribe (body: `{ audio: base64 WAV, setup, lastQuestion }`, returns `{ text }`)
  - POST /api/interview/debrief (body: `{ messages, setup }`, returns the scorecard JSON)
  - POST /search-questions
  - POST /search-followup
  - GET /health
- Search strategy:
  - Executes multi-platform targeted queries.
  - Collects markdown/description snippets.
  - Truncates content, maps platform labels, deduplicates by URL.
  - Retries fallback strategy (role-only) when result set is thin.

## API Contract

### POST /search-questions

Accepts flexible payload shapes (top-level or nested under parameters/data/args).

Common fields:
- interview_type (string)
- company (string)
- role (string)
- difficulty (string, default: hardest)

Example request:

```json
{
  "parameters": {
    "interview_type": "technical",
    "company": "Google",
    "role": "Software Engineer",
    "difficulty": "hardest"
  }
}
```

Example response:

```json
{
  "questions": "Platform: Reddit ...",
  "total_sources": 10,
  "platforms": ["Reddit", "Glassdoor"],
  "interview_type": "technical"
}
```

### POST /search-followup

Fields:
- topic (required)
- user_answer_summary (optional)

Example request:

```json
{
  "parameters": {
    "topic": "system design tradeoffs",
    "user_answer_summary": "candidate mentioned caching but skipped consistency"
  }
}
```

Example response:

```json
{
  "model_answers": "...best answer excerpts..."
}
```

### GET /health

```json
{
  "status": "ok",
  "timestamp": "2026-04-07T00:00:00.000Z"
}
```

## Environment Variables

Create root .env (backend reads this path):

```env
OPENROUTER_API_KEY=sk-or-v1-your-key-here
OPENROUTER_MODEL=openai/gpt-4o-mini   # any OpenRouter model with tool calling
OPENROUTER_STT_MODEL=~google/gemini-flash-latest  # server speech-to-text, needs >= $0.50 credit
# STT_PROVIDER=browser               # never send audio to the server
FIRECRAWL_API_KEY=fc-your-key-here    # optional, enables live web search
PORT=3001
# CORS_ORIGINS=https://your-app.vercel.app   # production allow-list
# TRUST_PROXY=1                               # proxy hops in front of the backend
# RATE_LIMIT_PER_MIN=30
```

Create frontend/.env.local:

```env
NEXT_PUBLIC_API_URL=http://localhost:3001
```

Notes:
- backend/src/index.js reads ../../.env from backend/src.
- The OpenRouter key stays on the backend; the browser never sees it.

## Local Development

### 1) Install dependencies

From repo root:

```bash
npm run install:all
```

### 2) Run frontend + backend together

```bash
npm run dev
```

Services:
- Frontend: http://localhost:3000
- Backend: http://localhost:3001

### 3) Production-style start (backend only from root)

```bash
npm start
```

## Deployments

### Vercel (Frontend)

vercel.json is configured for Next.js build/install commands.

### Railway (Backend)

railway.json uses NIXPACKS and starts with npm start.

## Known Gaps / Important Notes

- Speech recognition uses the browser's built-in engine. It works best in Chrome and Edge; Firefox and Safari fall back to typed answers.
- Voice quality depends on the voices installed in the browser/OS.
- If a Firecrawl search fails (quota, network), the interviewer continues from model knowledge.

## Troubleshooting

### Interview page says it cannot reach the backend
- Start the backend (`npm run dev:backend`) and check NEXT_PUBLIC_API_URL in frontend/.env.local.

### Interviewer does not respond
- Ensure OPENROUTER_API_KEY is set in root .env and restart the backend.
- Check the backend log for the OpenRouter error message (for example insufficient credits or an unknown model).

### Mic does nothing
- Allow microphone access for localhost in the browser. Use Chrome or Edge. You can always type answers.

### Very few question results
- The backend has a fallback role-only search path when company-specific search is sparse.
- Try broader role labels (for example "software engineer" vs very niche titles).

## Security & Ops Suggestions

- Set `CORS_ORIGINS` to the frontend's URL in production.
- Add per-session rate limits on /api/interview/chat before deploying publicly, since it spends OpenRouter credits.
- Add structured logging and request IDs for easier tracing.
- Consider caching search results by company/role to reduce Firecrawl quota usage.

## License

No license file is currently present. Add one (for example MIT) before public distribution.
