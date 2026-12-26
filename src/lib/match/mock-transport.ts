import { applyDelivery, getBallKind, getRequiredRate, getRunRate, scorePrediction } from "./scoring";
import type {
  AuthResponse,
  AuthUser,
  AskAnswer,
  Batter,
  BallEvent,
  Bowler,
  ChatMessage,
  ConnectionState,
  ExtraType,
  LeaderboardRow,
  MatchEvent,
  MatchSnapshot,
  MatchTransport,
  PredictionBucket,
  Scoreboard,
  Team,
} from "./types";

const teams: Team[] = [
  { name: "Mumbai Mariners", short: "MM", tone: "mint" },
  { name: "Delhi Dynamos", short: "DD", tone: "cyan" },
];

const initialScoreboard: Scoreboard = {
  fixture: "Harbour Lights T20 · Final",
  innings: 1,
  battingTeam: teams[0]!,
  bowlingTeam: teams[1]!,
  runs: 142,
  wickets: 4,
  legalBalls: 87,
  runRate: getRunRate(142, 87),
  target: null,
  requiredRate: null,
  lastOverRuns: 2,
};

const initialBatters: Batter[] = [
  { name: "Sanjay Iyer", role: "right-hand bat", runs: 46, balls: 32, fours: 4, sixes: 1, out: false, striker: true },
  { name: "Arjun Rao", role: "left-hand bat", runs: 31, balls: 22, fours: 2, sixes: 1, out: false, striker: false },
];
const initialBattingCard: Batter[] = [
  { name: "Ritesh Shah", role: "right-hand bat", runs: 24, balls: 18, fours: 2, sixes: 0, out: true, striker: false },
  { name: "Priya Kulkarni", role: "left-hand bat", runs: 18, balls: 15, fours: 2, sixes: 0, out: true, striker: false },
  { name: "Dev Purohit", role: "right-hand bat", runs: 14, balls: 11, fours: 1, sixes: 0, out: true, striker: false },
  { name: "Ojas Naidu", role: "right-hand bat", runs: 9, balls: 7, fours: 1, sixes: 0, out: true, striker: false },
  ...initialBatters.map((batter) => ({ ...batter })),
];
const initialBowlingCard: Bowler[] = [
  { name: "Kabir Khan", overs: 3.3, legalBalls: 21, maidens: 0, runs: 24, wickets: 2 },
  { name: "Zoya Sethi", overs: 4, legalBalls: 24, maidens: 0, runs: 42, wickets: 1 },
  { name: "Mihir Joshi", overs: 4, legalBalls: 24, maidens: 0, runs: 38, wickets: 1 },
  { name: "Tara Bose", overs: 3, legalBalls: 18, maidens: 0, runs: 38, wickets: 0 },
];

const seedHistory: BallEvent[] = [
  {
    type: "ball", seq: 135, innings: 1, over: 15, ballInOver: 1, legal: true,
    batter: "Sanjay Iyer", bowler: "Kabir Khan", runsBat: 1, extraType: "none", extraRuns: 0,
    wicket: false, kind: "run", scoreboard: { ...initialScoreboard, runs: 141, legalBalls: 85, runRate: getRunRate(141, 85) },
    commentary: "Iyer works it into the gap and keeps the strike moving.", source: "mock AI",
  },
  {
    type: "ball", seq: 136, innings: 1, over: 15, ballInOver: 2, legal: true,
    batter: "Arjun Rao", bowler: "Kabir Khan", runsBat: 0, extraType: "none", extraRuns: 0,
    wicket: false, kind: "dot", scoreboard: { ...initialScoreboard, runs: 141, legalBalls: 86, runRate: getRunRate(141, 86) },
    commentary: "Tidy line from Khan. Rao can’t find a gap.", source: "mock AI",
  },
  {
    type: "ball", seq: 137, innings: 1, over: 15, ballInOver: 3, legal: true,
    batter: "Sanjay Iyer", bowler: "Kabir Khan", runsBat: 1, extraType: "none", extraRuns: 0,
    wicket: false, kind: "run", scoreboard: { ...initialScoreboard },
    commentary: "A quick single. The Mariners keep ticking along.", source: "mock AI",
  },
];

