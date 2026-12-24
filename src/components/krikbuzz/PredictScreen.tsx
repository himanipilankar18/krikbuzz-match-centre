import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Crown, LockKeyhole, Sparkles, Trophy } from "lucide-react";
import { useMatchStore } from "@/lib/match/match-store";
import type { PredictionBucket } from "@/lib/match/types";
import { strings } from "@/lib/match/strings";
import { ActionButton, Card, CountdownRing, LockLabel, Pill, SectionHeading } from "./ui";

const buckets: PredictionBucket[] = ["0–3", "4–6", "7–9", "10–13", "14+"];
const hints = ["Quiet start", "A handy over", "Good push", "Big finish", "Full send"];

function RankAvatar({ initials, tone }: { initials: string; tone: number }) {
  return <span className={`rank-avatar avatar-tone-${tone}`} aria-hidden="true">{initials}</span>;
}

function ResultPoints({ points }: { points: number }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    let frame = 0;
    const start = performance.now();
    let request = 0;
    const animate = (now: number) => {
      const progress = Math.min(1, (now - start) / 650);
      setShown(Math.round(points * progress));
      if (progress < 1) request = requestAnimationFrame(animate);
    };
    request = requestAnimationFrame(animate);
    return () => { cancelAnimationFrame(request); cancelAnimationFrame(frame); };
  }, [points]);
  return <span className="tabular-nums">+{shown} pts</span>;
}

export function Leaderboard() {
  const rows = useMatchStore((state) => state.leaderboard);
  const [period, setPeriod] = useState<"innings" | "all">("innings");
  const podium = useMemo(() => [rows.find((row) => row.rank === 2), rows.find((row) => row.rank === 1), rows.find((row) => row.rank === 3)].filter((row) => row !== undefined), [rows]);
  const others = rows.filter((row) => row.rank > 3 && !row.isCurrentUser);
  const you = rows.find((row) => row.isCurrentUser);
  return (
    <Card className="leaderboard-card">
      <div className="leaderboard-head"><div><p className="eyebrow">FAN LEADERBOARD</p><h2>Read the game.</h2></div><Trophy size={20} className="trophy-mark" /></div>
      <div className="period-switch" role="tablist" aria-label="Leaderboard period">
        <button type="button" role="tab" aria-selected={period === "innings"} onClick={() => setPeriod("innings")}>This innings</button>
        <button type="button" role="tab" aria-selected={period === "all"} onClick={() => setPeriod("all")}>All time</button>
      </div>
      <div className="podium" aria-label="Top three fans">
        {podium.map((row) => <div className={`podium-person podium-${row.rank}`} key={row.id}>
          {row.rank === 1 && <Crown size={16} className="podium-crown" aria-label="First place" />}
          <RankAvatar initials={row.initials} tone={row.tone} />
          <strong>{row.name}</strong><span className="podium-points tabular-nums">{row.points}<small> pts</small></span>
          <span className="podium-step">{row.rank}</span>
        </div>)}
      </div>
      <div className="leaderboard-list" role="list" aria-label={`${period === "innings" ? "This innings" : "All time"} leaderboard`}>
        {others.map((row) => <div className="leaderboard-row" key={row.id} role="listitem">
          <span className="rank-number tabular-nums">{row.rank}</span><RankAvatar initials={row.initials} tone={row.tone} /><span className="rank-name">{row.name}</span>
          <span className="rank-points tabular-nums">{row.points}</span><span className="rank-arrow">{row.rank < row.previousRank ? <ArrowUp size={14} /> : row.rank > row.previousRank ? <ArrowDown size={14} /> : <span>·</span>}</span>
        </div>)}
      </div>
      {you && <div className="you-row" role="listitem"><span className="rank-number tabular-nums">{you.rank}</span><RankAvatar initials={you.initials} tone={you.tone} /><span className="rank-name">You <small>· your spot</small></span><span className="rank-points tabular-nums">{you.points}</span><span className="rank-arrow"><Sparkles size={14} /></span></div>}
      <p className="leaderboard-note">Points move when your read is close. Keep it cricket.</p>
    </Card>
  );
}

export function PredictScreen() {
  const prediction = useMatchStore((state) => state.prediction);
  const lockedPrediction = useMatchStore((state) => state.lockedPrediction);
  const lastResult = useMatchStore((state) => state.lastPredictionResult);
  const choosePrediction = useMatchStore((state) => state.choosePrediction);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, []);
  const seconds = prediction.open ? Math.max(0, Math.ceil((prediction.closesAt - now) / 1000)) : 0;
  const maxCount = Math.max(1, ...prediction.counts);
  const currentResult = lastResult && lastResult.bucket ? lastResult : null;

  return (
    <div className="screen-stack predict-screen">
      <Card className="prediction-card">
        <div className="prediction-topline"><Pill tone="mint">NEXT OVER · #{prediction.targetOver}</Pill><span className="prediction-points">10 pts exact <span>·</span> 3 pts close</span></div>
        <div className="prediction-title-row"><div><p className="eyebrow">YOUR MATCH INSTINCT</p><h2>Next over:<br /><span>predict the runs.</span></h2></div><CountdownRing seconds={seconds} total={18} /></div>
        <div className="prediction-lock-note">{prediction.open ? <><span className="lock-live-dot" />Locks when over {prediction.targetOver} begins <b className="tabular-nums">· {seconds}s</b></> : <LockLabel>{strings.predictionLocked}</LockLabel>}</div>
        <div className="prediction-buckets" role="group" aria-label="Pick the next over’s total runs">
          {buckets.map((bucket, index) => {
            const selected = prediction.selected === bucket || (!prediction.open && lockedPrediction?.bucket === bucket);
            const locked = !prediction.open;
            return <button className={`prediction-tile ${selected ? "tile-selected" : ""} ${locked && selected ? "tile-locked" : ""}`} type="button" key={bucket} aria-pressed={selected} disabled={locked} onClick={() => void choosePrediction(bucket)}>
              <span className="tile-range">{bucket}</span><span className="tile-caption">{hints[index]}</span>
              {selected && <span className="tile-state">{locked ? <><LockKeyhole size={12} /> Locked in</> : "Your pick"}</span>}
            </button>;
          })}
        </div>
        {prediction.selected && prediction.open && <p className="pick-confirmation"><span className="confirmation-check">✓</span>Pick saved. {strings.predictionLocked}</p>}
        {!prediction.open && <div className="fan-picks">
          <div className="fan-picks-head"><div><p className="eyebrow">THE CROWD’S CALL</p><strong>How fans picked over {prediction.targetOver}</strong></div><Pill tone="neutral">{prediction.counts.reduce((sum, value) => sum + value, 0)} picks</Pill></div>
          <div className="fan-bars">{buckets.map((bucket, index) => <div className="fan-bar-row" key={bucket}><span>{bucket}</span><div className="fan-bar-track"><span style={{ width: `${((prediction.counts[index] ?? 0) / maxCount) * 100}%` }} /></div><b>{prediction.counts[index] ?? 0}</b></div>)}</div>
        </div>}
        {currentResult && <div className="prediction-result" key={currentResult.over}>
          <span className="result-icon"><Sparkles size={17} /></span><div className="result-copy"><small>OVER {currentResult.over} · ACTUAL {currentResult.actualRuns} RUNS</small><strong>{currentResult.bucket} pick <span>→</span> <ResultPoints points={currentResult.points} /></strong></div><span className="result-badge">{currentResult.points === 10 ? "NAILED IT" : currentResult.points > 0 ? "CLOSE CALL" : "NEXT BALL"}</span>
        </div>}
      </Card>
      <Leaderboard />
    </div>
  );
}
