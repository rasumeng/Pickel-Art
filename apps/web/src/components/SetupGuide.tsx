import { Check, Monitor, Tablet, X } from "lucide-react";
import type { ReactNode } from "react";
import { isInstalled } from "../device.ts";
import { useSync } from "../useSync.ts";

function Status({ ok, children }: { ok: boolean; children: ReactNode }) {
  return (
    <li className={ok ? "ok" : "todo"}>
      {ok ? <Check /> : <X />} {children}
    </li>
  );
}

/** The whole setup, in the app, so it's there on the iPad when something needs fixing. */
export function SetupGuide() {
  const sync = useSync();
  const installed = isInstalled();
  const address = `${location.protocol}//${location.host}`;

  return (
    <div className="page guide">
      <div>
        <section>
          <h2>Setup guide</h2>
          <p>
            Pickel Art has two halves. <strong>Your PC</strong> runs the studio server, which keeps every project as files in{" "}
            <code>Documents\PickelArt</code> and lets Claude draw. <strong>This iPad</strong> is where you draw. It reaches the PC
            privately through Tailscale, so nothing goes through anyone else's server.
          </p>
          <ul className="guide-status">
            <Status ok={sync.state === "online"}>
              {sync.state === "online" ? "Connected to your PC" : "Not connected to your PC right now"}
            </Status>
            <Status ok={installed}>{installed ? "Opened from the home screen" : "Not on the home screen yet (step 3 on the iPad)"}</Status>
          </ul>
          <p className="small">
            This app's address: <code>{address}</code>
          </p>
        </section>

        <section>
          <h3>
            <Monitor /> On your PC, once
          </h3>
          <ol>
            <li>
              Install <strong>Node.js 22 or newer</strong> from nodejs.org.
            </li>
            <li>
              Get Pickel Art: <code>git clone https://github.com/rasumeng/Pickel-Art</code>, or download the ZIP from GitHub and unzip it.
            </li>
            <li>
              Double-click <code>start.cmd</code> in that folder. It installs what's missing, builds the app, starts the server and shows a
              QR code for the iPad.
              Check it works on the PC at <code>http://127.0.0.1:4321</code>.
            </li>
            <li>
              Double-click <code>autostart.cmd</code>. Pickel Art now starts by itself, in a minimized window, whenever you sign in to
              Windows. Run it again to turn that off. To see the iPad QR code again, run <code>node scripts/ipad-qr.mjs --popup</code>.
            </li>
            <li>
              Install <strong>Tailscale</strong> from tailscale.com and sign in. In the Tailscale admin console's DNS page, turn on{" "}
              <strong>MagicDNS</strong> and <strong>HTTPS certificates</strong>.
            </li>
            <li>
              In a terminal, run <code>tailscale serve --bg 4321</code>. It prints your app's address, like{" "}
              <code>https://your-pc.tailnet-name.ts.net</code>. Tailscale remembers this, so it's a one-time step.
            </li>
            <li>
              Optional: so the iPad can always reach it, stop the PC sleeping while it's plugged in (Settings &gt; System &gt; Power).
            </li>
          </ol>
        </section>

        <section>
          <h3>
            <Tablet /> On your iPad, once
          </h3>
          <ol>
            <li>Install the Tailscale app from the App Store, sign in with the same account, and turn it on.</li>
            <li>
              On the PC, double-click <code>start.cmd</code>. It pops up a QR code: scan it with the iPad's Camera and tap the link. Or
              type the address from step 6 into Safari.
            </li>
            <li>
              Tap Share, then <strong>Add to Home Screen</strong>.
            </li>
            <li>Open Pickel Art from the home screen. From now on it connects to your PC by itself.</li>
          </ol>
        </section>

        <section>
          <h3>Every day</h3>
          <p>
            Turn on the PC and open the app. If the PC is off, asleep or Pickel Art isn't running, the app still opens and tells you
            which one it is, then connects as soon as it can.
          </p>
          <p>
            <strong>Updates:</strong> on the PC, run <code>git pull</code> in the Pickel-Art folder and restart it (close its window,
            then double-click <code>start.cmd</code>). The iPad picks up the new version the next time you open the app.
          </p>
        </section>

        <section>
          <h3>If it won't connect</h3>
          <ul>
            <li>
              <strong>"Can't reach your PC":</strong> the PC is off or asleep, or Tailscale is off on the iPad or the PC.
            </li>
            <li>
              <strong>"Pickel Art isn't running":</strong> the PC is reachable but the server isn't on. Double-click{" "}
              <code>start.cmd</code>, or check its window for an error.
            </li>
            <li>
              <strong>Safari says the address can't be found:</strong> turn Tailscale on in the iPad's Tailscale app, then try again.
            </li>
            <li>
              On the PC, <code>tailscale serve status</code> shows the address the iPad should use.
            </li>
          </ul>
          <p>
            <a className="button" href="#">
              Back to projects
            </a>
          </p>
        </section>
      </div>
    </div>
  );
}