const batterNames = [
  ["Sanjay Iyer", "Arjun Rao", "Ishaan Kulkarni", "Neil D'Souza", "Rohan Patil", "Dev Malhotra", "Kunal Sen", "Aarav Bhat", "Manav Desai", "Jay Shah", "Om Prakash"],
  ["Ayaan Mehta", "Rehan Kapoor", "Vivaan Sethi", "Kabir Anand", "Yash Bedi", "Ritvik Jain", "Nikhil Bose", "Samar Gill", "Aadi Khanna", "Rishi Paul", "Veer Nair"],
];
const bowlerNames = ["Kabir Khan", "Zoya Sethi", "Mihir Joshi", "Tara Bose"];
const actions = ["single", "dot", "four", "single", "two", "dot", "six", "wide", "single", "wicket", "two", "bye", "three", "no-ball", "four", "dot", "leg-bye", "single", "six", "single"] as const;
const reactions = [
  { name: "Riya Nair", initials: "RN", tone: 1, text: "That gap was asking for a boundary 👀" },
  { name: "Ayaan Shah", initials: "AS", tone: 2, text: "Bowler needs a reset here. Big over coming?" },
  { name: "Kabir Verma", initials: "KV", tone: 3, text: "Chakka! What a clean strike 💥" },
  { name: "Mira Kapoor", initials: "MK", tone: 4, text: "Lovely bit of running between the wickets" },
];
const seedRows: LeaderboardRow[] = [
  { id: "riya", name: "Riya Nair", points: 148, previousRank: 1, rank: 1, initials: "RN", tone: 1 },
  { id: "ayaan", name: "Ayaan Shah", points: 132, previousRank: 2, rank: 2, initials: "AS", tone: 2 },
  { id: "kabir", name: "Kabir Verma", points: 117, previousRank: 3, rank: 3, initials: "KV", tone: 3 },
  { id: "mira", name: "Mira Kapoor", points: 104, previousRank: 4, rank: 4, initials: "MK", tone: 4 },
  { id: "dev", name: "Dev Malhotra", points: 96, previousRank: 5, rank: 5, initials: "DM", tone: 6 },
  { id: "tara", name: "Tara Bose", points: 78, previousRank: 6, rank: 6, initials: "TB", tone: 2 },
  { id: "neil", name: "Neil Roy", points: 61, previousRank: 7, rank: 7, initials: "NR", tone: 4 },
  { id: "you", name: "You", points: 42, previousRank: 8, rank: 8, initials: "YO", tone: 5, isCurrentUser: true },
  { id: "aadi", name: "Aadi Khanna", points: 38, previousRank: 9, rank: 9, initials: "AK", tone: 1 },
  { id: "riya2", name: "Riya Mehta", points: 28, previousRank: 10, rank: 10, initials: "RM", tone: 3 },
];

function cloneScoreboard(value: Scoreboard): Scoreboard {
  return { ...value, battingTeam: { ...value.battingTeam }, bowlingTeam: { ...value.bowlingTeam } };
}

function makeInitialSnapshot(): MatchSnapshot {
  return {
    seq: 137,
    scoreboard: cloneScoreboard(initialScoreboard),
    batters: initialBatters.map((batter) => ({ ...batter })),
    bowler: { name: "Kabir Khan", overs: 3.3, legalBalls: 21, maidens: 0, runs: 24, wickets: 2 },
    battingCard: initialBattingCard.map((batter) => ({ ...batter })),
    bowlingCard: initialBowlingCard.map((bowler) => ({ ...bowler })),
    fallOfWickets: [],
    history: seedHistory.map((ball) => ({ ...ball, scoreboard: cloneScoreboard(ball.scoreboard) })),
  };
}

