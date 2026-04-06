# Imposter Interviewer

AI voice interview practice that uses live web data instead of static question banks.

It combines:
- ElevenLabs Conversational AI (voice interviewer)
- Firecrawl search (real interview reports from community platforms)
- Next.js frontend (landing + interview UI)
- Express backend (search orchestration + normalization)

## What This App Does

- You start a voice interview session in the browser.
- The ElevenLabs agent asks for company/role context.
- The agent can call backend tools (search endpoints) to gather real interview threads.
- The backend queries Firecrawl across multiple sources (Glassdoor, Reddit, Blind, Quora, etc.).
- Results are cleaned, deduplicated, and returned as concise context for the live interview.

## Tech Stack

### Frontend
- Next.js 14 (App Router)
- React 18 + TypeScript
- Tailwind CSS
- ElevenLabs ConvAI Widget

### Backend
- Node.js + Express
- Axios
- express-rate-limit
- dotenv + cors

### Integrations
- Firecrawl Search API
- ElevenLabs Conversational AI

## Repository Structure

```text
.
├─ backend/
│  ├─ src/
│  │  ├─ index.js
│  │  ├─ lib/firecrawl.js
│  │  └─ routes/
│  │     ├─ search.js
│  │     └─ elevenlabs.js
│  └─ package.json
├─ frontend/
│  ├─ app/
│  │  ├─ page.tsx
│  │  ├─ layout.tsx
│  │  └─ interview/page.tsx
│  ├─ components/
│  ├─ public/worklets/
│  └─ package.json
├─ package.json
├─ railway.json
└─ vercel.json
```

## Architecture

### 1) High-Level System Architecture

```mermaid
graph TD
    U[User Browser] --> FE[Next.js Frontend]
    FE --> EL[ElevenLabs ConvAI Widget]
    EL --> AG[ElevenLabs Agent]
    AG -->|Tool/Webhook Call| BE[Express Backend]
    BE --> FC[Firecrawl API]
    FC --> WEB[Web Sources\nGlassdoor, Reddit, Blind, Quora, etc.]
    BE -->|Normalized Results| AG
    AG -->|Voice Interview + Followups| U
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
    participant Frontend as Next.js UI
    participant Widget as ElevenLabs Widget
    participant Agent as ElevenLabs Agent
    participant Backend as Express API
    participant Firecrawl as Firecrawl

    User->>Frontend: Open /interview
    Frontend->>Widget: Mount hidden elevenlabs-convai
    User->>Widget: Start mic session
    Widget->>Agent: Connect conversation

    Agent->>Backend: POST /search-questions
    Backend->>Firecrawl: Multiple targeted queries
    Firecrawl-->>Backend: URL + title + markdown snippets
    Backend-->>Agent: Combined question corpus

    Agent->>User: Ask hardest question
    User->>Agent: Answer

    Agent->>Backend: POST /search-followup (topic)
    Backend->>Firecrawl: Follow-up answer search
    Firecrawl-->>Backend: Best-practice snippets
    Backend-->>Agent: model_answers
    Agent->>User: Deep follow-up / coaching pressure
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
      E[ElevenLabs]
      F[Firecrawl]
    end

    B --> V
    B --> E
    E --> R
    R --> F
```


## Runtime Components

### Frontend
- Landing page: bold marketing-style single page with CTA to interview mode.
- Interview page:
  - Loads ElevenLabs web component.
  - Hides default widget UI and provides custom mic/orb controls.
  - Tracks local connected state and renders status visuals.
  - Shows first-time walkthrough via localStorage.
- Audio worklets exist under public/worklets for low-level audio processing helpers.

### Backend
- Global middleware:
  - CORS enabled.
  - JSON and URL-encoded body parsing.
  - String-body JSON fallback parser (robust against webhook payload variations).
  - Rate limiter: 30 requests/minute.
- Endpoints:
  - POST /search-questions
  - POST /search-followup
  - GET /health
  - ALL /debug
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
FIRECRAWL_API_KEY=fc-your-key-here
PORT=3001
```

Create frontend/.env.local:

```env
NEXT_PUBLIC_ELEVENLABS_AGENT_ID=your-agent-id
NEXT_PUBLIC_API_URL=http://localhost:3001
```

Notes:
- backend/src/index.js reads ../../.env from backend/src.
- frontend uses NEXT_PUBLIC_ELEVENLABS_AGENT_ID directly in the interview page.
- Keep agent ID synchronized between environments if you maintain multiple env files.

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

- backend/src/routes/elevenlabs.js is present but not currently mounted in backend/src/index.js.
  - If you need signed URL proxying from backend, wire the route in index.js.
- NEXT_PUBLIC_API_URL exists but frontend interview UI currently relies on ElevenLabs widget flow rather than direct fetch calls.
- If Firecrawl quota is exceeded, backend returns 402 with provider message.

## Troubleshooting

### Backend returns key missing errors
- Ensure FIRECRAWL_API_KEY is set in root .env (not only frontend env files).
- Restart backend after env changes.

### Interview page shows no active voice session
- Verify NEXT_PUBLIC_ELEVENLABS_AGENT_ID in frontend/.env.local.
- Restart Next.js dev server after changing frontend env.

### Very few question results
- The backend has a fallback role-only search path when company-specific search is sparse.
- Try broader role labels (for example "software engineer" vs very niche titles).

## Security & Ops Suggestions

- Add stricter CORS allow-list in production.
- Add request signature verification if endpoint is exposed as public ElevenLabs tool webhook.
- Add structured logging and request IDs for easier tracing.
- Consider caching search results by company/role to reduce Firecrawl quota usage.

## License

No license file is currently present. Add one (for example MIT) before public distribution.
