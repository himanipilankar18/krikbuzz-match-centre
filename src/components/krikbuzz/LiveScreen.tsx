import { useEffect, useRef, useState } from "react";
import { ArrowRight, Bell, BellOff, CircleHelp, Flame, Radio, RefreshCw, Sparkles, Trophy, X } from "lucide-react";
import { useMatchStore } from "@/lib/match/match-store";
import { formatOvers } from "@/lib/match/scoring";
import { strings } from "@/lib/match/strings";
import type { BallEvent } from "@/lib/match/types";
import { ActionButton, BallChip, Card, Pill, SectionHeading, Skeleton, TeamBadge } from "./ui";

function RunStat({ label, value, accent = false }: { label: string; value: string; accent?: boolean }) {
  return <div className="run-stat"><span>{label}</span><strong className={accent ? "text-brand" : ""}>{value}</strong></div>;
}

function VirtualFeed({ balls, loading }: { balls: BallEvent[]; loading: boolean }) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const rowHeight = 82;
  const viewHeight = 414;
  const first = Math.max(0, Math.floor(scrollTop / rowHeight) - 2);
  const visibleCount = Math.ceil(viewHeight / rowHeight) + 5;
  const shown = balls.slice(first, first + visibleCount);

  useEffect(() => {
    const node = viewportRef.current;
    if (!node) return;
    const atBottom = node.scrollHeight - node.scrollTop - node.clientHeight < 120;
    if (atBottom) node.scrollTop = node.scrollHeight;
  }, [balls.length]);

  if (loading) {
    return <div className="feed-skeleton" aria-label="Loading ball-by-ball commentary">
      {Array.from({ length: 3 }, (_, index) => <div className="feed-skeleton-row" key={index}><Skeleton className="skeleton-ball" /><div><Skeleton className="skeleton-line" /><Skeleton className="skeleton-line skeleton-line-short" /></div></div>)}
    </div>;
  }
  if (balls.length === 0) {
    return <div className="empty-feed"><Radio size={20} /><p>Fresh over. Commentary will land with the next ball.</p></div>;
  }

  return (
    <div ref={viewportRef} className="virtual-feed" style={{ height: viewHeight }} onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)} aria-label="Latest ball-by-ball updates">
      <div aria-hidden="true" style={{ height: first * rowHeight }} />
      {shown.map((ball) => (
        <article className="feed-row" key={ball.seq}>
          <div className="feed-ball-side"><BallChip ball={ball} compact /><span>{ball.over}.{ball.ballInOver}</span></div>
          <div className="feed-copy">
            <div className="feed-title"><strong>{ball.batter}</strong><span>to</span><strong>{ball.bowler}</strong>{ball.wicket && <Pill tone="amber">OUT</Pill>}</div>
            {ball.commentary ? <p className="commentary-line">{ball.commentary}<span className="ai-tag">{ball.source === "ai" ? "AI" : ball.source === "template" ? "TEMPLATE" : ball.source === "live desk" ? "LIVE DESK" : "DEMO"}</span></p> : <Skeleton className="commentary-shimmer" />}
          </div>
        </article>
      ))}
      <div aria-hidden="true" style={{ height: Math.max(0, (balls.length - first - shown.length) * rowHeight) }} />
    </div>
  );
}