function newBatter(name: string, striker: boolean): Batter {
  return { name, role: "right-hand bat", runs: 0, balls: 0, fours: 0, sixes: 0, out: false, striker };
}

function formatCommentary(ball: BallEvent): string {
  if (ball.wicket) return `${ball.dismissal ?? "A sharp catch"}. ${ball.batter} has to go.`;
  if (ball.kind === "six") return "Right out of the middle! The crowd comes alive.";
  if (ball.kind === "four") return "Pierces the infield and races away to the rope.";
  if (ball.kind === "wide") return "Too wide to reach. Extra run and another ball to come.";
  if (ball.kind === "no-ball") return "Overstepped. A free hit is on the cards.";
  if (ball.kind === "bye" || ball.kind === "leg-bye") return "They sneak an extra through the keeper’s end.";
  if (ball.kind === "dot") return "Good length, good fielding. No run there.";
  if (ball.runsBat === 1) return "Nudged into the open space for a comfortable single.";
  return `They come back for ${ball.runsBat}. Smart running between the wickets.`;
}

export class MockTransport implements MatchTransport {
  readonly eventSequenceMode = "events" as const;
  private listeners = new Set<(events: MatchEvent | MatchEvent[]) => void>();
  private snapshot = makeInitialSnapshot();
  private battingBook = initialBattingCard.map((batter) => ({ ...batter }));
  private bowlingBook = initialBowlingCard.map((bowler) => ({ ...bowler }));
  private sequence = this.snapshot.seq;
  private interval: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private nextInningsTimer: ReturnType<typeof setTimeout> | null = null;
  private connection: ConnectionState = "live";
  private deliveryCount = 0;
  private overRuns = 2;
  private overWickets = 0;
  private inningsRuns: number[] = [142];
  private nextBatterIndex = 6;
  private predictionOpen = true;
  private predictionTarget = 16;
  private picks = new Map<number, PredictionBucket>();
  private predictionCounts = [40, 35, 25];
  private leaderboard = seedRows.map((row) => ({ ...row }));
  private sentAt: number[] = [];
  private chatRateLimitUntil = 0;
  private chatCount = 0;
  private fixtureNumber = 1;
  private firstBattingIndex = 0;

  getSnapshot(): MatchSnapshot {
    return {
      ...this.snapshot,
      scoreboard: cloneScoreboard(this.snapshot.scoreboard),
      batters: this.snapshot.batters.map((batter) => ({ ...batter })),
      bowler: { ...this.snapshot.bowler },
      battingCard: this.snapshot.battingCard.map((batter) => ({ ...batter })),
      bowlingCard: this.snapshot.bowlingCard.map((bowler) => ({ ...bowler })),
      fallOfWickets: this.snapshot.fallOfWickets.map((fall) => ({ ...fall })),
      history: this.snapshot.history.map((ball) => ({ ...ball, scoreboard: cloneScoreboard(ball.scoreboard) })),
    };
  }

  onEvent(handler: (events: MatchEvent | MatchEvent[]) => void): () => void {
    this.listeners.add(handler);
    return () => this.listeners.delete(handler);
  }

  async connect(_lastSeq: number): Promise<void> {
    this.emit({ type: "sim_status", seq: this.nextSeq(), state: this.connection });
    if (this.predictionOpen) {
      this.emit({ type: "prediction_open", seq: this.nextSeq(), over: this.predictionTarget, closesAt: Date.now() + this.lockWindowMs(), counts: [...this.predictionCounts] });
    }
    this.emit({ type: "leaderboard", seq: this.nextSeq(), rows: this.currentLeaderboard() });
    this.startClock();
  }

  async sendPrediction(bucket: PredictionBucket, _innings: number, _over: number): Promise<boolean> {
    if (!this.predictionOpen) return false;
    this.picks.set(this.predictionTarget, bucket);
    const bucketIndex = ["0-5", "6-10", "11+"].indexOf(bucket);
    if (bucketIndex >= 0) this.predictionCounts[bucketIndex] = (this.predictionCounts[bucketIndex] ?? 0) + 1;
    this.emit({ type: "prediction_counts", seq: this.nextSeq(), counts: [...this.predictionCounts] });
    this.emit({ type: "leaderboard", seq: this.nextSeq(), rows: this.currentLeaderboard() });
    return true;
  }

