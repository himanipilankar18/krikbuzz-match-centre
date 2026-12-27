# Krikbuzz Live

A mobile-first, real-time cricket match centre featuring sub-second WebSocket score updates, missed-ball replay on reconnect, over-by-over predictions with a live leaderboard, rate-limited & AI-moderated fan chat, and grounded AI commentary and Q&A.

**Live demo:** `<LIVE_URL>`

---

## Features

| Code | Feature | Status | Notes |
| --- | --- | --- | --- |
| **M1** | Auth & roles | **Done** | Email/password signup & login (`scrypt` + HMAC-SHA256 JWT); `fan` and `admin` roles enforced server-side. |
| **M2** | Live feed & scorecard | **Done** | Sequenced deliveries in SQLite; runs, wickets, legal-ball overs, run rate, batting/bowling cards, and fall of wickets. |
| **M3** | Realtime & replay | **Done** | WebSocket `/ws?matchId=demo&since=<seq>` fans out live balls and replays missed balls in strict `seq` order on reconnect. |
| **M4** | Predictions & leaderboard | **Done** | Predict `0-5`, `6-10`, or `11+` runs before the over starts; locked at ball 1; 10 pts exact / 3 pts adjacent; live top-10 leaderboard. |
| **M5** | Fan chat & moderation | **Done** | Real-time match chat, 5 messages / 10 s rate limit (`429`), and keyword + LLM moderation returning HTTP `422`. |
| **M6** | AI commentary & Ask the match | **Done** | Non-blocking 1-line commentary (with template fallback) and grounded Q&A from stored match JSON, refusing outside questions. |
| **M7** | Product quality | **Done** | Mobile-first dark UI, start dashboard + `/match` hub, loading/empty/offline/error states, per-tab error boundaries, keyboard & ARIA live regions. |
| **G1** | Scale WS across 2 instances | **Done** | Node cluster (`npm start`) + zero-dependency RESP2 Redis pub/sub (`api/redis-pubsub.mjs`) across 2 workers sharing `PORT`. |
| **G2** | AI innings summary | **Done** | Generates 3 grounded highlights on `innings_end` and displays them in the Innings Complete card. |
| **Bonus** | Wicket alerts | **Partial** | Uses the browser `Notification` API + Service Worker (`public/sw.js`) while the tab is open or backgrounded in the browser (not server-pushed Web Push / VAPID when the browser is closed). |
| **Bonus** | Offline PWA scorecard / Voice Ask | **Partial** | Offline banner + Web Speech API voice input in `AskScreen` (`en-IN`) when supported by browser; no offline Service Worker cache yet. |

---

## Architecture

```mermaid
flowchart LR
  Client["Mobile / Web Client (React + Zustand)"] <-->|"/ws?matchId=demo&since=N"| W1["Worker 1 (Simulator + API + WS)"]
  Client <-->|"HTTP /api/* & /ws"| W2["Worker 2 (API + WS)"]
  W1 <-->|"PUBLISH / SUBSCRIBE"| Redis["Redis / Render Key Value (krikbuzz:match:demo)"]
  W2 <-->|"PUBLISH / SUBSCRIBE"| Redis
  W1 -->|"Persist-then-publish"| DB["SQLite (data/krikbuzz.db, WAL)"]
  W2 --> DB
  W1 -.->|"Async non-blocking"| AI["Gemini / Groq LLM"]
```

**Persist-then-publish & Reconnect Replay:** Every simulated delivery is assigned an incrementing integer `seq`, written to SQLite (`balls` table) and `match_state` *before* being broadcast locally and published to Redis (`{ instanceId, event }`). Clients track `lastSeq` and pass `?since=<seq>` on WebSocket connect/reconnect (or send `{ "type": "resume", "lastSeq": N }`). The server queries `SELECT payload FROM balls WHERE seq > ? ORDER BY seq ASC` and streams every missed ball in order before switching the socket to `"live"`.

---

## Rules & Assumptions

- **Overs & Run Rate:** Only legal deliveries (excluding wides and no-balls) increment `legalBalls`. Overs are formatted as `Math.floor(legalBalls / 6).${legalBalls % 6}`, and run rate is `(runs * 6) / legalBalls`.
- **Predictions:** Fans pick `0-5`, `6-10`, or `11+` runs for the upcoming over. Predictions lock as soon as the first ball of that over is bowled (`423` if locked, `409` on duplicate). Scoring awards **10 points** for an exact bucket match and **3 points** for an adjacent bucket.
- **Fan Chat:** Messages are 1–200 characters, rate-limited to **5 messages per 10 seconds** per user (`429` with `Retry-After`). Moderation runs a fast regex check followed by an LLM check (max 6 s timeout) and blocks abuse with HTTP `422`.

---

## AI Design

