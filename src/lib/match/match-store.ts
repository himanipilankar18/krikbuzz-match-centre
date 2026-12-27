import { create } from "zustand";
import { apiMatchTransport } from "./api-transport";
import { matchTransport as mockTransport } from "./mock-transport";
import {
  getSavedWicketAlertsEnabled,
  notifyWicket,
  requestWicketAlertsPermission,
  setSavedWicketAlertsEnabled,
} from "./notifications";
import type {
  AskAnswer,
  AuthUser,
  BallEvent,
  Batter,
  Bowler,
  ChatMessage,
  ConnectionState,
  FallOfWicket,
  LeaderboardRow,
  MatchEvent,
  MatchTransport,
  PredictionBucket,
  Scoreboard,
} from "./types";

const matchTransport: MatchTransport = import.meta.env["VITE_MATCH_TRANSPORT"] === "mock" ? mockTransport : apiMatchTransport;
export type MatchTab = "live" | "scorecard" | "predict" | "chat" | "ask";

export interface PredictionState {
  open: boolean;
  targetOver: number;
  closesAt: number;
  selected: PredictionBucket | null;
  counts: number[];
}

export interface MatchStore {
  scoreboard: Scoreboard;
  batters: Batter[];
  bowler: Bowler;
  battingCard: Batter[];
  bowlingCard: Bowler[];
  fallOfWickets: FallOfWicket[];
  feed: BallEvent[];
  leaderboard: LeaderboardRow[];
  chat: ChatMessage[];
  prediction: PredictionState;
  lockedPrediction: { over: number; bucket: PredictionBucket } | null;
  lastPredictionResult: { over: number; bucket: PredictionBucket | null; points: number; actualRuns: number } | null;
  overBallKinds: BallEvent[];
  overSummary: { over: number; runs: number; wickets: number } | null;
  connection: ConnectionState;
  missedBalls: number;
  activeTab: MatchTab;
  loginOpen: boolean;
  demoSignedIn: boolean;
  currentUser: AuthUser | null;
  authError: string | null;
  authLoading: boolean;
  chatError: string | null;
  predictionError: string | null;
  unreadChat: number;
  loading: boolean;
  offline: boolean;
  rateLimitUntil: number | null;
  blockedNotice: boolean;
  moment: { kind: string; text: string; id: number } | null;
  latestInnings: { result: string; highlights: string[] } | null;
  matchSummary: { summary: string; bullets: string[]; seq: number; source: "ai" | "template" } | null;
  wicketAlerts: boolean;
  epoch: string | null;
  lastSeq: number;
  started: boolean;
  error: string | null;
  start: () => void;
  setActiveTab: (tab: MatchTab) => void;
  openLogin: () => void;
  closeLogin: () => void;
  signInDemo: () => void;
  signOut: () => void;
  simulateBall: () => Promise<void>;
  authenticate: (email: string, password: string, name?: string) => Promise<void>;
  choosePrediction: (bucket: PredictionBucket) => Promise<void>;
  sendChat: (text: string) => Promise<"sent" | "rate_limited" | "blocked" | "login_required">;
  ask: (question: string) => Promise<AskAnswer>;
  simulateDisconnect: () => void;
  setOffline: (value: boolean) => void;
  retry: () => void;
  markChatRead: () => void;
  clearMoment: (id: number) => void;
  dismissInningsSummary: () => void;
  toggleWicketAlerts: () => Promise<NotificationPermission | "unsupported">;
}

const snapshot = matchTransport.getSnapshot();
const initialChats: ChatMessage[] = matchTransport.eventSequenceMode === "events" ? [
  { id: "hello-1", name: "Riya Nair", initials: "RN", tone: 1, text: "This one’s going right down to the wire!", at: Date.now() - 76000, mine: false },
  { id: "hello-2", name: "Ayaan Shah", initials: "AS", tone: 2, text: "That run rate is climbing fast 👀", at: Date.now() - 39000, mine: false },
] : [];
let unsubscribe: (() => void) | null = null;
let pendingEvents = new Map<number, MatchEvent>();
let momentId = 0;