  async sendChat(text: string): Promise<"sent" | "rate_limited" | "blocked" | "login_required"> {
    const trimmed = text.trim();
    if (!trimmed) return "blocked";
    if (/\b(?:idiot|stupid|moron|shut up|hate you|loser)\b/i.test(trimmed)) return "blocked";
    const now = Date.now();
    this.sentAt = this.sentAt.filter((sent) => now - sent < 10000);
    if (this.sentAt.length >= 5) {
      this.chatRateLimitUntil = (this.sentAt[0] ?? now) + 10000;
      return "rate_limited";
    }
    this.sentAt.push(now);
    this.chatCount += 1;
    const message: ChatMessage = {
      id: `fan-${this.chatCount}`,
      name: "You",
      initials: "YO",
      tone: 5,
      text: trimmed,
      at: now,
      mine: true,
    };
    this.emit({ type: "chat", seq: this.nextSeq(), message });
    return "sent";
  }

  getChatRateLimitUntil(): number {
    return this.chatRateLimitUntil;
  }

  async authenticate(email: string, _password: string, name?: string): Promise<AuthResponse> {
    const user: AuthUser = {
      id: email.toLowerCase(),
      email: email.toLowerCase(),
      name: name ?? email.split("@")[0] ?? "Fan",
      role: "fan",
    };
    return { token: "mock-token", user };
  }

  async signInDemo(): Promise<AuthResponse> {
    return { token: "mock-token", user: { id: "demo", email: "demo@example.test", name: "Demo Fan", role: "fan" } };
  }

  getCurrentUser(): AuthUser | null {
    return null;
  }

  async ask(question: string): Promise<AskAnswer> {
    const q = question.toLowerCase();
    const scoreboard = this.snapshot.scoreboard;
    const source = `Based on balls 1 to ${this.sequence}`;
    if (/who will win|who is going to win|predict the winner|winner/.test(q)) {
      return { answer: "I can help with match facts, but I can’t call the winner. Cricket has its surprises!", source, refused: true };
    }
    if (/top scorer|most runs|highest score/.test(q)) {
      const top = [...this.snapshot.battingCard].sort((a, b) => b.runs - a.runs)[0];
      return { answer: top ? `${top.name} is the top scorer right now with ${top.runs} from ${top.balls} balls.` : "No batter has faced a ball yet.", source, refused: false };
    }
    if (/run rate|scoring rate/.test(q)) {
      return { answer: `${scoreboard.battingTeam.short} are scoring at ${scoreboard.runRate.toFixed(2)} runs per over.`, source, refused: false };
    }
    if (/six|maximum/.test(q)) {
      const sixes = this.snapshot.battingCard.reduce((sum, batter) => sum + batter.sixes, 0);
      return { answer: `${scoreboard.battingTeam.name} have hit ${sixes} six${sixes === 1 ? "" : "es"} so far.`, source, refused: false };
    }
    if (/score|how many runs|wicket|overs|target/.test(q)) {
      const target = scoreboard.target === null ? "" : `, chasing ${scoreboard.target}`;
      return { answer: `${scoreboard.battingTeam.name} are ${scoreboard.runs}/${scoreboard.wickets} after ${Math.floor(scoreboard.legalBalls / 6)}.${scoreboard.legalBalls % 6} overs${target}.`, source, refused: false };
    }
    return { answer: "I can answer questions about the score, top scorer, run rate or sixes in this match.", source, refused: true };
  }

