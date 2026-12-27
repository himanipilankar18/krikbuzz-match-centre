import type {
  AskAnswer,
  AuthResponse,
  AuthUser,
  LeaderboardRow,
  MatchEvent,
  MatchSnapshot,
  MatchTransport,
  PredictionBucket,
} from "./types";

const apiBase = (import.meta.env["VITE_API_BASE_URL"] ?? "").replace(/\/$/, "");
const tokenKey = "krikbuzz.auth.token";
const userKey = "krikbuzz.auth.user";
const epochKey = "krikbuzz.match.epoch";
const eventTypes = new Set([
  "ball",
  "commentary",
  "over_end",
  "innings_end",
  "prediction_open",
  "prediction_counts",
  "prediction_locked",
  "prediction_result",
  "leaderboard",
  "chat",
  "sim_status",
  "match_summary",
  "match_reset",
]);

class ApiRequestError extends Error {
  constructor(message: string, readonly status: number, readonly retryAfter: number | null = null) {
    super(message);
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("content-type")) headers.set("content-type", "application/json");
  const token = typeof localStorage === "undefined" ? null : localStorage.getItem(tokenKey);
  if (token) headers.set("authorization", `Bearer ${token}`);
  const response = await fetch(`${apiBase}${path}`, { ...init, headers });
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new Error("The API returned an invalid response.");
  }
  if (!response.ok) {
    const message = body !== null && typeof body === "object" && "error" in body && typeof body.error === "string"
      ? body.error
      : `Request failed (${response.status}).`;
    const retryAfterValue = response.headers.get("retry-after");
    const retryAfter = retryAfterValue ? Number(retryAfterValue) : null;
    throw new ApiRequestError(message, response.status, Number.isFinite(retryAfter) ? retryAfter : null);
  }
  if (body === null || typeof body !== "object" || Array.isArray(body)) throw new Error("The API returned an invalid response.");
  return body as T;
}

function readEvent(data: string): MatchEvent | null {
  let event: unknown;
  try {
    event = JSON.parse(data);
  } catch {
    return null;
  }
  if (event === null || typeof event !== "object") return null;
  const value = event as { type?: unknown; seq?: unknown };
  if (typeof value.type !== "string" || !eventTypes.has(value.type) || !Number.isSafeInteger(value.seq)) return null;
  return event as MatchEvent;
}

function emptySnapshot(): MatchSnapshot {
  const battingTeam = { name: "Mumbai Mariners", short: "MM", tone: "mint" as const };
  const bowlingTeam = { name: "Delhi Dynamos", short: "DD", tone: "cyan" as const };
  return {
    seq: 0,
    scoreboard: {
      fixture: "Harbour Lights T20 · Final",
      innings: 1,
      battingTeam,
      bowlingTeam,
      runs: 0,
      wickets: 0,
      legalBalls: 0,
      runRate: 0,
      target: null,
      requiredRate: null,
      lastOverRuns: null,
    },
    batters: [
      { name: "Sanjay Iyer", role: "right-hand bat", runs: 0, balls: 0, fours: 0, sixes: 0, out: false, striker: true },
      { name: "Arjun Rao", role: "left-hand bat", runs: 0, balls: 0, fours: 0, sixes: 0, out: false, striker: false },
    ],
    bowler: { name: "Kabir Khan", overs: 0, legalBalls: 0, maidens: 0, runs: 0, wickets: 0 },
    battingCard: [],
    bowlingCard: [],
    fallOfWickets: [],
    history: [],
  };
}

export class ApiMatchTransport implements MatchTransport {
  readonly eventSequenceMode = "balls" as const;
  private readonly listeners = new Set<(events: MatchEvent | MatchEvent[]) => void>();
  private socket: WebSocket | null = null;
  private lastSeq = 0;
  private lastEpoch: string | null = typeof localStorage === "undefined" ? null : localStorage.getItem(epochKey);
  private retryCount = 0;
  private reconnectTimer: number | null = null;
  private starting: Promise<void> | null = null;
  private chatRateLimitUntil = 0;
  private lastLeaderboard: LeaderboardRow[] | null = null;

  getSnapshot(): MatchSnapshot {
    return emptySnapshot();
  }

  onEvent(handler: (events: MatchEvent | MatchEvent[]) => void): () => void {
    this.listeners.add(handler);
    return () => this.listeners.delete(handler);
  }

  connect(lastSeq: number): Promise<void> {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.lastSeq = Math.max(this.lastSeq, lastSeq);
    if (this.socket?.readyState === WebSocket.OPEN) return Promise.resolve();
    if (this.starting) return this.starting;
    this.starting = this.openSocket().finally(() => { this.starting = null; });
    return this.starting;
  }