function applyEvent(state: MatchStore, event: MatchEvent): Partial<MatchStore> {
  switch (event.type) {
    case "ball": {
      const feed = [...state.feed.filter((item) => item.seq !== event.seq), event].slice(-30);
      let moment: MatchStore["moment"] = state.moment;
      if (event.kind === "four") moment = { kind: "four", text: "FOUR · Nice one!", id: ++momentId };
      if (event.kind === "six") moment = { kind: "six", text: "Chakka! SIX", id: ++momentId };
      if (event.wicket) moment = { kind: "wicket", text: `Wicket! ${event.batter} gone for ${state.batters.find((batter) => batter.name === event.batter)?.runs ?? 0}`, id: ++momentId };
      if (event.kind === "wide" || event.kind === "no-ball") moment = { kind: "extra", text: "+1 EXTRA", id: ++momentId };
      const overBallKinds = event.ballInOver === 1 ? [event] : [...state.overBallKinds, event].slice(-6);
      return {
        scoreboard: event.scoreboard, feed,
        ...(event.batterStats ? { batters: event.batterStats } : {}),
        ...(event.bowlerStats ? { bowler: event.bowlerStats } : {}),
        ...(event.scorecardBatters ? { battingCard: event.scorecardBatters } : {}),
        ...(event.scorecardBowlers ? { bowlingCard: event.scorecardBowlers } : {}),
        ...(event.fallOfWickets ? { fallOfWickets: event.fallOfWickets } : {}),
        overBallKinds, moment,
      };
    }
    case "commentary": {
      return {
        feed: state.feed.map((ball) => ball.seq === event.ballSeq ? { ...ball, commentary: event.text, source: event.source } : ball),
      };
    }
    case "over_end":
      return { overSummary: { over: event.over, runs: event.runs, wickets: event.wickets } };
    case "innings_end":
      return { latestInnings: { result: event.result, highlights: event.highlights }, scoreboard: event.scoreboard };
    case "prediction_open":
      return {
        prediction: {
          open: true,
          targetOver: event.over,
          closesAt: event.closesAt,
          selected: null,
          counts: event.counts ? [...event.counts] : state.prediction.counts,
        },
      };
    case "prediction_locked": {
      const bucket = state.prediction.targetOver === event.over ? state.prediction.selected : null;
      return {
        prediction: { ...state.prediction, open: false, ...(bucket ? { selected: bucket } : {}) },
        lockedPrediction: bucket ? { over: event.over, bucket } : state.lockedPrediction,
      };
    }
    case "prediction_counts":
      return { prediction: { ...state.prediction, counts: [...event.counts] } };
    case "prediction_result": {
      const bucket = state.lockedPrediction?.over === event.over ? state.lockedPrediction.bucket : event.bucket ?? null;
      return {
        lastPredictionResult: { over: event.over, bucket, points: bucket ? event.points : 0, actualRuns: event.actualRuns },
        lockedPrediction: null,
      };
    }
    case "leaderboard":
      return { leaderboard: event.rows.map((row) => ({ ...row })) };
    case "chat":
      return {
        chat: [...state.chat, event.message].slice(-60),
        unreadChat: event.message.mine || state.activeTab === "chat" ? state.unreadChat : state.unreadChat + 1,
      };
    case "sim_status": {
      const epochChanged = Boolean(event.epoch && state.epoch && event.epoch !== state.epoch);
      const seqRewound = event.seq < state.lastSeq;
      if (epochChanged || seqRewound) {
        pendingEvents.clear();
        return {
          epoch: event.epoch ?? state.epoch,
          lastSeq: 0,
          feed: [],
          overBallKinds: [],
          overSummary: null,
          connection: event.state,
          missedBalls: event.missedBalls ?? 0,
          ...(event.state === "live" ? { error: null } : {}),
        };
      }
      return {
        ...(event.epoch ? { epoch: event.epoch } : {}),
        connection: event.state,
        missedBalls: event.missedBalls ?? 0,
        ...(event.state === "live" ? { error: null } : {}),
      };
    }
    case "match_summary":
      return { matchSummary: { summary: event.summary, bullets: event.bullets, seq: event.seq, source: event.source } };
    case "match_reset":
      return {
        scoreboard: event.scoreboard,
        batters: [],
        battingCard: [],
        bowlingCard: [],
        fallOfWickets: [],
        bowler: { name: "Kabir Khan", overs: 0, legalBalls: 0, maidens: 0, runs: 0, wickets: 0 },
        feed: [],
        overBallKinds: [],
        overSummary: null,
        lastPredictionResult: null,
        lockedPrediction: null,
      };
  }
}

