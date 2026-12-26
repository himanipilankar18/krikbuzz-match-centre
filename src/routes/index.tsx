import { useEffect, useState, type FormEvent } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowRight,
  ArrowUpRight,
  CircleHelp,
  ClipboardList,
  Flame,
  LogOut,
  MessageCircle,
  Play,
  Radio,
  Shield,
  Sparkles,
  Target,
  Trophy,
} from "lucide-react";
import { ActionButton, Card, Pill, TeamBadge } from "@/components/krikbuzz/ui";
import { formatOvers } from "@/lib/match/scoring";
import { useMatchStore } from "@/lib/match/match-store";
import { strings } from "@/lib/match/strings";

export const Route = createFileRoute("/")({
  component: DashboardPage,
  head: () => ({
    meta: [
      { title: "Krikbuzz Live · Live cricket, made for fans" },
      { name: "description", content: "Your pocket-sized cricket match centre: live score, ball-by-ball updates, predictions, and chat." },
      { property: "og:title", content: "Krikbuzz Live · Live cricket, made for fans" },
      { property: "og:description", content: "Your pocket-sized cricket match centre: live score, ball-by-ball updates, predictions, and chat." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
});

function userInitials(name?: string | null) {
  if (!name) return "FN";
  return name.split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase() || "FN";
}

function DashboardPage() {
  const navigate = useNavigate();
  const start = useMatchStore((state) => state.start);
  const scoreboard = useMatchStore((state) => state.scoreboard);
  const connection = useMatchStore((state) => state.connection);
  const missedBalls = useMatchStore((state) => state.missedBalls);
  const currentUser = useMatchStore((state) => state.currentUser);
  const demoSignedIn = useMatchStore((state) => state.demoSignedIn);
  const leaderboard = useMatchStore((state) => state.leaderboard);
  const predictionOpen = useMatchStore((state) => state.prediction.open);
  const authenticate = useMatchStore((state) => state.authenticate);
  const signInDemo = useMatchStore((state) => state.signInDemo);
  const signOut = useMatchStore((state) => state.signOut);
  const simulateBall = useMatchStore((state) => state.simulateBall);
  const authError = useMatchStore((state) => state.authError);
  const authLoading = useMatchStore((state) => state.authLoading);

  const [registering, setRegistering] = useState(false);
  const [simBusy, setSimBusy] = useState(false);
  const [simFeedback, setSimFeedback] = useState<string | null>(null);

  useEffect(() => {
    start();
  }, [start]);

  const myRank = leaderboard.find((row) => row.isCurrentUser);
  const connectionLabel = connection === "reconnecting"
    ? strings.reconnecting
    : connection === "catching-up"
      ? strings.catchingUp(missedBalls)
      : strings.live;

  const submitLogin = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "");
    const password = String(form.get("password") ?? "");
    const name = registering ? String(form.get("name") ?? "") : undefined;
    await authenticate(email, password, name);
  };

  const triggerSimulate = async () => {
    setSimBusy(true);
    setSimFeedback(null);
    try {
      await simulateBall();
      setSimFeedback("Simulated next delivery.");
    } catch (error) {
      setSimFeedback(error instanceof Error ? error.message : "Could not simulate ball.");
    } finally {
      setSimBusy(false);
    }
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <Link className="brand-lockup" to="/" aria-label="Krikbuzz Live home">
            <span className="brand-copy"><strong>KRIKBUZZ<span>LIVE</span></strong><small>THE MATCH, IN YOUR POCKET</small></span>
          </Link>
          <div className="topbar-actions">
            <Pill tone={connection === "live" ? "live" : "amber"} className="connection-pill">
              {connection === "live" && <span className="live-dot" />}{connectionLabel}
            </Pill>
            <Link className="status-link" to="/status"><span className="status-link-dot" />Status <ArrowUpRight size={13} /></Link>
          </div>
        </div>
      </header>

      <main className="app-main dashboard-main">
        <div className="match-intro dashboard-intro">
          <div>
            <p className="eyebrow"><span className="intro-live-dot" />MATCH HUB</p>
            <h1>Every ball, live in your pocket.</h1>
            <p>Jump straight into the live match centre, or sign in to lock over predictions and join the fan stand.</p>
          </div>
        </div>

        <section className="dashboard-grid" aria-label="Match dashboard">
          <Card className="score-hero dashboard-match-card">
            <div className="score-hero-top">
              <div className="team-identity">
                <TeamBadge team={scoreboard.battingTeam} size={48} />
                <div>
                  <p className="eyebrow">{scoreboard.fixture}</p>
                  <h2>{scoreboard.battingTeam.name} vs {scoreboard.bowlingTeam.name}</h2>
                  <p className="team-subtitle">
                    {scoreboard.innings === 1 ? "1st innings" : "2nd innings"} <span>·</span> {scoreboard.battingTeam.short} batting
                  </p>
                </div>
              </div>
              <Pill tone="live"><span className="live-dot" />LIVE</Pill>
            </div>

            <div className="score-line">
              <div>
                <p className="score-value tabular-nums">{scoreboard.runs}<span className="score-slash">/</span>{scoreboard.wickets}</p>
                <p className="score-caption">Runs / wickets</p>
              </div>
              <div className="score-meta">
                <span className="overs-value tabular-nums">{formatOvers(scoreboard.legalBalls)} <small>overs</small></span>
                <span className="runrate-value">RR <b className="tabular-nums">{scoreboard.runRate.toFixed(2)}</b></span>
              </div>
            </div>

            {scoreboard.target !== null && (
              <div className="chase-line">
                <span>Target <b className="tabular-nums">{scoreboard.target}</b></span>
                <span>Need <b className="tabular-nums">{Math.max(0, scoreboard.target - scoreboard.runs)}</b> off <b className="tabular-nums">{Math.max(0, 120 - scoreboard.legalBalls)}</b></span>
                <span>Req RR <b className="tabular-nums">{scoreboard.requiredRate?.toFixed(2) ?? "—"}</b></span>
              </div>
            )}

            <div className="dashboard-cta-stack">
              <ActionButton className="dashboard-primary-cta" onClick={() => void navigate({ to: "/match", search: { tab: "live" } })}>
                <Radio size={16} />
                <span>Watch Live Match</span>
                <ArrowRight size={16} />
              </ActionButton>

              <div className="dashboard-quick-links" role="navigation" aria-label="Jump to match feature">
                <Link to="/match" search={{ tab: "scorecard" }} className="quick-link-pill">
                  <ClipboardList size={14} /><span>Scorecard</span>
                </Link>
                <Link to="/match" search={{ tab: "predict" }} className="quick-link-pill">
                  <Target size={14} /><span>Predict{predictionOpen ? " · Open" : ""}</span>
                </Link>
                <Link to="/match" search={{ tab: "chat" }} className="quick-link-pill">
                  <MessageCircle size={14} /><span>Fan Chat</span>
                </Link>
                <Link to="/match" search={{ tab: "ask" }} className="quick-link-pill">
                  <CircleHelp size={14} /><span>Ask AI</span>
                </Link>
              </div>
            </div>
          </Card>

          <Card className="dashboard-auth-card">
            {demoSignedIn && currentUser ? (
              <div className="dashboard-signed-in">
                <div className="dashboard-user-head">
                  <span className="dashboard-avatar">{userInitials(currentUser.name)}</span>
                  <div>
                    <p className="eyebrow">SIGNED IN</p>
                    <h2>{currentUser.name}</h2>
                    <p className="muted-copy">{currentUser.email}</p>
                  </div>
                  <Pill tone={currentUser.role === "admin" ? "amber" : "mint"}>
                    {currentUser.role === "admin" ? <><Shield size={11} />ADMIN</> : "FAN"}
                  </Pill>
                </div>

                <div className="dashboard-stats-row">
                  <div className="dashboard-stat-box">
                    <span>PREDICTION POINTS</span>
                    <strong className="tabular-nums">{myRank?.points ?? 0}</strong>
                  </div>
                  <div className="dashboard-stat-box">
                    <span>LEADERBOARD RANK</span>
                    <strong className="tabular-nums">{myRank ? `#${myRank.rank}` : "—"}</strong>
                  </div>
                </div>

                {currentUser.role === "admin" && (
                  <div className="dashboard-admin-box">
                    <p className="eyebrow">ADMIN CONTROLS</p>
                    <ActionButton variant="secondary" onClick={() => void triggerSimulate()} disabled={simBusy}>
                      <Play size={14} />
                      <span>{simBusy ? "Simulating…" : "Simulate Next Ball"}</span>
                    </ActionButton>
                    {simFeedback && <p className="muted-copy">{simFeedback}</p>}
                  </div>
                )}

                <div className="dashboard-auth-actions">
                  <ActionButton onClick={() => void navigate({ to: "/match" })}>
                    <span>Enter Match Centre</span>
                    <ArrowRight size={15} />
                  </ActionButton>
                  <ActionButton variant="secondary" onClick={signOut}>
                    <LogOut size={15} />
                    <span>Sign out</span>
                  </ActionButton>
                </div>
              </div>
            ) : (
              <div className="dashboard-auth-form-wrap">
                <div className="dashboard-auth-head">
                  <div className="login-mark"><Flame size={19} /></div>
                  <div>
                    <p className="eyebrow">JOIN THE FAN STAND</p>
                    <h2>{registering ? "Create your fan pass" : "Sign in to play along"}</h2>
                  </div>
                </div>
                <p className="login-copy">
                  {registering
                    ? "Create an account to lock over predictions, climb the leaderboard, and chat live."
                    : "Sign in to predict overs and chat, or jump straight into the match as a guest."}
                </p>

                <form className="login-form" onSubmit={(event) => void submitLogin(event)}>
                  {registering && (
                    <>
                      <label htmlFor="dash-name">Name</label>
                      <input id="dash-name" name="name" type="text" placeholder="Your name" autoComplete="name" minLength={2} maxLength={60} required />
                    </>
                  )}
                  <label htmlFor="dash-email">Email</label>
                  <input id="dash-email" name="email" type="email" placeholder="you@example.com" autoComplete="email" required />
                  <label htmlFor="dash-password">Password</label>
                  <input id="dash-password" name="password" type="password" placeholder="At least 8 characters" autoComplete={registering ? "new-password" : "current-password"} minLength={8} required />
                  {authError && <p className="inline-notice notice-blocked" role="alert">{authError}</p>}
                  <ActionButton type="submit" className="login-submit" disabled={authLoading}>
                    {authLoading ? "Please wait…" : registering ? "Create account" : "Sign in"}
                    <ArrowUpRight size={15} />
                  </ActionButton>
                </form>

                <button className="login-mode-toggle" type="button" onClick={() => setRegistering((value) => !value)}>
                  {registering ? "Already have an account? Sign in" : "New here? Create an account"}
                </button>

                <div className="login-separator"><span />or<span /></div>

                <div className="dashboard-guest-actions">
                  <button className="demo-fan-button" type="button" onClick={signInDemo} disabled={authLoading}>
                    <Sparkles size={16} />Try as demo fan
                  </button>
                  <Link to="/match" className="dashboard-guest-link">
                    <Trophy size={14} /><span>Continue as guest (watch only)</span><ArrowRight size={14} />
                  </Link>
                </div>
              </div>
            )}
          </Card>
        </section>
      </main>
    </div>
  );
}
