import { useMatchStore } from "@/lib/match/match-store";
import { formatOvers } from "@/lib/match/scoring";
import { ActionButton, Card, Pill, SectionHeading, TeamBadge } from "./ui";
import { RefreshCw } from "lucide-react";

const strikeRate = (runs: number, balls: number) => balls === 0 ? "—" : ((runs / balls) * 100).toFixed(1);

export function ScorecardScreen({ onRetry }: { onRetry: () => void }) {
  const scoreboard = useMatchStore((state) => state.scoreboard);
  const battingCard = useMatchStore((state) => state.battingCard);
  const bowlingCard = useMatchStore((state) => state.bowlingCard);
  const error = useMatchStore((state) => state.error);
  const batRuns = battingCard.reduce((sum, batter) => sum + batter.runs, 0);
  const extras = Math.max(0, scoreboard.runs - batRuns);
  const falls = battingCard.filter((batter) => batter.out);
  return (
    <div className="screen-stack scorecard-screen">
      {error && <Card className="screen-error"><p>{error}</p><ActionButton onClick={onRetry} variant="secondary"><RefreshCw size={15} />Retry</ActionButton></Card>}
      <Card className="scorecard-banner"><div className="scorecard-team"><TeamBadge team={scoreboard.battingTeam} size={44} /><div><p className="eyebrow">{scoreboard.fixture} · {scoreboard.innings === 1 ? "1st innings" : "2nd innings"}</p><h2>{scoreboard.battingTeam.name}</h2></div></div><div className="scorecard-total"><strong className="tabular-nums">{scoreboard.runs}/{scoreboard.wickets}</strong><span>{formatOvers(scoreboard.legalBalls)} overs</span></div></Card>
      <Card className="table-card">
        <SectionHeading eyebrow="BATTING" title="Innings card" action={<Pill tone="mint">{scoreboard.runs} total</Pill>} />
        <div className="table-scroll"><table className="score-table"><thead><tr><th>Batter</th><th>R</th><th>B</th><th>4s</th><th>6s</th><th>SR</th></tr></thead><tbody>
          {battingCard.map((batter) => <tr key={batter.name}><td><strong>{batter.name}</strong><small>{batter.out ? "c & b" : batter.striker ? "not out · on strike" : "not out"}</small></td><td>{batter.runs}</td><td>{batter.balls}</td><td>{batter.fours}</td><td>{batter.sixes}</td><td>{strikeRate(batter.runs, batter.balls)}</td></tr>)}
          {battingCard.length === 0 && <tr><td colSpan={6} className="table-empty">The innings card will fill in as the match moves.</td></tr>}
          <tr className="table-total"><td>Extras</td><td colSpan={5}>{extras}</td></tr><tr className="table-total"><td>Total</td><td colSpan={5}>{scoreboard.runs}/{scoreboard.wickets} <span>({formatOvers(scoreboard.legalBalls)} ov)</span></td></tr>
        </tbody></table></div>
      </Card>
      <Card className="table-card">
        <SectionHeading eyebrow="BOWLING" title="Bowling figures" />
        <div className="table-scroll"><table className="score-table bowling-table"><thead><tr><th>Bowler</th><th>O</th><th>M</th><th>R</th><th>W</th><th>ECON</th></tr></thead><tbody>
          {bowlingCard.map((bowler) => <tr key={bowler.name}><td><strong>{bowler.name}</strong></td><td>{bowler.overs.toFixed(1)}</td><td>{bowler.maidens}</td><td>{bowler.runs}</td><td>{bowler.wickets}</td><td>{bowler.legalBalls === 0 ? "—" : ((bowler.runs * 6) / bowler.legalBalls).toFixed(2)}</td></tr>)}
          {bowlingCard.length === 0 && <tr><td colSpan={6} className="table-empty">Bowling figures appear after the first delivery.</td></tr>}
        </tbody></table></div>
      </Card>
      <div className="scorecard-bottom-grid">
        <Card className="details-card"><SectionHeading eyebrow="THE FALL" title="Wickets" />{falls.length ? <ol className="fall-list">{falls.map((batter, index) => <li key={batter.name}><span className="fall-rank">{index + 1}</span><span><b>{batter.name}</b><small>{batter.runs} runs · {batter.balls} balls</small></span><strong>{Math.round(((batRuns - batter.runs) / Math.max(1, falls.length)) + batter.runs)}</strong></li>)}</ol> : <p className="muted-copy">No wickets have fallen in this innings yet.</p>}</Card>
        <Card className="details-card"><SectionHeading eyebrow="MATCH NOTES" title="Extras & rate" /><div className="detail-pair"><span>Extras</span><strong>{extras}</strong></div><div className="detail-pair"><span>Run rate</span><strong>{scoreboard.runRate.toFixed(2)}</strong></div>{scoreboard.target !== null && <div className="detail-pair"><span>Required rate</span><strong>{scoreboard.requiredRate?.toFixed(2) ?? "—"}</strong></div>}</Card>
      </div>
    </div>
  );
}