export const useMatchStore = create<MatchStore>((set, get) => {
  const initial: MatchStore = {
    scoreboard: snapshot.scoreboard,
    batters: snapshot.batters,
    bowler: snapshot.bowler,
    battingCard: snapshot.battingCard,
    bowlingCard: snapshot.bowlingCard,
    fallOfWickets: snapshot.fallOfWickets,
    feed: snapshot.history,
    leaderboard: [],
    chat: initialChats,
    prediction: { open: false, targetOver: 1, closesAt: 0, selected: null, counts: [0, 0, 0] },
    lockedPrediction: null,
    lastPredictionResult: null,
    overBallKinds: snapshot.history,
    overSummary: null,
    connection: "live",
    missedBalls: 0,
    activeTab: "live",
    loginOpen: false,
    demoSignedIn: false,
    currentUser: null,
    authError: null,
    authLoading: false,
    chatError: null,
    predictionError: null,
    unreadChat: 0,
    loading: true,
    offline: false,
    rateLimitUntil: null,
    blockedNotice: false,
    moment: null,
    latestInnings: null,
    matchSummary: null,
    wicketAlerts: getSavedWicketAlertsEnabled(),
    epoch: null,
    lastSeq: snapshot.seq,
    started: false,
    error: null,
    start: () => {
      if (get().started) return;
      const user = matchTransport.getCurrentUser();
      set({ started: true, loading: true, error: null, currentUser: user, demoSignedIn: user !== null });
      const onEvents = (incoming: MatchEvent | MatchEvent[]) => {
        const events = Array.isArray(incoming) ? incoming : [incoming];
        if (matchTransport.eventSequenceMode === "balls") {
          for (const event of events) {
            if (event.type !== "ball") {
              set((state) => ({ ...state, ...applyEvent(state, event) }));
              continue;
            }
            pendingEvents.set(event.seq, event);
          }
        } else {
          for (const event of events) pendingEvents.set(event.seq, event);
        }
        const ready: MatchEvent[] = [];
        let nextSeq = get().lastSeq + 1;
        if (matchTransport.eventSequenceMode === "balls" && get().lastSeq === 0 && pendingEvents.size > 0 && !pendingEvents.has(nextSeq)) {
          nextSeq = Math.min(...pendingEvents.keys());
        }
        while (pendingEvents.has(nextSeq)) {
          const event = pendingEvents.get(nextSeq);
          pendingEvents.delete(nextSeq);
          if (event) ready.push(event);
          nextSeq += 1;
        }
        if (ready.length === 0) return;
        set((state) => {
          let updated: MatchStore = state;
          for (const event of ready) {
            updated = { ...updated, ...applyEvent(updated, event), lastSeq: event.seq };
            if (event.type === "ball" && event.wicket && updated.wicketAlerts && updated.connection === "live") {
              void notifyWicket(event);
            }
          }
          return updated;
        });
      };
      unsubscribe = matchTransport.onEvent(onEvents);
      void matchTransport.connect(get().lastSeq).catch(() => set({ error: "The match feed paused. Try again." }));
      window.setTimeout(() => set({ loading: false }), 600);
    },
    setActiveTab: (tab) => {
      set({ activeTab: tab, ...(tab === "chat" ? { unreadChat: 0 } : {}) });
    },
    openLogin: () => set({ loginOpen: true }),
    closeLogin: () => set({ loginOpen: false }),
    signInDemo: () => {
      set({ authLoading: true, authError: null });
      void matchTransport.signInDemo().then(({ user }) => {
        set({ currentUser: user, demoSignedIn: true, loginOpen: false, authLoading: false });
      }).catch((error: unknown) => {
        set({ authError: error instanceof Error ? error.message : "Could not start a demo session.", authLoading: false });
      });
    },
    signOut: () => {
      matchTransport.signOut?.();
      set({ currentUser: null, demoSignedIn: false, authError: null });
    },
    simulateBall: async () => {
      await matchTransport.simulateBall?.();
    },
    authenticate: async (email, password, name) => {
      set({ authLoading: true, authError: null });
      try {
        const { user } = await matchTransport.authenticate(email, password, name);
        set({ currentUser: user, demoSignedIn: true, loginOpen: false, authLoading: false });
      } catch (error) {
        set({ authError: error instanceof Error ? error.message : "Could not sign you in.", authLoading: false });
      }
    },
    choosePrediction: async (bucket) => {
      if (!get().demoSignedIn) {
        set({ loginOpen: true });
        return;
      }
      if (!get().prediction.open) return;
      try {
        const accepted = await matchTransport.sendPrediction(bucket, get().scoreboard.innings, get().prediction.targetOver);
        if (accepted) set((state) => ({ predictionError: null, prediction: { ...state.prediction, selected: bucket } }));
        else set({ loginOpen: true });
      } catch (error) {
        set({ predictionError: error instanceof Error ? error.message : "Could not save your prediction." });
      }
    },
    sendChat: async (text) => {
      if (!get().demoSignedIn) {
        set({ loginOpen: true });
        return "login_required";
      }
      let result: "sent" | "rate_limited" | "blocked" | "login_required";
      try {
        result = await matchTransport.sendChat(text);
      } catch (error) {
        set({ chatError: error instanceof Error ? error.message : "Could not send your message." });
        return "blocked";
      }
      if (result === "login_required") {
        set({ loginOpen: true });
        return result;
      }
      if (result === "blocked") set({ blockedNotice: true });
      if (result === "rate_limited") set({ rateLimitUntil: matchTransport.getChatRateLimitUntil() });
      if (result === "sent") set({ blockedNotice: false, rateLimitUntil: null, chatError: null });
      return result;
    },
    ask: (question) => matchTransport.ask(question),
    simulateDisconnect: () => matchTransport.simulateDisconnect(),
    setOffline: (offline) => set({ offline }),
    retry: () => {
      set({ error: null });
      void matchTransport.connect(get().lastSeq).catch(() => set({ error: "The match feed paused. Try again." }));
    },
    markChatRead: () => set({ unreadChat: 0 }),
    clearMoment: (id) => { if (get().moment?.id === id) set({ moment: null }); },
    dismissInningsSummary: () => set({ latestInnings: null }),
    toggleWicketAlerts: async () => {
      if (get().wicketAlerts) {
        setSavedWicketAlertsEnabled(false);
        set({ wicketAlerts: false });
        return "granted";
      }
      const permission = await requestWicketAlertsPermission();
      set({ wicketAlerts: permission === "granted" });
      return permission;
    },
  };
  return initial;
});

export function stopMatchEvents(): void {
  unsubscribe?.();
  unsubscribe = null;
  pendingEvents = new Map<number, MatchEvent>();
}

export async function askMatch(question: string): Promise<AskAnswer> {
  return matchTransport.ask(question);
}
