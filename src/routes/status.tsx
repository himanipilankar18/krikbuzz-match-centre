import { useEffect, useState } from "react";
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
  const [serverStats, setServerStats] = useState<{ status: "checking" | "ok" | "unavailable"; clients: number | null; commentaryMode: string }>({
    status: "checking",
    clients: null,
    commentaryMode: "unknown",
  });

  useEffect(() => {
    start();
    const controller = new AbortController();
    void fetch("/api/matches/demo", { signal: controller.signal }).then(async (response) => {
      if (!response.ok) throw new Error(`Status request failed (${response.status}).`);
      const result = await response.json() as { connectedClients?: unknown; commentaryMode?: unknown };
      setServerStats({
        status: "ok",
        clients: typeof result.connectedClients === "number" ? result.connectedClients : null,
        commentaryMode: typeof result.commentaryMode === "string" ? result.commentaryMode : "unknown",
      });
    }).catch((requestError: unknown) => {
      if (requestError instanceof Error && requestError.name === "AbortError") return;
      setServerStats({ status: "unavailable", clients: null, commentaryMode: "unknown" });
    });
    return () => controller.abort();
  }, [start]);

  const stateLabel = connection === "live"
    ? strings.live
    : connection === "catching-up"
      ? strings.catchingUp(missedBalls)
      : strings.reconnecting;

  return (
    <main className="status-page">
      <header className="status-page-header">
        <Link to="/" className="status-back"><ArrowLeft size={17} />Match centre</Link>
        <Pill tone={serverStats.status === "ok" ? "live" : "amber"}><Radio size={13} />{serverStats.status === "ok" ? "API CONNECTED" : serverStats.status === "checking" ? "CHECKING API" : "API UNAVAILABLE"}</Pill>
      </header>
      <div className="status-intro"><p className="eyebrow">KRIKBUZZ LIVE · SYSTEM STATUS</p><h1>Behind the boundary.</h1><p>Live connection and simulator details for this prototype.</p></div>
      {error && <Card className="screen-error"><p>{error}</p><ActionButton variant="secondary" onClick={retry}><RefreshCw size={15} />{strings.retry}</ActionButton></Card>}
      <div className="status-grid">
        <Card className="status-metric"><span className="status-icon status-icon-live"><Wifi size={19} /></span><p className="eyebrow">FEED CONNECTION</p><strong>{stateLabel}</strong><small>{connection === "live" ? "Updates about every 2.5 seconds" : "The local feed is catching up"}</small><Pill tone={connection === "live" ? "live" : "amber"}>{connection === "live" ? "Connected" : "In recovery"}</Pill></Card>
        <Card className="status-metric"><span className="status-icon"><Radio size={19} /></span><p className="eyebrow">CONNECTED CLIENTS</p><strong>{serverStats.clients ?? "—"}</strong><small>Current WebSocket clients</small></Card>
        <Card className="status-metric"><span className="status-icon"><RefreshCw size={19} /></span><p className="eyebrow">LAST EVENT SEQUENCE</p><strong className="tabular-nums">#{lastSeq}</strong><small>Events are applied in sequence order</small></Card>
        <Card className="status-metric"><span className="status-icon"><WifiOff size={19} /></span><p className="eyebrow">COMMENTARY</p><strong>{serverStats.commentaryMode === "template" ? "Template" : "—"}</strong><small>AI provider is not configured; safe fallback is active</small></Card>
      </div>
      <Card className="status-match-card">
        <SectionHeading eyebrow="MATCH SIMULATOR" title="Server-backed match feed" action={<Pill tone="mint">Single process</Pill>} />
        <p>The score is {scoreboard.runs}/{scoreboard.wickets} after {Math.floor(scoreboard.legalBalls / 6)}.{scoreboard.legalBalls % 6} overs. Ball data is saved before it is sent to connected clients.</p>
        <div className="status-actions"><ActionButton onClick={simulateDisconnect} disabled={connection !== "live"}><WifiOff size={15} />Simulate disconnect</ActionButton><span>Reconnect replays every stored ball since the last sequence.</span></div>
      </Card>
      <p className="status-footnote">Prototype storage is a local JSON file and the simulator runs in one Node process; this is not yet a multi-instance production deployment.</p>
    </main>
  );
}