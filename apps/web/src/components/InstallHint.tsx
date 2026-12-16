import { Share, SquarePlus, X } from "lucide-react";
import { useState } from "react";
import { canAddToHomeScreen } from "../device.ts";

const KEY = "pickel.installHintDismissed";

/** In Safari on an iPad, shows how to put the app on the home screen. */
export function InstallHint() {
  const [hidden, setHidden] = useState(() => !canAddToHomeScreen() || localStorage.getItem(KEY) === "1");
  if (hidden) return null;
  return (
    <aside className="install-hint">
      <SquarePlus />
      <p>
        <strong>Install Pickel Art on this iPad.</strong> Tap <Share aria-label="Share" /> in Safari's toolbar, then{" "}
        <strong>Add to Home Screen</strong>. It opens full screen and connects to your PC by itself.{" "}
        <a href="#/setup">How it works</a>
      </p>
      <button
        aria-label="Hide"
        onClick={() => {
          localStorage.setItem(KEY, "1");
          setHidden(true);
        }}
      >
        <X />
      </button>
    </aside>
  );
}
