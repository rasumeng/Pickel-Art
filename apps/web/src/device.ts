/** Opened from the home-screen icon, rather than in a Safari tab. */
export function isInstalled(): boolean {
  return (
    matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/** Safari on an iPad or iPhone, where "Add to Home Screen" installs the app. iPadOS reports itself as a Mac, so check for touch. */
export function canAddToHomeScreen(): boolean {
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  return ios && !isInstalled();
}

export type Diagnosis = "ok" | "device-offline" | "server-down" | "pc-unreachable";

/**
 * Work out why the PC can't be reached, so the app can say what to fix.
 * - The iPad itself has no network.
 * - The address answers but Pickel Art doesn't: Tailscale says 502 when the PC is on but the server isn't running.
 * - Nothing answers: the PC is off or asleep, or Tailscale is off on one of the two devices.
 */
export async function diagnose(): Promise<Diagnosis> {
  if (!navigator.onLine) return "device-offline";
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 5000);
  try {
    const res = await fetch(`/api/health?t=${Date.now()}`, { cache: "no-store", signal: abort.signal });
    if (!res.ok) return "server-down";
    const body = (await res.json().catch(() => null)) as { ok?: boolean } | null;
    return body?.ok ? "ok" : "server-down";
  } catch {
    return "pc-unreachable";
  } finally {
    clearTimeout(timer);
  }
}
