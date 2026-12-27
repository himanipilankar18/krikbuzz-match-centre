# Krikbuzz Live — Architecture

Krikbuzz Live is a mobile-first, real-time cricket match centre built to deliver sub-second ball updates, zero-loss reconnect replay, interactive over predictions, moderated fan chat, and grounded AI commentary and Q&A from a single origin.

---

## 1. System Overview

```mermaid
flowchart TB
  subgraph Client["Browser / Mobile SPA (React + TanStack Router + Zustand)"]
    Dash["/ Dashboard (Auth, Live Hero, Quick Jumps)"]
    Match["/match Live Centre (Live, Scorecard, Predict, Chat, Ask AI)"]
    SW["Service Worker (public/sw.js) — Wicket Notifications"]
    Store["MatchStore + ApiMatchTransport (/ws & /api)"]
  end

  subgraph Render["Render Web Service (Single Origin, 0.0.0.0:$PORT)"]
    Cluster["Primary Process (api/cluster-start.mjs)"]
    W1["Worker 1 (Simulator ON + HTTP API + WS Hub + Static SPA)"]
    W2["Worker 2 (Simulator OFF + HTTP API + WS Hub + Static SPA)"]
  end

  subgraph Data["Data & Messaging"]
    DB["SQLite WAL (data/krikbuzz.db)"]
    Redis["Redis / Render Key Value (krikbuzz:match:demo)"]
  end

  LLM["Gemini / Groq / OpenAI-Compatible LLM"]

  Store <-->|"/api/* & /ws?matchId=demo&since=N"| Cluster
  Cluster --> W1
  Cluster --> W2
  W1 <-->|"Persist-then-read"| DB
  W2 <-->|"Read/Write (WAL + busy_timeout)"| DB
  W1 <-->|"PUBLISH / SUBSCRIBE"| Redis
  W2 <-->|"PUBLISH / SUBSCRIBE"| Redis
  W1 -.->|"Async (never blocks live feed)"| LLM
  W2 -.->|"Ask / Moderation / Summary"| LLM
```

---

## 2. Components & Responsibilities

### Frontend (`src/`)
- **SPA Build (`vite.config.ts`)**: Built as a client-only Single Page Application (`nitro: false`, `tanstackStart.spa.enabled: true`) outputting `dist/client/index.html` and hashed assets to `dist/client/assets/*`.
- **Routing (`src/routes/`)**:
  - `/` (`index.tsx`): Start dashboard with live match preview, sign-in / registration / demo fan pass, guest watch-only entry, and admin simulate button.
  - `/match` (`match.tsx`): Match centre with mobile 5-tab navigation (`Live`, `Scorecard`, `Predict`, `Chat`, `Ask`), desktop 2-column layout with a 3-tab side switcher, and per-tab `TabErrorBoundary` with Retry.
- **State & Transport (`src/lib/match/`)**:
  - `ApiMatchTransport` (`api-transport.ts`): Connects via relative `/api/*` and `/ws` (`wss:` on `https:`), maintains `lastSeq` and `epoch` in `localStorage`, and reconnects with exponential backoff (`1s` to `10s`).
  - `MatchStore` (`match-store.ts`): Zustand store applying strictly ordered `ball` events (`lastSeq + 1`), non-ball real-time events (`commentary`, `prediction_*`, `leaderboard`, `chat`, `match_summary`, `innings_end`, `sim_status`), and triggering browser wicket alerts.
- **Wicket Alerts (`public/sw.js`, `src/lib/match/notifications.ts`)**: Opt-in browser `Notification` API + Service Worker (`registration.showNotification`) triggered on live `wicket` balls (skipped during historical catch-up replay).

### Backend (`api/`)
- **Cluster Manager (`api/cluster-start.mjs`)**:
  - When `REDIS_URL` is set, forks **2 worker processes** sharing `$PORT` on `0.0.0.0`: Worker 1 runs the ball simulator (`START_SIMULATOR=true`), Worker 2 handles HTTP/WS traffic without running a duplicate simulator (`START_SIMULATOR=false`). Dead workers are automatically respawned with their original role.
  - When `REDIS_URL` is unset, runs as a single process with the simulator enabled.
- **HTTP, Static & WebSocket Server (`api/server.mjs`)**:
  - **Static & SPA Fallback**: Serves `dist/client` assets and returns `index.html` for any `GET` outside `/api`, `/ws`, `/healthz`, and `/status`.
  - **Health & Observability**:
    - `GET /api/health` → `200 { "status": "ok" }`
    - `GET /healthz` → `200` if the last ball is `< 15s` old, otherwise `503 { "status": "stale", lastBallAgeMs }`
    - `GET /status` → `{ workerId, lastBallAgeMs, redisConnected, aiAvailable, clients }`
  - **WebSocket Hub (`/ws?matchId=demo&since=<seq>`)**: Enforces origin checks, `maxPayload: 1024`, 25s ping/pong heartbeats, and slow-socket termination (`bufferedAmount > 64 KB`).
