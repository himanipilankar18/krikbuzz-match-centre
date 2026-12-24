import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Check, LockKeyhole } from "lucide-react";
import { cn } from "@/lib/utils";
import type { BallEvent, Team } from "@/lib/match/types";

export function Card({ children, className, ...props }: { children: ReactNode; className?: string } & React.HTMLAttributes<HTMLElement>) {
  return <section className={cn("surface-card", className)} {...props}>{children}</section>;
}

export function ActionButton({ children, className, variant = "primary", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "ghost" }) {
  return <button className={cn("action-button", `action-${variant}`, className)} {...props}>{children}</button>;
}

export function Pill({ children, tone = "neutral", className }: { children: ReactNode; tone?: "neutral" | "live" | "amber" | "mint"; className?: string }) {
  return <span className={cn("pill", `pill-${tone}`, className)}>{children}</span>;
}

export function TeamBadge({ team, size = 40 }: { team: Team; size?: number }) {
  return (
    <svg className={cn("team-badge", `badge-${team.tone}`)} width={size} height={size} viewBox="0 0 48 48" role="img" aria-label={`${team.name} badge`}>
      <circle className="badge-back" cx="24" cy="24" r="22" />
      <circle className="badge-detail" cx="24" cy="24" r="17" />
      <path className="badge-mark" d="M11 24h26M24 11v26M15 15l18 18M33 15 15 33" />
      <text className="badge-letters" x="24" y="28" textAnchor="middle">{team.short}</text>
    </svg>
  );
}

export function getBallLabel(ball: BallEvent): string {
  if (ball.wicket) return "W";
  if (ball.kind === "wide") return "Wd";
  if (ball.kind === "no-ball") return "Nb";
  if (ball.kind === "bye") return `B${ball.extraRuns}`;
  if (ball.kind === "leg-bye") return `Lb${ball.extraRuns}`;
  if (ball.kind === "dot") return "•";
  return String(ball.runsBat);
}

export function BallChip({ ball, compact = false }: { ball: BallEvent; compact?: boolean }) {
  const kindLabel: Record<BallEvent["kind"], string> = {
    dot: "Dot ball", run: `${ball.runsBat} run${ball.runsBat === 1 ? "" : "s"}`, four: "Four", six: "Six",
    wicket: "Wicket", wide: "Wide", "no-ball": "No ball", bye: "Bye", "leg-bye": "Leg bye",
  };
  return (
    <span className={cn("ball-chip", `ball-${ball.kind}`, compact && "ball-chip-small")} aria-label={`Over ${ball.over}, ball ${ball.ballInOver}: ${kindLabel[ball.kind]}`} title={kindLabel[ball.kind]}>
      {getBallLabel(ball)}
      {ball.extraRuns > 0 && (ball.kind === "wide" || ball.kind === "no-ball") && <span className="ball-extra">+{ball.extraRuns}</span>}
    </span>
  );
}

export function SectionHeading({ eyebrow, title, action }: { eyebrow?: string; title: string; action?: ReactNode }) {
  return (
    <div className="section-heading">
      <div className="min-w-0">
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h2>{title}</h2>
      </div>
      {action}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cn("skeleton", className)} />;
}

export function CountdownRing({ seconds, total = 18, small = false }: { seconds: number; total?: number; small?: boolean }) {
  const radius = small ? 20 : 25;
  const circumference = 2 * Math.PI * radius;
  const progress = Math.max(0, Math.min(1, seconds / total));
  return (
    <div className={cn("countdown-ring", small && "countdown-ring-small")} aria-label={`${seconds} seconds until the next-over prediction locks`}>
      <svg viewBox="0 0 64 64" aria-hidden="true">
        <circle className="ring-track" cx="32" cy="32" r={radius} />
        <circle className="ring-progress" cx="32" cy="32" r={radius} strokeDasharray={circumference} strokeDashoffset={circumference * (1 - progress)} />
        {Array.from({ length: 6 }, (_, index) => {
          const angle = ((index * 60 - 90) * Math.PI) / 180;
          const x = 32 + Math.cos(angle) * (radius + 7);
          const y = 32 + Math.sin(angle) * (radius + 7);
          return <circle key={index} className={index < Math.ceil(progress * 6) ? "ring-dot ring-dot-on" : "ring-dot"} cx={x} cy={y} r="1.7" />;
        })}
      </svg>
      <span className="ring-seconds tabular-nums">{seconds}</span>
    </div>
  );
}

export const IconButton = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { label: string; children: ReactNode }>(function IconButton({ label, className, children, ...props }, ref) {
  return <button ref={ref} type="button" className={cn("icon-button", className)} aria-label={label} {...props}>{children}</button>;
});

export function RankChange({ previousRank, rank }: { previousRank: number; rank: number }) {
  if (previousRank === rank) return <span className="rank-steady" aria-label="No rank change">–</span>;
  return rank < previousRank
    ? <span className="rank-up" aria-label={`Up ${previousRank - rank} places`}><ArrowUp size={13} aria-hidden="true" /></span>
    : <span className="rank-down" aria-label={`Down ${rank - previousRank} places`}><ArrowDown size={13} aria-hidden="true" /></span>;
}

export function LockLabel({ children }: { children: ReactNode }) {
  return <span className="lock-label"><LockKeyhole size={13} aria-hidden="true" />{children}</span>;
}

export function SelectedLabel() {
  return <span className="selected-label"><Check size={13} aria-hidden="true" />Selected</span>;
}