export function LiveScreen({ onPredict, onRetry }: { onPredict: () => void; onRetry: () => void }) {
  const scoreboard = useMatchStore((state) => state.scoreboard);
  const batters = useMatchStore((state) => state.batters);
  const bowler = useMatchStore((state) => state.bowler);
  const feed = useMatchStore((state) => state.feed);
  const overBallKinds = useMatchStore((state) => state.overBallKinds);
  const prediction = useMatchStore((state) => state.prediction);
  const overSummary = useMatchStore((state) => state.overSummary);
  const loading = useMatchStore((state) => state.loading);
  const error = useMatchStore((state) => state.error);
  const matchSummary = useMatchStore((state) => state.matchSummary);
  const latestInnings = useMatchStore((state) => state.latestInnings);
  const dismissInningsSummary = useMatchStore((state) => state.dismissInningsSummary);
  const wicketAlerts = useMatchStore((state) => state.wicketAlerts);
  const toggleWicketAlerts = useMatchStore((state) => state.toggleWicketAlerts);
  const [summaryOpen, setSummaryOpen] = useState(true);
  const [alertHint, setAlertHint] = useState<string | null>(null);
  const innings = scoreboard.innings === 1 ? "1st innings" : "2nd innings";
  const strikeRate = (runs: number, balls: number) => balls === 0 ? "—" : ((runs / balls) * 100).toFixed(1);

  return (
    <div className="screen-stack live-screen">
      {error && <Card className="screen-error"><p>{error}</p><ActionButton onClick={onRetry} variant="secondary"><RefreshCw size={15} />{strings.retry}</ActionButton></Card>}
      <Card className="score-hero">
        <div className="score-hero-top">
          <div className="team-identity"><TeamBadge team={scoreboard.battingTeam} size={48} /><div><p className="eyebrow">{scoreboard.fixture}</p><h2>{scoreboard.battingTeam.name}</h2><p className="team-subtitle">{innings} <span>·</span> {scoreboard.battingTeam.short} at the crease</p></div></div>
          <div className="hero-badges">
            <button
              type="button"
              className={`wicket-alert-btn ${wicketAlerts ? "wicket-alert-on" : ""}`}
              onClick={() => void toggleWicketAlerts().then((perm) => {
                if (perm === "denied") setAlertHint("Notifications blocked in browser settings.");
                else if (perm === "unsupported") setAlertHint("Notifications are not supported in this browser.");
                else setAlertHint(null);
              })}
              title={wicketAlerts ? "Wicket alerts on" : "Enable wicket push notifications"}
              aria-pressed={wicketAlerts}
            >
              {wicketAlerts ? <Bell size={13} /> : <BellOff size={13} />}
              <span>{wicketAlerts ? "Wicket alerts on" : "Wicket alerts"}</span>
            </button>
            <Pill tone="live"><span className="live-dot" />LIVE</Pill>
          </div>
        </div>
        {alertHint && <p className="inline-notice notice-rate">{alertHint}</p>}
        <div className="score-line">
          <div><p className="score-value tabular-nums">{scoreboard.runs}<span className="score-slash">/</span>{scoreboard.wickets}</p><p className="score-caption">Runs / wickets</p></div>
          <div className="score-meta"><span className="overs-value tabular-nums">{formatOvers(scoreboard.legalBalls)} <small>overs</small></span><span className="runrate-value">RR <b className="tabular-nums">{scoreboard.runRate.toFixed(2)}</b></span></div>
        </div>
        {scoreboard.target !== null && <div className="chase-line"><span>Target <b className="tabular-nums">{scoreboard.target}</b></span><span>Need <b className="tabular-nums">{Math.max(0, scoreboard.target - scoreboard.runs)}</b> off <b className="tabular-nums">{Math.max(0, 120 - scoreboard.legalBalls)}</b></span><span>Req RR <b className="tabular-nums">{scoreboard.requiredRate?.toFixed(2) ?? "—"}</b></span></div>}
        <div className="score-foot"><span><Flame size={15} />{scoreboard.innings === 1 ? "Powerplay is done" : `Chasing ${scoreboard.target}`}</span><span className="tabular-nums">{scoreboard.bowlingTeam.short} bowling</span></div>
      </Card>

      {latestInnings && (
        <Card className="innings-summary-card">
          <div className="catchup-head">
            <div>
              <p className="eyebrow"><Trophy size={12} /> INNINGS COMPLETE</p>
              <h2>{latestInnings.result}</h2>
            </div>
            <div className="catchup-actions">
              <Pill tone="amber">3 HIGHLIGHTS</Pill>
              <button type="button" className="catchup-toggle" onClick={dismissInningsSummary} aria-label="Dismiss innings summary">
                <X size={13} />
              </button>
            </div>
          </div>
          <ul className="catchup-bullets">
            {latestInnings.highlights.map((item, index) => (
              <li key={index}>{item}</li>
            ))}
          </ul>
        </Card>
      )}

      {matchSummary && (
        <Card className="catchup-card">
          <div className="catchup-head">
            <div>
              <p className="eyebrow">CATCH UP</p>
              <h2>So far in this match</h2>
            </div>
            <div className="catchup-actions">
              <Pill tone={matchSummary.source === "ai" ? "mint" : "neutral"}>{matchSummary.source === "ai" ? "AI" : "SUMMARY"}</Pill>
              <button type="button" className="catchup-toggle" onClick={() => setSummaryOpen((open) => !open)}>
                {summaryOpen ? "Hide" : "Show"}
              </button>
            </div>
          </div>
          <p className="catchup-summary">{matchSummary.summary}</p>
          {summaryOpen && matchSummary.bullets.length > 0 && (
            <ul className="catchup-bullets">
              {matchSummary.bullets.map((bullet, index) => (
                <li key={index}>{bullet}</li>
              ))}
            </ul>
          )}
        </Card>
      )}

      <Card className="over-card">
        <div className="over-card-heading"><div><p className="eyebrow">THE ACTION</p><h2>This over</h2></div><div className="over-total">{overSummary ? <><b>{overSummary.runs}</b> runs <span>·</span> {overSummary.wickets} W</> : <span>Ball by ball</span>}</div></div>
        <div className="over-balls" aria-label="Ball results in the current over">
          {overBallKinds.length ? overBallKinds.map((ball) => <BallChip ball={ball} key={ball.seq} />) : <span className="over-empty">Waiting for the first ball</span>}
          <span className="over-next-ball" aria-hidden="true">·</span>
        </div>
      </Card>

      <Card className="player-card">
        <div className="player-table-head"><span>AT THE CREASE</span><span>R</span><span>B</span><span>SR</span></div>
        {batters.map((batter) => <div className={`player-line ${batter.striker ? "player-on-strike" : ""}`} key={batter.name}>
          <div className="player-name"><span className={batter.striker ? "strike-marker" : ""}>{batter.striker ? "●" : ""}</span><div><b>{batter.name}</b><small>{batter.striker ? "On strike" : "Non-striker"}</small></div></div>
          <strong className="tabular-nums">{batter.runs}</strong><span className="tabular-nums">{batter.balls}</span><span className="tabular-nums">{strikeRate(batter.runs, batter.balls)}</span>
        </div>)}
        <div className="bowler-line"><div><span className="bowler-label">BOWLING</span><b>{bowler.name}</b></div><span className="tabular-nums">{bowler.overs.toFixed(1)}–{bowler.maidens}–{bowler.runs}–{bowler.wickets}</span><small>O–M–R–W</small></div>
      </Card>

      {prediction.open && <button className="prediction-nudge" type="button" onClick={onPredict}>
        <div className="nudge-icon"><Sparkles size={17} /></div><div className="nudge-copy"><strong>Next over is yours to call</strong><span>{strings.predictNudge}</span></div><div className="nudge-arrow"><ArrowRight size={17} /></div>
      </button>}

      <Card className="commentary-card">
        <SectionHeading eyebrow="THE LIVE DESK" title="Ball by ball" action={<span className="feed-live"><span className="live-dot" /> Updating live</span>} />
        <VirtualFeed balls={feed} loading={loading} />
        <div className="feed-footer"><CircleHelp size={13} /><span>Ball data is live; commentary uses a safe template fallback.</span></div>
      </Card>
    </div>
  );
}