  private openSocket(): Promise<void> {
    const socketUrl = import.meta.env["VITE_WS_BASE_URL"]
      ? new URL(import.meta.env["VITE_WS_BASE_URL"])
      : new URL("/ws", window.location.href);
    socketUrl.protocol = socketUrl.protocol === "https:" || socketUrl.protocol === "wss:" ? "wss:" : "ws:";
    socketUrl.searchParams.set("matchId", "demo");
    socketUrl.searchParams.set("since", String(this.lastSeq));
    const socket = new WebSocket(socketUrl);
    this.socket = socket;

    return new Promise((resolve, reject) => {
      let opened = false;
      socket.onopen = () => {
        opened = true;
        this.retryCount = 0;
        resolve();
      };
      socket.onmessage = (message) => {
        const event = readEvent(String(message.data));
        if (!event) {
          console.error("The match server sent an invalid event.");
          socket.close(1003, "Invalid event");
          return;
        }
        if (event.type === "sim_status") {
          const epochChanged = Boolean(event.epoch && this.lastEpoch && event.epoch !== this.lastEpoch);
          const seqRewound = event.seq < this.lastSeq;
          if (event.epoch) {
            this.lastEpoch = event.epoch;
            if (typeof localStorage !== "undefined") localStorage.setItem(epochKey, event.epoch);
          }
          if (epochChanged || seqRewound) {
            this.lastSeq = 0;
            if (socket.readyState === WebSocket.OPEN) {
              socket.send(JSON.stringify({ type: "resume", lastSeq: 0 }));
            }
          }
        } else if (event.type === "ball") {
          if (event.seq <= this.lastSeq) return;
          this.lastSeq = event.seq;
        } else if (event.type === "chat") {
          const messageWithUserId = event.message as typeof event.message & { userId?: string };
          const user = this.getCurrentUser();
          event.message = { ...event.message, mine: Boolean(user && messageWithUserId.userId === user.id) };
        } else if (event.type === "prediction_result") {
          const resultWithUserId = event as typeof event & { userId?: string };
          if (resultWithUserId.userId !== this.getCurrentUser()?.id) return;
        } else if (event.type === "leaderboard") {
          const user = this.getCurrentUser();
          this.lastLeaderboard = event.rows.map((row) => ({ ...row, isCurrentUser: row.id === user?.id }));
          event.rows = this.lastLeaderboard;
        }
        for (const listener of this.listeners) listener(event);
      };
      socket.onerror = () => {
        if (!opened) reject(new Error("Could not connect to the live match feed."));
      };
      socket.onclose = () => {
        if (!opened) reject(new Error("The live match feed closed before connecting."));
        this.scheduleReconnect();
      };
    });
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer !== null) window.clearTimeout(this.reconnectTimer);
    this.emit({ type: "sim_status", seq: this.lastSeq, state: "reconnecting" });
    const delay = Math.min(1000 * 2 ** this.retryCount, 10_000);
    this.retryCount += 1;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      void this.connect(this.lastSeq).catch((error: unknown) => {
        console.error("Could not restore the live match feed:", error);
      });
    }, delay);
  }

  private emit(event: MatchEvent): void {
    for (const listener of this.listeners) listener(event);
  }

  async sendPrediction(bucket: PredictionBucket, innings: number, over: number): Promise<boolean> {
    try {
      const response = await request<{ accepted: boolean }>("/api/matches/demo/predictions", {
        method: "POST",
        body: JSON.stringify({ innings, over, bucket }),
      });
      return response.accepted;
    } catch (error) {
      if (error instanceof ApiRequestError && error.status === 401) return false;
      throw error;
    }
  }

  async sendChat(text: string): Promise<"sent" | "rate_limited" | "blocked" | "login_required"> {
    try {
      await request("/api/matches/demo/chat", { method: "POST", body: JSON.stringify({ text }) });
      return "sent";
    } catch (error) {
      if (!(error instanceof ApiRequestError)) throw error;
      if (error.status === 401) return "login_required";
      if (error.status === 422) return "blocked";
      if (error.status === 429) {
        this.chatRateLimitUntil = Date.now() + (error.retryAfter ?? 10) * 1000;
        return "rate_limited";
      }
      throw error;
    }
  }

  getChatRateLimitUntil(): number {
    return this.chatRateLimitUntil;
  }

  ask(question: string): Promise<AskAnswer> {
    return request<AskAnswer>("/api/matches/demo/ask", {
      method: "POST",
      body: JSON.stringify({ question }),
    });
  }

  async authenticate(email: string, password: string, name?: string): Promise<AuthResponse> {
    const path = name === undefined ? "/api/auth/login" : "/api/auth/signup";
    const result = await request<AuthResponse>(path, {
      method: "POST",
      body: JSON.stringify(name === undefined ? { email, password } : { email, password, name }),
    });
    this.storeSession(result);
    return result;
  }

  async signInDemo(): Promise<AuthResponse> {
    const id = crypto.randomUUID();
    return this.authenticate(`demo-${id}@example.test`, crypto.randomUUID(), `Demo Fan ${id.slice(0, 4)}`);
  }

  getCurrentUser(): AuthUser | null {
    if (typeof localStorage === "undefined") return null;
    const value = localStorage.getItem(userKey);
    if (!value) return null;
    try {
      const user: unknown = JSON.parse(value);
      if (user !== null && typeof user === "object" && "id" in user && typeof user.id === "string"
        && "email" in user && typeof user.email === "string" && "name" in user && typeof user.name === "string"
        && "role" in user && (user.role === "fan" || user.role === "admin")) {
        return user as AuthUser;
      }
    } catch {
    }
    localStorage.removeItem(tokenKey);
    localStorage.removeItem(userKey);
    return null;
  }

  private storeSession(result: AuthResponse): void {
    localStorage.setItem(tokenKey, result.token);
    localStorage.setItem(userKey, JSON.stringify(result.user));
    if (this.lastLeaderboard) {
      const user = result.user;
      this.emit({
        type: "leaderboard",
        seq: this.lastSeq,
        rows: this.lastLeaderboard.map((row) => ({ ...row, isCurrentUser: row.id === user.id })),
      });
    }
  }

  signOut(): void {
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem(tokenKey);
      localStorage.removeItem(userKey);
    }
    if (this.lastLeaderboard) {
      this.lastLeaderboard = this.lastLeaderboard.map((row) => ({ ...row, isCurrentUser: false }));
      this.emit({ type: "leaderboard", seq: this.lastSeq, rows: this.lastLeaderboard });
    }
  }

  async simulateBall(): Promise<void> {
    await request("/api/matches/demo/simulate", { method: "POST" });
  }

  simulateDisconnect(): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.close();
  }
}

export const apiMatchTransport = new ApiMatchTransport();