  simulateDisconnect(): void {
    if (this.connection !== "live") return;
    this.stopClock();
    this.connection = "reconnecting";
    this.emit({ type: "sim_status", seq: this.nextSeq(), state: "reconnecting" });
    this.reconnectTimer = setTimeout(() => {
      this.connection = "catching-up";
      const missedBalls = 7;
      this.emit({ type: "sim_status", seq: this.nextSeq(), state: "catching-up", missedBalls });
      const replay: MatchEvent[] = [];
      for (let index = 0; index < missedBalls; index += 1) replay.push(...this.makeBallEvents(true));
      this.emit(replay);
      this.reconnectTimer = setTimeout(() => {
        this.connection = "live";
        this.emit({ type: "sim_status", seq: this.nextSeq(), state: "live" });
        this.startClock();
      }, 650);
    }, 1400);
  }

  private nextSeq(): number {
    this.sequence += 1;
    return this.sequence;
  }

  private emit(events: MatchEvent | MatchEvent[]): void {
    for (const listener of this.listeners) listener(events);
  }

  private startClock(): void {
    if (this.interval !== null) return;
    this.interval = setInterval(() => {
      this.emit(this.makeBallEvents());
    }, 2500);
  }

  private lockWindowMs(): number {
    const legalBallsLeft = 6 - (this.snapshot.scoreboard.legalBalls % 6);
    return Math.max(7000, legalBallsLeft * 2500 + 1000);
  }

  private stopClock(): void {
    if (this.interval !== null) clearInterval(this.interval);
    this.interval = null;
  }

  private getBowlerName(): string {
    const index = Math.floor(this.deliveryCount / 12) % bowlerNames.length;
    return bowlerNames[index] ?? "Kabir Khan";
  }

