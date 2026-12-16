import { CircleHelp, Monitor, RefreshCw, ServerOff, WifiOff } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { diagnose, type Diagnosis } from "../device.ts";
import { useSync } from "../useSync.ts";

/** How long the PC can be away before this screen covers the app. Short blips just show in the status pill. */
const GRACE_MS = 3000;

const ADVICE: Record<Exclude<Diagnosis, "ok">, { icon: ReactNode; title: string; steps: string[] }> = {
  "device-offline": {
    icon: <WifiOff />,
    title: "This iPad is offline",
    steps: ["Connect the iPad to Wi-Fi.", "Pickel Art reconnects by itself as soon as it can."],
  },
  "server-down": {
    icon: <ServerOff />,
    title: "Your PC is on, but Pickel Art isn't running",
    steps: [
      "On the PC, double-click start.cmd in the Pickel-Art folder.",
      "To never do this again, run autostart.cmd once so it starts when you sign in.",
    ],
  },
  "pc-unreachable": {
    icon: <Monitor />,
    title: "Can't reach your PC",
    steps: [
      "Make sure the PC is on and awake, and that you're signed in.",
      "Open the Tailscale app on this iPad and check it's connected.",
      "Check Tailscale is running on the PC too (its icon is in the taskbar tray).",
    ],
  },
};

/**
 * Covers the app while the PC can't be reached, says what's most likely wrong,
 * and goes away by itself the moment the connection comes back.
 */
export function ConnectionScreen() {
  const sync = useSync();
  const [now, setNow] = useState(Date.now());
  const [diagnosis, setDiagnosis] = useState<Diagnosis | null>(null);
  const [checking, setChecking] = useState(false);
  const away = sync.state !== "online" && sync.offlineSince !== null && now - sync.offlineSince >= GRACE_MS;

  useEffect(() => {
    if (sync.state === "online") return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [sync.state]);

  async function check() {
    setChecking(true);
    sync.reconnectNow();
    setDiagnosis(await diagnose());
    setChecking(false);
  }

  useEffect(() => {
    if (!away) {
      setDiagnosis(null);
      return;
    }
    void check();
    const t = setInterval(() => void check(), 15_000);
    return () => clearInterval(t);
  }, [away]);

  if (!away) return null;
  // The server answers but the live connection hasn't come back yet: keep waiting quietly.
  const advice = ADVICE[diagnosis === "ok" || diagnosis === null ? "pc-unreachable" : diagnosis];

  return (
    <div className="modal-backdrop connection-screen" role="alertdialog" aria-labelledby="conn-title">
      <div className="modal">
        <div className="conn-icon">{advice.icon}</div>
        <h2 id="conn-title">{diagnosis === null ? "Looking for your PC…" : advice.title}</h2>
        {diagnosis !== null && (
          <ol>
            {advice.steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
        )}
        <p className="small">
          {sync.everConnected
            ? "Anything you drew before this was saved. Changes made now won't be, so wait for the connection."
            : "Your art lives on your PC, so the app needs it to open your projects."}{" "}
          It keeps trying by itself.
        </p>
        <div className="modal-actions">
          <a className="button" href="#/setup">
            <CircleHelp /> Setup guide
          </a>
          <button className="primary" onClick={() => void check()} disabled={checking}>
            <RefreshCw /> {checking ? "Checking…" : "Try again"}
          </button>
        </div>
      </div>
    </div>
  );
}