- **Redis Pub/Sub (`api/redis-pubsub.mjs`)**: Zero-dependency RESP2 TCP client (`node:net`) using separate publish and subscribe sockets with exponential backoff reconnect (`1s`–`15s`). Each worker broadcasts locally first for sub-millisecond delivery, then publishes `{ instanceId, event }` to `krikbuzz:match:demo` so peer workers update their in-memory match state and fan out to their own WebSocket clients.

---

## 3. Data Model & Persistence (`api/db.mjs`)

SQLite (`data/krikbuzz.db`) runs with `PRAGMA journal_mode = WAL`, `PRAGMA busy_timeout = 5000`, and `PRAGMA synchronous = NORMAL` so both workers can read and write safely.

| Table | Purpose | Key Columns / Indexes |
| --- | --- | --- |
| `users` | Accounts, roles (`fan`/`admin`), prediction totals | `id` (PK), `email` (UNIQUE), `role`, `password_hash`, `points`, `correct_count` |
| `match_state` | Latest match snapshot & `sequence` | `id = 'demo'` (PK), `sequence`, `payload` (JSON) |
| `balls` | Append-only sequenced deliveries | `seq` (PK), `fixture_number`, `innings`, `over`, `payload` (JSON); `idx_balls_fixture_seq` (pruned for `fixture_number < current - 1`) |
| `predictions` | Over-by-over fan picks & scores | `UNIQUE(user_id, fixture_number, innings, over)` |
| `chat` | Match chat history & rate-limit source | `id` (PK), `user_id`, `at`; `idx_chat_at`, `idx_chat_user_at` (capped to latest 200) |
| `meta` | Persistent database `epoch` ID | `key = 'epoch'` (PK), `value` |

---

## 4. Real-Time Ordering, Reconnect & Restart Safety

```mermaid
sequenceDiagram
  participant C as Client
  participant WS as WS Hub (Worker 1 or 2)
  participant DB as SQLite (balls + meta)

  C->>WS: Connect /ws?matchId=demo&since=42
  WS->>DB: Read epoch & balls WHERE seq > 42
  WS-->>C: sim_status { state: "catching-up", seq: 48, epoch, missedBalls: 6 }
  WS-->>C: ball seq 43..48 (in order)
  WS-->>C: prediction_open, leaderboard, chat (last 50)
  WS-->>C: sim_status { state: "live", seq: 48, epoch }
  Note over C,WS: If client epoch != server epoch or seq < lastSeq, client clears feed, sets lastSeq=0, and sends { type: "resume", lastSeq: 0 }
```

- **Persist-then-publish**: Every simulated ball is written to SQLite (`balls` + `match_state`) *before* being broadcast over WebSockets or published to Redis.
- **Restart / Wipe Safety**: On DB creation, a random `epoch` is stored in `meta`. If the server restarts with a wiped disk (new `epoch`) or a lower `seq`, clients detect the mismatch in `sim_status`, discard stale local balls, and resync from `seq = 0`.

---

## 5. AI Pipeline & Guardrails (`api/ai.mjs`)

- **Critical-Path Isolation**: Ball delivery never waits for an LLM. Every ball ships immediately with a deterministic template commentary line; if an LLM responds asynchronously, the server updates SQLite and broadcasts a `commentary` upgrade event.
- **Resilience**: Supports `GEMINI_API_KEY` (with `x-goog-api-key` header and automatic retry on `GEMINI_MODEL_FALLBACK` for timeouts/5xx) as well as OpenAI-compatible endpoints (`GROQ_API_KEY`, `OPENROUTER_API_KEY`, `OPENAI_API_KEY`). Every call has a timeout (`6s`–`30s`), returns `null` on failure, tracks daily per-task counters, and pauses background commentary on `429` rate limits.
- **Caching**: Ball commentary is cached in memory (up to 300 entries) by a SHA-256 hash of `{ runsBat, extraType, extraRuns, wicket, dismissal, batter, bowler }`. Catch-up summaries are cached for up to 4 balls per fixture.
- **Grounded Q&A & Moderation**:
  - **Ask the match**: Sends only the stored match JSON (`scoreboard`, `battingCard`, `bowlingCard`, `fallOfWickets`, `overSummaries`, `recentBalls`) and instructs the model to refuse predictions, weather, or outside trivia (`refused: true`), with a deterministic regex fallback.
  - **Chat moderation**: Runs a fast regex blocklist followed by a 6 s LLM moderation check returning HTTP `422` on abuse.

---

## 6. Security & Scalability Trade-offs

- **Auth & Roles**: Passwords are salted and hashed with `scrypt` (`timingSafeEqual` verification); bearer tokens are HMAC-SHA256 JWTs (`AUTH_SECRET` required in production). Admin routes (`POST /api/matches/:id/simulate`) enforce `user.role === "admin"`.
- **Shared Rate Limiting**: Chat rate limiting (5 messages / 10 s per user, returning HTTP `429` with `Retry-After`) queries SQLite `idx_chat_user_at` so limits hold across both workers.
- **Known Trade-offs**: SQLite on Render's free tier is ephemeral across redeploys (mitigated cleanly by the `epoch` resync protocol); moving to managed Postgres would make state durable across deploys and multi-host scaling.