  private makeBallEvents(includeCommentary = false): MatchEvent[] {
    const scoreboard = this.snapshot.scoreboard;
    const output: MatchEvent[] = [];
    if (scoreboard.legalBalls % 6 === 0) {
      const currentOver = Math.floor(scoreboard.legalBalls / 6) + 1;
      if (this.predictionOpen && this.predictionTarget === currentOver) {
        this.predictionOpen = false;
        output.push({ type: "prediction_locked", seq: this.nextSeq(), over: currentOver });
      }
      if (currentOver < 20 && (!this.predictionOpen || this.predictionTarget !== currentOver + 1)) {
        this.predictionOpen = true;
        this.predictionTarget = currentOver + 1;
        output.push({ type: "prediction_open", seq: this.nextSeq(), over: this.predictionTarget, closesAt: Date.now() + 18000, counts: [...this.predictionCounts] });
      }
    }

    const action = actions[this.deliveryCount % actions.length] ?? "single";
    this.deliveryCount += 1;
    let runsBat = 0;
    let extraType: ExtraType = "none";
    let extraRuns = 0;
    let legal = true;
    let wicket = false;
    let dismissal: string | undefined;

    if (action === "single") runsBat = 1;
    if (action === "two") runsBat = 2;
    if (action === "three") runsBat = 3;
    if (action === "four") runsBat = 4;
    if (action === "six") runsBat = 6;
    if (action === "wide") { extraType = "wide"; extraRuns = 1; legal = false; }
    if (action === "no-ball") { extraType = "no-ball"; extraRuns = 1; legal = false; }
    if (action === "bye") { extraType = "bye"; extraRuns = 1; }
    if (action === "leg-bye") { extraType = "leg-bye"; extraRuns = 1; }
    if (action === "wicket" && scoreboard.wickets < 9) { wicket = true; dismissal = "taken at deep mid-wicket"; }

    const batter = this.snapshot.batters.find((item) => item.striker) ?? this.snapshot.batters[0];
    const bowlerName = this.getBowlerName();
    const updatedScoreboard = applyDelivery(scoreboard, { runsBat, extraType, extraRuns, legal, wicket });
    const ballNumber = (scoreboard.legalBalls % 6) + 1;
    const overNumber = Math.floor(scoreboard.legalBalls / 6) + 1;
    const delivery: BallEvent = {
      type: "ball",
      seq: this.nextSeq(),
      innings: scoreboard.innings,
      over: overNumber,
      ballInOver: ballNumber,
      legal,
      batter: batter?.name ?? "Sanjay Iyer",
      bowler: bowlerName,
      runsBat,
      extraType,
      extraRuns,
      wicket,
      kind: getBallKind({ runsBat, extraType, extraRuns, legal, wicket }),
      scoreboard: updatedScoreboard,
      ...(dismissal ? { dismissal } : {}),
    };
    const commentaryText = formatCommentary(delivery);
    output.push(delivery);
    const commentaryEvent: MatchEvent = { type: "commentary", seq: this.nextSeq(), ballSeq: delivery.seq, text: commentaryText, source: "mock AI" };
    if (includeCommentary) output.push(commentaryEvent);
    else setTimeout(() => this.emit(commentaryEvent), 280);

    this.updateBattingAndBowling(delivery, batter, bowlerName);
    delivery.batterStats = this.snapshot.batters.map((item) => ({ ...item }));
    delivery.bowlerStats = { ...this.snapshot.bowler };
    delivery.scorecardBatters = this.snapshot.battingCard.map((item) => ({ ...item }));
    delivery.scorecardBowlers = this.snapshot.bowlingCard.map((item) => ({ ...item }));
    if (wicket) {
      this.snapshot = {
        ...this.snapshot,
        fallOfWickets: [...this.snapshot.fallOfWickets, {
          wicket: updatedScoreboard.wickets,
          batter: delivery.batter,
          runs: updatedScoreboard.runs,
          overs: `${Math.floor(updatedScoreboard.legalBalls / 6)}.${updatedScoreboard.legalBalls % 6}`,
        }],
      };
    }
    delivery.fallOfWickets = this.snapshot.fallOfWickets.map((fall) => ({ ...fall }));
    this.snapshot = { ...this.snapshot, scoreboard: updatedScoreboard, history: [...this.snapshot.history.slice(-11), delivery] };
    this.overRuns += runsBat + extraRuns;
    if (wicket) this.overWickets += 1;

    const ended = updatedScoreboard.legalBalls >= 120 || updatedScoreboard.wickets >= 10 || (updatedScoreboard.target !== null && updatedScoreboard.runs >= updatedScoreboard.target);
    if (updatedScoreboard.legalBalls > 0 && updatedScoreboard.legalBalls % 6 === 0) {
      output.push({ type: "over_end", seq: this.nextSeq(), innings: updatedScoreboard.innings, over: overNumber, runs: this.overRuns, wickets: this.overWickets });
      if (this.picks.has(overNumber)) {
        const bucket = this.picks.get(overNumber);
        const points = scorePrediction(bucket ?? "", this.overRuns);
        if (points > 0) this.leaderboard = this.leaderboard.map((row) => row.id === "you" ? { ...row, points: row.points + points } : row);
        output.push({ type: "prediction_result", seq: this.nextSeq(), over: overNumber, actualRuns: this.overRuns, points });
        output.push({ type: "leaderboard", seq: this.nextSeq(), rows: this.currentLeaderboard() });
        this.picks.delete(overNumber);
      }
      this.overRuns = 0;
      this.overWickets = 0;
    }

    if (this.deliveryCount % 8 === 0) {
      const reaction = reactions[(this.deliveryCount / 8 - 1) % reactions.length] ?? reactions[0]!;
      output.push({
        type: "chat", seq: this.nextSeq(), message: {
          id: `crowd-${this.deliveryCount}`, name: reaction.name, initials: reaction.initials, tone: reaction.tone,
          text: reaction.text, at: Date.now(), mine: false,
        },
      });
    }
    if (ended) output.push(...this.endInnings(updatedScoreboard));
    return output;
  }