- **Non-blocking & Resilient:** Ball commentary is broadcast immediately with a deterministic template and upgraded asynchronously via a `commentary` WebSocket event if the LLM responds. Every AI call catches errors/timeouts, returns `null` on failure, and falls back to template or deterministic logic.
- **Fallback Model & Caching:** For Gemini, retryable failures/timeouts automatically retry once against `GEMINI_MODEL_FALLBACK`. Ball commentary is cached in memory (up to 300 entries) by a SHA-256 hash of `{ runsBat, extraType, extraRuns, wicket, dismissal, batter, bowler }`, rate-limit (`429`) responses pause background commentary for the `retry-after` window, and daily per-task call counters are tracked in `api/ai.mjs`.
- **Grounded "Ask the match":** Sends only the live stored match JSON (`scoreboard`, `battingCard`, `bowlingCard`, `fallOfWickets`, `overSummaries`, `recentBalls`) to the LLM and instructs it to refuse predictions, weather, or outside trivia (`refused: true`).

---

## Run Locally on Windows

1. **Install dependencies:**
   ```powershell
   npm install
   ```
2. **Configure environment:** Copy `.env.example` to `.env` and add `GEMINI_API_KEY` (or leave blank to run with template/deterministic fallbacks).
3. **Run single-instance dev server (API + Vite):**
   ```powershell
   npm run dev
   ```
   Open `http://127.0.0.1:8080` (or the Vite port printed in terminal).
4. **Test 2-instance Redis pub/sub locally:**
   - Terminal 1: `npm run redis:fake` (starts `scripts/fake-redis.mjs` on `127.0.0.1:6379`)
   - Terminal 2: `npm run dev:cluster` (starts API on `:3001` and `:3002` + Vite)
   - Terminal 3: `node scripts/check-g1.mjs` (connects to both `:3001` and `:3002`, verifies 5 matching `seq` balls, prints `PASS`)

---

## Environment Variables

| Variable | Description | Default |
| --- | --- | --- |
| `PORT` | HTTP/WS port (used by Render and `npm start`) | `3001` |
| `API_PORT` | Local API port fallback when `PORT` is unset | `3001` |
| `API_HOST` | Bind address (`0.0.0.0` in prod, `127.0.0.1` locally) | `127.0.0.1` |
| `AUTH_SECRET` | HMAC secret for JWTs (**required** in `NODE_ENV=production`) | `local-development-only-change-me` |
| `REDIS_URL` | Plain `redis://` URL for 2-worker pub/sub (`npm start` forks 2 workers when set) | unset |
| `START_SIMULATOR` | Set to `false` on secondary workers so only one worker bowls balls | `true` |
| `GEMINI_API_KEY` | Google AI Studio API key | unset |
| `GEMINI_MODEL` | Primary Gemini model ID | `gemini-3.5-flash-lite` |
| `GEMINI_MODEL_FALLBACK` | Fallback Gemini model ID on timeout/retryable error | unset |
| `KRIKBUZZ_DATA_FILE` | Path to SQLite database file | `data/krikbuzz.db` |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | Optional seeded admin credentials for `POST /api/matches/:id/simulate` | unset |

---

## Deploy on Render

1. **Create Render Key Value (Redis):** Free plan, **Singapore** region. Copy its internal `redis://...` URL.
2. **Create Render Web Service:** Connect this repo, **Free** plan, **Singapore** region.
   - **Build Command:** `npm install && npm run build`
   - **Start Command:** `npm start`
   - **Health Check Path:** `/healthz`
3. **Set Environment Variables** on the Render Web Service:
   - `NODE_ENV=production`
   - `API_HOST=0.0.0.0`
   - `AUTH_SECRET=<strong-random-secret>`
   - `REDIS_URL=<internal-redis-url>`
   - `GEMINI_API_KEY=<your-key>`
   - `GEMINI_MODEL=gemini-3.5-flash-lite`
   - `GEMINI_MODEL_FALLBACK=gemini-2.5-flash`
4. **Keep-Alive:** Point an UptimeRobot HTTP(s) monitor at `https://<your-app>.onrender.com/healthz` every 5 minutes so the free service stays awake.

---

## Demo Account

Fans can click **Try as demo fan** on the dashboard or sign in with a seeded account:
- Email: `<DEMO_FAN_EMAIL>`
- Password: `<DEMO_FAN_PASSWORD>`

---

## Known Limitations

- **Ephemeral Disk on Render Free Tier:** Users, balls, predictions, and chat are stored in SQLite (`data/krikbuzz.db`), which is wiped whenever the Render free service redeploys or restarts its disk.
- **No TLS in Custom Redis Client:** `api/redis-pubsub.mjs` uses plain TCP (`node:net`), so it requires an unencrypted `redis://` internal URL (same-region Render Key Value) rather than `rediss://`.
- **Browser-Only Wicket Alerts:** Wicket notifications use the browser `Notification` API while the browser is running, rather than server-initiated Web Push (VAPID) when the browser is closed.
- **In-Memory Rate Limiter:** The 5-messages/10 s chat rate limit is stored per-worker in memory (`chatTimes` `Map`) rather than in Redis.
