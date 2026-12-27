export type ExtraType = "none" | "wide" | "no-ball" | "bye" | "leg-bye";
export type BallKind = "dot" | "run" | "four" | "six" | "wicket" | "wide" | "no-ball" | "bye" | "leg-bye";
export type PredictionBucket = "0-5" | "6-10" | "11+";
export type ConnectionState = "live" | "reconnecting" | "catching-up";

export interface Team {
  name: string;
  short: string;
  tone: "mint" | "cyan";
}

export interface Scoreboard {
  fixture: string;
  innings: 1 | 2;
  battingTeam: Team;
  bowlingTeam: Team;
  runs: number;
  wickets: number;
  legalBalls: number;
  runRate: number;
  target: number | null;
  requiredRate: number | null;
  lastOverRuns: number | null;
}

export interface Batter {
  name: string;
  role: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  out: boolean;
  striker: boolean;
}

export interface Bowler {
  name: string;
  overs: number;
  legalBalls: number;
  maidens: number;
  runs: number;
  wickets: number;
}

export interface FallOfWicket {
  wicket: number;
  batter: string;
  runs: number;
  overs: string;
}

export interface BallEvent {
  type: "ball";
  seq: number;
  innings: 1 | 2;
  over: number;
  ballInOver: number;
  legal: boolean;
  batter: string;
  bowler: string;
  runsBat: number;
  extraType: ExtraType;
  extraRuns: number;
  wicket: boolean;
  dismissal?: string;
  kind: BallKind;
  scoreboard: Scoreboard;
  commentary?: string;
  source?: "mock AI" | "live desk" | "template" | "ai";
  batterStats?: Batter[];
  bowlerStats?: Bowler;
  scorecardBatters?: Batter[];
  scorecardBowlers?: Bowler[];
  fallOfWickets?: FallOfWicket[];
}

export interface CommentaryEvent {
  type: "commentary";
  seq: number;
  ballSeq: number;
  text: string;
  source: "mock AI" | "live desk" | "template" | "ai";
}

export interface OverEndEvent {
  type: "over_end";
  seq: number;
  innings: 1 | 2;
  over: number;
  runs: number;
  wickets: number;
}

export interface InningsEndEvent {
  type: "innings_end";
  seq: number;
  innings: 1 | 2;
  scoreboard: Scoreboard;
  highlights: string[];
  result: string;
}

export interface PredictionOpenEvent {
  type: "prediction_open";
  seq: number;
  over: number;
  closesAt: number;
  counts?: number[];
}

export interface PredictionCountsEvent {
  type: "prediction_counts";
  seq: number;
  counts: number[];
}

export interface PredictionLockEvent {
  type: "prediction_locked";
  seq: number;
  over: number;
}

export interface PredictionResultEvent {
  type: "prediction_result";
  seq: number;
  over: number;
  actualRuns: number;
  points: number;
  bucket?: PredictionBucket;
}

export interface LeaderboardRow {
  id: string;
  name: string;
  points: number;
  previousRank: number;
  rank: number;
  initials: string;
  tone: number;
  isCurrentUser?: boolean;
}

export interface LeaderboardEvent {
  type: "leaderboard";
  seq: number;
  rows: LeaderboardRow[];
}

export interface ChatMessage {
  id: string;
  name: string;
  initials: string;
  tone: number;
  text: string;
  at: number;
  mine: boolean;
}

export interface ChatEvent {
  type: "chat";
  seq: number;
  message: ChatMessage;
}

export interface SimStatusEvent {
  type: "sim_status";
  seq: number;
  epoch?: string;
  state: ConnectionState;
  missedBalls?: number;
}

export interface MatchSummaryEvent {
  type: "match_summary";
  seq: number;
  summary: string;
  bullets: string[];
  source: "ai" | "template";
}

export interface MatchResetEvent {
  type: "match_reset";
  seq: number;
  scoreboard: Scoreboard;
}

export type MatchEvent =
  | BallEvent
  | CommentaryEvent
  | OverEndEvent
  | InningsEndEvent
  | PredictionOpenEvent
  | PredictionCountsEvent
  | PredictionLockEvent
  | PredictionResultEvent
  | LeaderboardEvent
  | ChatEvent
  | SimStatusEvent
  | MatchSummaryEvent
  | MatchResetEvent;

export interface MatchSnapshot {
  seq: number;
  scoreboard: Scoreboard;
  batters: Batter[];
  bowler: Bowler;
  battingCard: Batter[];
  bowlingCard: Bowler[];
  fallOfWickets: FallOfWicket[];
  history: BallEvent[];
}

export interface AskAnswer {
  answer: string;
  source: string;
  refused: boolean;
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: "fan" | "admin";
}

export interface AuthResponse {
  token: string;
  user: AuthUser;
}

export interface MatchTransport {
  eventSequenceMode: "events" | "balls";
  connect(lastSeq: number): Promise<void>;
  onEvent(handler: (events: MatchEvent | MatchEvent[]) => void): () => void;
  getSnapshot(): MatchSnapshot;
  sendPrediction(bucket: PredictionBucket, innings: number, over: number): Promise<boolean>;
  sendChat(text: string): Promise<"sent" | "rate_limited" | "blocked" | "login_required">;
  getChatRateLimitUntil(): number;
  ask(question: string): Promise<AskAnswer>;
  authenticate(email: string, password: string, name?: string): Promise<AuthResponse>;
  signInDemo(): Promise<AuthResponse>;
  getCurrentUser(): AuthUser | null;
  signOut?(): void;
  simulateBall?(): Promise<void>;
  simulateDisconnect(): void;
}