  private updateBattingAndBowling(ball: BallEvent, currentBatter: Batter | undefined, bowlerName: string): void {
    if (!currentBatter) return;
    const runsForStrike = ball.runsBat + (ball.extraType === "bye" || ball.extraType === "leg-bye" ? ball.extraRuns : 0);
    const oddRuns = runsForStrike % 2 === 1;
    const batters = this.snapshot.batters.map((item) => {
      if (item.name !== currentBatter.name) return { ...item, striker: !ball.wicket && !item.out && oddRuns };
      return {
        ...item,
        runs: item.runs + ball.runsBat,
        balls: item.balls + (ball.legal ? 1 : 0),
        fours: item.fours + (ball.runsBat === 4 ? 1 : 0),
        sixes: item.sixes + (ball.runsBat === 6 ? 1 : 0),
        out: ball.wicket,
        striker: !ball.wicket && !oddRuns,
      };
    });
    if (ball.wicket && this.nextBatterIndex < 11) {
      const replaceIndex = batters.findIndex((item) => item.name === currentBatter.name);
      const name = batterNames[this.firstBattingIndex]?.[this.nextBatterIndex] ?? `Batter ${this.nextBatterIndex + 1}`;
      this.nextBatterIndex += 1;
      if (replaceIndex >= 0) {
        const next = newBatter(name, !oddRuns);
        const otherIndex = replaceIndex === 0 ? 1 : 0;
        const otherBatter = batters[otherIndex];
        if (otherBatter) batters[otherIndex] = { ...otherBatter, striker: oddRuns };
        batters[replaceIndex] = next;
      }
    }

    for (const updatedBatter of batters) {
      const existing = this.battingBook.findIndex((item) => item.name === updatedBatter.name);
      if (existing < 0) this.battingBook = [...this.battingBook, { ...updatedBatter }];
      else this.battingBook[existing] = { ...updatedBatter };
    }

    const conceded = ball.extraType === "bye" || ball.extraType === "leg-bye" ? ball.runsBat : ball.runsBat + ball.extraRuns;
    const previousBowler = this.bowlingBook.find((item) => item.name === bowlerName);
    const legalBalls = (previousBowler?.legalBalls ?? 0) + (ball.legal ? 1 : 0);
    const currentBowler: Bowler = {
      name: bowlerName,
      legalBalls,
      overs: Number(`${Math.floor(legalBalls / 6)}.${legalBalls % 6}`),
      maidens: previousBowler?.maidens ?? 0,
      runs: (previousBowler?.runs ?? 0) + conceded,
      wickets: (previousBowler?.wickets ?? 0) + (ball.wicket && ball.dismissal !== "run out" ? 1 : 0),
    };
    const existingBowler = this.bowlingBook.findIndex((item) => item.name === bowlerName);
    if (existingBowler < 0) this.bowlingBook = [...this.bowlingBook, currentBowler];
    else this.bowlingBook[existingBowler] = currentBowler;
    this.snapshot = { ...this.snapshot, batters, bowler: currentBowler, battingCard: this.battingBook.map((item) => ({ ...item })), bowlingCard: this.bowlingBook.map((item) => ({ ...item })) };
  }

  private endInnings(scoreboard: Scoreboard): MatchEvent[] {
    const innings = scoreboard.innings;
    this.inningsRuns[innings - 1] = scoreboard.runs;
    let result = innings === 1 ? `${scoreboard.battingTeam.name} finish on ${scoreboard.runs}/${scoreboard.wickets}.` : `${scoreboard.battingTeam.name} finish on ${scoreboard.runs}/${scoreboard.wickets}.`;
    if (innings === 2) {
      const target = scoreboard.target ?? 0;
      result = scoreboard.runs >= target ? `${scoreboard.battingTeam.name} win the final!` : `${scoreboard.bowlingTeam.name} win the final!`;
    }
    const event: MatchEvent = {
      type: "innings_end", seq: this.nextSeq(), innings, scoreboard: cloneScoreboard(scoreboard),
      highlights: [`${scoreboard.battingTeam.short}: ${scoreboard.runs}/${scoreboard.wickets}`, `${Math.floor(scoreboard.legalBalls / 6)}.0 overs completed`, innings === 1 ? "The chase is about to begin." : result], result,
    };
    if (this.nextInningsTimer !== null) clearTimeout(this.nextInningsTimer);
    this.nextInningsTimer = setTimeout(() => {
      if (innings === 1) this.beginSecondInnings();
      else this.resetFixture();
    }, 2800);
    return [event];
  }

