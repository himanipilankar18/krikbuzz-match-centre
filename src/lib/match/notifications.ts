import type { BallEvent } from "./types";

const ALERT_PREF_KEY = "krikbuzz.wicketAlerts";
let swRegistration: ServiceWorkerRegistration | null = null;

export function isNotificationsSupported(): boolean {
  return typeof window !== "undefined" && "Notification" in window;
}

export function getSavedWicketAlertsEnabled(): boolean {
  if (!isNotificationsSupported() || typeof localStorage === "undefined") return false;
  return localStorage.getItem(ALERT_PREF_KEY) === "true" && Notification.permission === "granted";
}

export function setSavedWicketAlertsEnabled(enabled: boolean): void {
  if (typeof localStorage === "undefined") return;
  localStorage.setItem(ALERT_PREF_KEY, enabled ? "true" : "false");
}

export async function ensureServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return null;
  if (swRegistration) return swRegistration;
  try {
    swRegistration = await navigator.serviceWorker.register("/sw.js");
    return swRegistration;
  } catch {
    return null;
  }
}

export async function requestWicketAlertsPermission(): Promise<NotificationPermission | "unsupported"> {
  if (!isNotificationsSupported()) return "unsupported";
  await ensureServiceWorker();
  const permission = Notification.permission === "granted"
    ? "granted"
    : await Notification.requestPermission();
  setSavedWicketAlertsEnabled(permission === "granted");
  return permission;
}

export async function notifyWicket(ball: BallEvent): Promise<void> {
  if (!isNotificationsSupported() || Notification.permission !== "granted") return;
  const title = `WICKET! ${ball.batter} is out`;
  const score = `${ball.scoreboard.battingTeam.short} ${ball.scoreboard.runs}/${ball.scoreboard.wickets} (${ball.over}.${ball.ballInOver} ov)`;
  const body = ball.commentary ? `${score} — ${ball.commentary}` : `${score}${ball.dismissal ? ` · ${ball.dismissal}` : ""}`;
  const options: NotificationOptions = {
    body,
    tag: `wicket-${ball.seq}`,
    data: { url: "/match?tab=live" },
  };

  try {
    const reg = await ensureServiceWorker();
    if (reg && "showNotification" in reg) {
      await reg.showNotification(title, options);
      return;
    }
    new Notification(title, options);
  } catch {
    // Ignore notification errors in restricted contexts
  }
}
