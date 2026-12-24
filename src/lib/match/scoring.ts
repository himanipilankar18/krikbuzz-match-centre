import type { BallKind, ExtraType, Scoreboard } from "./types";

export interface DeliveryInput {
  runsBat: number;
  extraType: ExtraType;
  extraRuns: number;
  legal: boolean;
  wicket: boolean;
}

export function formatOvers(legalBalls: number): string {
  const overs = Math.floor(legalBalls / 6);
  const balls = legalBalls % 6;
  return `${overs}.${balls}`;
}

export function getRunRate(runs: number, legalBalls: number): number {
  return legalBalls === 0 ? 0 : (runs * 6) / legalBalls;
}

export function getRequiredRate(runs: number, legalBalls: number, target: number | null): number | null {
  if (target === null) return null;
  const ballsLeft = Math.max(0, 120 - legalBalls);
  const runsLeft = Math.max(0, target - runs);
  return ballsLeft === 0 ? (runsLeft === 0 ? 0 : null) : (runsLeft * 6) / ballsLeft;
}

export function applyDelivery(scoreboard: Scoreboard, delivery: DeliveryInput): Scoreboard {
  const runs = scoreboard.runs + delivery.runsBat + delivery.extraRuns;
  const legalBalls = scoreboard.legalBalls + (delivery.legal ? 1 : 0);
  return {
    ...scoreboard,
    runs,
    wickets: scoreboard.wickets + (delivery.wicket ? 1 : 0),
    legalBalls,
    runRate: getRunRate(runs, legalBalls),
    requiredRate: getRequiredRate(runs, legalBalls, scoreboard.target),
  };
}

export function getBallKind(input: DeliveryInput): BallKind {
  if (input.wicket) return "wicket";
  if (input.extraType === "wide") return "wide";
  if (input.extraType === "no-ball") return "no-ball";
  if (input.extraType === "bye") return "bye";
  if (input.extraType === "leg-bye") return "leg-bye";
  if (input.runsBat === 4) return "four";
  if (input.runsBat === 6) return "six";
  return input.runsBat === 0 ? "dot" : "run";
}

export function bucketForRuns(runs: number): string {
  if (runs <= 3) return "0–3";
  if (runs <= 6) return "4–6";
  if (runs <= 9) return "7–9";
  if (runs <= 13) return "10–13";
  return "14+";
}

export function scorePrediction(bucket: string, actualRuns: number): number {
  const buckets = ["0–3", "4–6", "7–9", "10–13", "14+"];
  const selectedIndex = buckets.indexOf(bucket);
  const actualIndex = buckets.indexOf(bucketForRuns(actualRuns));
  if (selectedIndex < 0 || actualIndex < 0) return 0;
  if (selectedIndex === actualIndex) return 10;
  return Math.abs(selectedIndex - actualIndex) === 1 ? 3 : 0;
}

export function legalDeliveryCount(events: readonly DeliveryInput[]): number {
  return events.reduce((count, event) => count + (event.legal ? 1 : 0), 0);
}