  private freshScoreboard(innings: 1 | 2, battingIndex: number, target: number | null): Scoreboard {
    const batting = teams[battingIndex] ?? teams[0]!;
    const bowling = teams[1 - battingIndex] ?? teams[1]!;
    return {
      fixture: `Harbour Lights T20 · ${this.fixtureNumber === 1 ? "Final" : "Night Match"}`,
      innings, battingTeam: batting, bowlingTeam: bowling, runs: 0, wickets: 0, legalBalls: 0,
      runRate: 0, target, requiredRate: target === null ? null : getRequiredRate(0, 0, target), lastOverRuns: null,
    };
  }

  private beginSecondInnings(): void {
    const target = (this.inningsRuns[0] ?? 0) + 1;
    this.snapshot = {
      ...this.snapshot,
      scoreboard: this.freshScoreboard(2, 1 - this.firstBattingIndex, target),
      batters: [newBatter(batterNames[1 - this.firstBattingIndex]?.[0] ?? "Ayaan Mehta", true), newBatter(batterNames[1 - this.firstBattingIndex]?.[1] ?? "Rehan Kapoor", false)],
      bowler: { name: "Kabir Khan", overs: 0, legalBalls: 0, maidens: 0, runs: 0, wickets: 0 },
      battingCard: [],
      bowlingCard: [],
      fallOfWickets: [],
      history: [],
    };
    this.battingBook = [];
    this.bowlingBook = [];
    this.deliveryCount = 0;
    this.overRuns = 0;
    this.overWickets = 0;
    this.nextBatterIndex = 2;
    this.predictionOpen = true;
    this.predictionTarget = 2;
    this.emit({ type: "match_reset", seq: this.nextSeq(), scoreboard: cloneScoreboard(this.snapshot.scoreboard) });
    this.emit({ type: "prediction_open", seq: this.nextSeq(), over: 2, closesAt: Date.now() + 18000, counts: [...this.predictionCounts] });
  }

  private resetFixture(): void {
    this.fixtureNumber += 1;
    this.firstBattingIndex = 1 - this.firstBattingIndex;
    this.inningsRuns = [];
    this.deliveryCount = 0;
    this.snapshot = {
      ...this.snapshot,
      scoreboard: this.freshScoreboard(1, this.firstBattingIndex, null),
      batters: [newBatter(batterNames[this.firstBattingIndex]?.[0] ?? "Sanjay Iyer", true), newBatter(batterNames[this.firstBattingIndex]?.[1] ?? "Arjun Rao", false)],
      bowler: { name: "Kabir Khan", overs: 0, legalBalls: 0, maidens: 0, runs: 0, wickets: 0 },
      battingCard: [],
      bowlingCard: [],
      fallOfWickets: [],
      history: [],
    };
    this.battingBook = [];
    this.bowlingBook = [];
    this.predictionOpen = true;
    this.predictionTarget = 2;
    this.overRuns = 0;
    this.overWickets = 0;
    this.emit({ type: "match_reset", seq: this.nextSeq(), scoreboard: cloneScoreboard(this.snapshot.scoreboard) });
    this.emit({ type: "prediction_open", seq: this.nextSeq(), over: 2, closesAt: Date.now() + 18000, counts: [...this.predictionCounts] });
  }

  private currentLeaderboard(): LeaderboardRow[] {
    const ranked = this.leaderboard
      .map((row) => ({ ...row }))
      .sort((a, b) => b.points - a.points)
      .map((row, index) => ({ ...row, previousRank: row.rank, rank: index + 1 }));
    this.leaderboard = ranked.map((row) => ({ ...row }));
    return ranked;
  }
}

export const matchTransport: MatchTransport = new MockTransport();
