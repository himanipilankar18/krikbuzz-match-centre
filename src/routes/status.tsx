import { useEffect } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Radio, RefreshCw, Wifi, WifiOff } from "lucide-react";
import { ActionButton, Card, Pill, SectionHeading } from "@/components/krikbuzz/ui";
import { strings } from "@/lib/match/strings";
import { useMatchStore } from "@/lib/match/match-store";

export const Route = createFileRoute("/status")({
  component: StatusPage,
  head: () => ({
    meta: [
      { title: "Simulator status · Krikbuzz Live" },
      { name: "description", content: "Inspect the local match simulator and connection state." },
      { property: "og:title", content: "Simulator status · Krikbuzz Live" },
      { property: "og:description", content: "Inspect the local match simulator and connection state." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
});

function StatusPage() {
  const start = useMatchStore((state) => state.start);
  const retry = useMatchStore((state) => state.retry);
  const simulateDisconnect = useMatchStore((state) => state.simulateDisconnect);
  const scoreboard = useMatchStore((state) => state.scoreboard);
  const connection = useMatchStore((state) => state.connection);
  const missedBalls = useMatchStore((state) => state.missedBalls);
  const lastSeq = useMatchStore((state) => state.lastSeq);
  const error = useMatchStore((state) => state.error);

  useEffect(() => start(), [start]);

  const stateLabel = connection === "live"
    ? strings.live
    : connection === "catching-up"
      ? strings.catchingUp(missedBalls)
      : strings.reconnecting;

  return (
    <main className="status-page">
      <header className="status-page-header">
        <Link to="/" className="status-back"><ArrowLeft size={17} />Match centre</Link>
        <Pill tone="neutral"><Radio size={13} />LOCAL SIMULATOR</Pill>
      </header>
      <div className="status-intro"><p className="eyebrow">KRIKBUZZ LIVE · SYSTEM STATUS</p><h1>Behind the boundary.</h1><p>A quick look at the local match feed. This demo runs entirely in your browser.</p></div>
      {error && <Card className="screen-error"><p>{error}</p><ActionButton variant="secondary" onClick={retry}><RefreshCw size={15} />{strings.retry}</ActionButton></Card>}
      <div className="status-grid">
        <Card className="status-metric"><span className="status-icon status-icon-live"><Wifi size={19} /></span><p className="eyebrow">FEED CONNECTION</p><strong>{stateLabel}</strong><small>{connection === "live" ? "Updates about every 2.5 seconds" : "The local feed is catching up"}</small><Pill tone={connection === "live" ? "live" : "amber"}>{connection === "live" ? "Connected" : "In recovery"}</Pill></Card>
        <Card className="status-metric"><span className="status-icon"><Radio size={19} /></span><p className="eyebrow">CONNECTED CLIENTS</p><strong>248</strong><small>Illustrative crowd count for this demo</small></Card>
        <Card className="status-metric"><span className="status-icon"><RefreshCw size={19} /></span><p className="eyebrow">LAST EVENT SEQUENCE</p><strong className="tabular-nums">#{lastSeq}</strong><small>Events are applied in sequence order</small></Card>
        <Card className="status-metric"><span className="status-icon"><WifiOff size={19} /></span><p className="eyebrow">P95 LATENCY</p><strong>142 <small>ms</small></strong><small>Simulated display value</small></Card>
      </div>
      <Card className="status-match-card">
        <SectionHeading eyebrow="SIMULATOR LEADER" title="Local match feed" action={<Pill tone="mint">This device</Pill>} />
        <p>One mock simulator is driving the match. The score is {scoreboard.runs}/{scoreboard.wickets} after {Math.floor(scoreboard.legalBalls / 6)}.{scoreboard.legalBalls % 6} overs.</p>
        <div className="status-actions"><ActionButton onClick={simulateDisconnect} disabled={connection !== "live"}><WifiOff size={15} />Simulate disconnect</ActionButton><span>Reconnects and replays seven missed balls.</span></div>
      </Card>
      <p className="status-footnote">This status page contains demo values only. It does not report a real server or network.</p>
    </main>
  );
}