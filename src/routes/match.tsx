import { Component, lazy, Suspense, useEffect, useRef, useState, type ErrorInfo, type FormEvent, type ReactNode } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  CircleHelp,
  ClipboardList,
  Flame,
  LockKeyhole,
  LogOut,
  MessageCircle,
  Radio,
  Sparkles,
  Target,
  X,
} from "lucide-react";
import { ChatScreen } from "@/components/krikbuzz/ChatScreen";
import { LiveScreen } from "@/components/krikbuzz/LiveScreen";
import { PredictScreen } from "@/components/krikbuzz/PredictScreen";
import { ScorecardScreen } from "@/components/krikbuzz/ScorecardScreen";
import { ActionButton, Pill } from "@/components/krikbuzz/ui";
import { formatOvers } from "@/lib/match/scoring";
import { strings } from "@/lib/match/strings";
import { useMatchStore } from "@/lib/match/match-store";
import type { MatchTab } from "@/lib/match/match-store";

const AskScreen = lazy(() => import("@/components/krikbuzz/AskScreen").then((module) => ({ default: module.AskScreen })));
const Particles = lazy(() => import("@/components/krikbuzz/Particles").then((module) => ({ default: module.Particles })));

const validTabs = new Set<MatchTab>(["live", "scorecard", "predict", "chat", "ask"]);

export const Route = createFileRoute("/match")({
  validateSearch: (search: Record<string, unknown>): { tab?: MatchTab } => {
    const rawTab = search["tab"];
    const tab = typeof rawTab === "string" && validTabs.has(rawTab as MatchTab)
      ? (rawTab as MatchTab)
      : undefined;
    return tab ? { tab } : {};
  },
  component: MatchPage,
  head: () => ({
    meta: [
      { title: "Live Match Centre · Krikbuzz Live" },
      { name: "description", content: "Ball-by-ball live cricket scoreboard, predictions, fan chat, and AI match Q&A." },
    ],
  }),
});

const tabs: { id: MatchTab; label: string; icon: typeof Radio }[] = [
  { id: "live", label: "Live", icon: Radio },
  { id: "scorecard", label: "Scorecard", icon: ClipboardList },
  { id: "predict", label: "Predict", icon: Target },
  { id: "chat", label: "Chat", icon: MessageCircle },
  { id: "ask", label: "Ask", icon: CircleHelp },
];

type SideTab = "predict" | "chat" | "ask";

function userInitials(name?: string | null) {
  if (!name) return "FN";
  return name.split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase() || "FN";
}

class TabErrorBoundary extends Component<{ label: string; children: ReactNode }, { hasError: boolean }> {
  constructor(props: { label: string; children: ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`Tab "${this.props.label}" error:`, error, info);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="surface-card screen-error">
          <p>Could not render {this.props.label}.</p>
          <ActionButton variant="secondary" onClick={() => this.setState({ hasError: false })}>Retry</ActionButton>
        </div>
      );
    }
    return this.props.children;
  }
}

function MatchPage() {
  const { tab } = Route.useSearch();
  const start = useMatchStore((state) => state.start);
  const setOffline = useMatchStore((state) => state.setOffline);
  const setActiveTab = useMatchStore((state) => state.setActiveTab);
  const activeTab = useMatchStore((state) => state.activeTab);
  const scoreboard = useMatchStore((state) => state.scoreboard);
  const predictionOpen = useMatchStore((state) => state.prediction.open);
  const unreadChat = useMatchStore((state) => state.unreadChat);
  const connection = useMatchStore((state) => state.connection);
  const missedBalls = useMatchStore((state) => state.missedBalls);
  const error = useMatchStore((state) => state.error);
  const retry = useMatchStore((state) => state.retry);
  const loginOpen = useMatchStore((state) => state.loginOpen);
  const demoSignedIn = useMatchStore((state) => state.demoSignedIn);
  const currentUser = useMatchStore((state) => state.currentUser);
  const openLogin = useMatchStore((state) => state.openLogin);
  const closeLogin = useMatchStore((state) => state.closeLogin);
  const signInDemo = useMatchStore((state) => state.signInDemo);
  const signOut = useMatchStore((state) => state.signOut);
  const authenticate = useMatchStore((state) => state.authenticate);
  const authError = useMatchStore((state) => state.authError);
  const authLoading = useMatchStore((state) => state.authLoading);
  const moment = useMatchStore((state) => state.moment);
  const clearMoment = useMatchStore((state) => state.clearMoment);
  const [offline, setOfflineState] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [scoreAnnouncement, setScoreAnnouncement] = useState("");
  const [registering, setRegistering] = useState(false);
  const [sideTab, setSideTab] = useState<SideTab>("predict");
  const announcementTimer = useRef<number | null>(null);

  useEffect(() => {
    if (tab) {
      setActiveTab(tab);
      if (tab === "predict" || tab === "chat" || tab === "ask") setSideTab(tab);
    }
  }, [setActiveTab, tab]);

  useEffect(() => {
    start();
    const updateOffline = () => {
      const isOffline = !navigator.onLine;
      setOfflineState(isOffline);
      setOffline(isOffline);
    };
    const updateScroll = () => setScrolled(window.scrollY > 24);
    updateOffline();
    updateScroll();
    window.addEventListener("online", updateOffline);
    window.addEventListener("offline", updateOffline);
    window.addEventListener("scroll", updateScroll, { passive: true });
    return () => {
      window.removeEventListener("online", updateOffline);
      window.removeEventListener("offline", updateOffline);
      window.removeEventListener("scroll", updateScroll);
    };
  }, [setOffline, start]);

  useEffect(() => {
    if (announcementTimer.current !== null) window.clearTimeout(announcementTimer.current);
    setScoreAnnouncement(`${scoreboard.battingTeam.name}: ${scoreboard.runs} for ${scoreboard.wickets}, ${formatOvers(scoreboard.legalBalls)} overs`);
    announcementTimer.current = window.setTimeout(() => setScoreAnnouncement(""), 2200);
    return () => {
      if (announcementTimer.current !== null) window.clearTimeout(announcementTimer.current);
    };
  }, [scoreboard]);

  useEffect(() => {
    if (!moment) return;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!reduceMotion && (moment.kind === "four" || moment.kind === "six" || moment.kind === "wicket") && "vibrate" in navigator) {
      navigator.vibrate(moment.kind === "wicket" ? [65, 75, 65] : 45);
    }
    const timer = window.setTimeout(() => clearMoment(moment.id), 2400);
    return () => window.clearTimeout(timer);
  }, [clearMoment, moment]);

  useEffect(() => {
    if (!loginOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeLogin();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [closeLogin, loginOpen]);

  const connectionLabel = connection === "reconnecting"
    ? strings.reconnecting
    : connection === "catching-up"
      ? strings.catchingUp(missedBalls)
      : strings.live;

  const selectedScreen = () => {
    if (activeTab === "scorecard") return <ScorecardScreen onRetry={retry} />;
    if (activeTab === "predict") return <PredictScreen />;
    if (activeTab === "chat") return <ChatScreen />;
    if (activeTab === "ask") return <Suspense fallback={<div className="screen-loading">Opening match buddy…</div>}><AskScreen /></Suspense>;
    return <LiveScreen onPredict={() => setActiveTab("predict")} onRetry={retry} />;
  };

  const submitLogin = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "");
    const password = String(form.get("password") ?? "");
    const name = registering ? String(form.get("name") ?? "") : undefined;
    void authenticate(email, password, name);
  };

  return (
    <div className="app-shell">
      <a className="skip-link" href="#match-content">Skip to match content</a>
      <header className={`topbar ${scrolled ? "topbar-compact" : ""}`}>
        <div className="topbar-inner">
          <Link className="brand-lockup" to="/" aria-label="Krikbuzz Live home">
            <span className="brand-copy"><strong>KRIKBUZZ<span>LIVE</span></strong><small>THE MATCH, IN YOUR POCKET</small></span>
          </Link>
          <div className="mini-match" aria-label={`Current score ${scoreboard.battingTeam.short} ${scoreboard.runs} for ${scoreboard.wickets} after ${formatOvers(scoreboard.legalBalls)} overs`}>
            <span className="mini-team">{scoreboard.battingTeam.short}</span>
            <strong className="mini-score tabular-nums">{scoreboard.runs}<i>/</i>{scoreboard.wickets}</strong>
            <span className="mini-overs tabular-nums">{formatOvers(scoreboard.legalBalls)} ov</span>
            <span className="mini-divider" />
            <Pill tone={connection === "live" ? "live" : "amber"} className="connection-pill">
              {connection === "live" && <span className="live-dot" />}{connectionLabel}
            </Pill>
          </div>
          <nav className="desktop-topnav" aria-label="Main navigation">
            <Link to="/" className="topnav-back"><ArrowLeft size={14} />Home</Link>
            <button type="button" className={activeTab !== "scorecard" ? "topnav-active" : ""} onClick={() => setActiveTab("live")}>Live centre</button>
            <button type="button" className={activeTab === "scorecard" ? "topnav-active" : ""} onClick={() => setActiveTab("scorecard")}>Scorecard</button>
          </nav>
          <div className="topbar-actions">
            <Link className="status-link" to="/status"><span className="status-link-dot" />Status <ArrowUpRight size={13} /></Link>
            {demoSignedIn ? (
              <div className="topbar-user-group">
                <span className="fan-button fan-button-signed" title={currentUser?.email}>
                  <span className="fan-avatar">{userInitials(currentUser?.name)}</span>
                  <span>{currentUser?.name?.split(" ")[0] ?? "Fan"}</span>
                </span>
                <button className="signout-icon-btn" type="button" onClick={signOut} aria-label="Sign out" title="Sign out">
                  <LogOut size={14} />
                </button>
              </div>
            ) : (
              <button className="fan-button" type="button" onClick={openLogin}>
                <LockKeyhole size={14} /><span>Sign in</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {offline && <div className="offline-banner" role="status"><span className="offline-symbol">!</span>{strings.offline}</div>}
      {error && <div className="global-error" role="alert"><span>{error}</span><ActionButton variant="secondary" onClick={retry}>Try again</ActionButton></div>}

      <main id="match-content" className="app-main">
        <div className="match-intro">
          <div>
            <Link to="/" className="mobile-back-link"><ArrowLeft size={13} />Back to hub</Link>
            <p className="eyebrow"><span className="intro-live-dot" />THE LIVE MATCH CENTRE</p>
            <h1>{scoreboard.fixture}</h1>
            <p>Stay for every ball. Make every call.</p>
          </div>
          <div className="intro-side"><Pill tone="neutral">{scoreboard.innings === 1 ? "1ST INNINGS" : "2ND INNINGS"}</Pill><span>MM <i>vs</i> DD</span></div>
        </div>

        <section className="mobile-view" aria-label={`${tabs.find((tabItem) => tabItem.id === activeTab)?.label ?? "Live"} match screen`}>
          <TabErrorBoundary key={activeTab} label={tabs.find((tabItem) => tabItem.id === activeTab)?.label ?? "Live"}>
            {selectedScreen()}
          </TabErrorBoundary>
        </section>

        <section className="desktop-layout desktop-layout-clean" aria-label="Live match overview">
          <div className="desktop-column desktop-primary">
            <TabErrorBoundary key={activeTab === "scorecard" ? "scorecard" : "live"} label={activeTab === "scorecard" ? "Scorecard" : "Live"}>
              {activeTab === "scorecard" ? <ScorecardScreen onRetry={retry} /> : <LiveScreen onPredict={() => setSideTab("predict")} onRetry={retry} />}
            </TabErrorBoundary>
          </div>
          <div className="desktop-column desktop-sidepanel">
            <div className="side-switcher" role="tablist" aria-label="Fan stand panels">
              <button type="button" role="tab" aria-selected={sideTab === "predict"} className={sideTab === "predict" ? "side-tab side-tab-active" : "side-tab"} onClick={() => setSideTab("predict")}>
                <Target size={15} />
                <span>Predict</span>
                {predictionOpen && <span className="side-dot side-dot-predict" />}
              </button>
              <button type="button" role="tab" aria-selected={sideTab === "chat"} className={sideTab === "chat" ? "side-tab side-tab-active" : "side-tab"} onClick={() => { setSideTab("chat"); useMatchStore.getState().markChatRead(); }}>
                <MessageCircle size={15} />
                <span>Chat</span>
                {unreadChat > 0 && <span className="side-dot side-dot-chat" />}
              </button>
              <button type="button" role="tab" aria-selected={sideTab === "ask"} className={sideTab === "ask" ? "side-tab side-tab-active" : "side-tab"} onClick={() => setSideTab("ask")}>
                <CircleHelp size={15} />
                <span>Ask AI</span>
              </button>
            </div>
            <TabErrorBoundary key={sideTab} label={sideTab}>
              {sideTab === "predict" && <PredictScreen />}
              {sideTab === "chat" && <ChatScreen />}
              {sideTab === "ask" && <Suspense fallback={<div className="screen-loading">Opening match buddy…</div>}><AskScreen /></Suspense>}
            </TabErrorBoundary>
          </div>
        </section>
      </main>

      <nav className="mobile-tabs" aria-label="Match screens" role="tablist">
        {tabs.map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" role="tab" aria-selected={activeTab === id} aria-label={label} className={activeTab === id ? "mobile-tab mobile-tab-active" : "mobile-tab"} onClick={() => setActiveTab(id)}>
            <span className="tab-icon-wrap"><Icon size={20} strokeWidth={activeTab === id ? 2.4 : 1.8} />
              {id === "predict" && predictionOpen && <span className="tab-dot tab-dot-predict" aria-label="Prediction open" />}
              {id === "chat" && unreadChat > 0 && <span className="tab-dot tab-dot-chat" aria-label={`${unreadChat} unread chat messages`} />}
            </span><span>{label}</span>
          </button>
        ))}
      </nav>

      <div className="visually-hidden" aria-live="polite" aria-atomic="true">{scoreAnnouncement}</div>
      <div className="visually-hidden" aria-live="assertive" aria-atomic="true">{moment?.kind === "wicket" ? moment.text : ""}</div>
      {moment && <div className={`moment-toast moment-${moment.kind}`} role="status"><span className="moment-mark">{moment.kind === "wicket" ? "W" : moment.kind === "six" ? "6" : moment.kind === "four" ? "4" : "+1"}</span><span><b>{moment.text}</b><small>{moment.kind === "wicket" ? "THE CROWD GOES QUIET" : moment.kind === "six" ? "OUT OF THE PARK" : moment.kind === "four" ? "RACES TO THE ROPE" : "EXTRA DELIVERY"}</small></span></div>}
      {moment?.kind === "six" && <Suspense fallback={null}><Particles active /></Suspense>}
      {moment?.kind === "wicket" && <div className="wicket-edge-glow" aria-hidden="true" />}

      {loginOpen && <div className="sheet-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) closeLogin(); }}>
        <section className="login-sheet" role="dialog" aria-modal="true" aria-labelledby="login-title">
          <button className="sheet-close" type="button" onClick={closeLogin} aria-label="Close sign in"><X size={18} /></button>
          <div className="sheet-grab" aria-hidden="true" />
          <div className="login-mark"><Flame size={19} /></div>
          <p className="eyebrow">JOIN THE FAN STAND</p>
          <h2 id="login-title">Your match. Your call.</h2>
          <p className="login-copy">{registering ? "Create an account to lock predictions and join the fan chat." : "Sign in to lock predictions and send a cheer. Browsing stays open to everyone."}</p>
          <form className="login-form" onSubmit={submitLogin}>
            {registering && <><label htmlFor="fan-name">Name</label><input id="fan-name" name="name" type="text" placeholder="Your name" autoComplete="name" minLength={2} maxLength={60} required /></>}
            <label htmlFor="fan-email">Email</label>
            <input id="fan-email" name="email" type="email" placeholder="you@example.com" autoComplete="email" required />
            <label htmlFor="fan-password">Password</label>
            <input id="fan-password" name="password" type="password" placeholder="At least 8 characters" autoComplete={registering ? "new-password" : "current-password"} minLength={8} required />
            {authError && <p className="inline-notice notice-blocked" role="alert">{authError}</p>}
            <ActionButton type="submit" className="login-submit" disabled={authLoading}>{authLoading ? "Please wait…" : registering ? "Create account" : "Sign in"} <ArrowUpRight size={15} /></ActionButton>
          </form>
          <button className="login-mode-toggle" type="button" onClick={() => setRegistering((value) => !value)}>{registering ? "Already a fan? Sign in" : "New here? Create an account"}</button>
          <div className="login-separator"><span />or<span /></div>
          <button className="demo-fan-button" type="button" onClick={signInDemo} disabled={authLoading}><Sparkles size={16} />Try as demo fan</button>
          <p className="mock-login-note"><Check size={12} />A demo account is created for you; its session stays on this device.</p>
        </section>
      </div>}
    </div>
  );
}
