// Shows a QR code for opening Pickel Art on the iPad.
//
//   node scripts/ipad-qr.mjs          print it in this terminal
//   node scripts/ipad-qr.mjs --popup  also open it in a browser window
//
// The address comes from Tailscale at run time (this PC's MagicDNS name), so
// nothing about your network is stored in the repo.
import { execFile } from "node:child_process";
import { writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import QRCode from "qrcode";

const run = promisify(execFile);
const popup = process.argv.includes("--popup");

/** Tailscale's CLI is on PATH after a normal install, but not always in a fresh terminal. */
const TAILSCALE = ["tailscale", "C:\\Program Files\\Tailscale\\tailscale.exe"];

async function tailscale(...args) {
  for (const bin of TAILSCALE) {
    try {
      return JSON.parse((await run(bin, args, { windowsHide: true, timeout: 10_000 })).stdout);
    } catch (err) {
      if (err.code !== "ENOENT") throw err;
    }
  }
  return null;
}

async function findAddress() {
  let status;
  try {
    status = await tailscale("status", "--json");
  } catch {
    return { problem: "Tailscale is installed but isn't running or signed in. Open Tailscale on this PC and sign in." };
  }
  if (!status) return { problem: "Tailscale isn't installed on this PC. See the Setup guide (docs/guide.md)." };
  const name = status.Self?.DNSName?.replace(/\.$/, "");
  if (!name || status.BackendState !== "Running") {
    return { problem: "Tailscale isn't connected. Open Tailscale on this PC and sign in." };
  }
  const serve = await tailscale("serve", "status", "--json").catch(() => null);
  const serving = serve && Object.keys(serve.Web ?? serve.TCP ?? {}).length > 0;
  return {
    url: `https://${name}`,
    warning: serving ? null : "Tailscale isn't sharing Pickel Art yet. Run this once: tailscale serve --bg 4321",
  };
}

function openFile(file) {
  const [cmd, args] =
    process.platform === "win32"
      ? ["cmd", ["/c", "start", "", file]]
      : process.platform === "darwin"
        ? ["open", [file]]
        : ["xdg-open", [file]];
  execFile(cmd, args, { windowsHide: true }, () => {});
}

const page = (url, svg, warning) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Open Pickel Art on your iPad</title>
<style>
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #c9d8c0; color: #15281d;
         font: 18px/1.45 system-ui, sans-serif; }
  main { display: flex; gap: 40px; align-items: center; max-width: 880px; padding: 32px; background: #f7faf3;
         border: 6px solid #fff; box-shadow: 0 6px 0 #a3b699; }
  .qr { width: 300px; flex-shrink: 0; image-rendering: pixelated; }
  h1 { margin: 0 0 12px; font-size: 30px; }
  ol { padding-left: 22px; margin: 0 0 16px; }
  code { background: #e1eada; padding: 2px 6px; border-radius: 4px; user-select: all; }
  .warn { background: #fbe9c8; padding: 10px 12px; border-left: 4px solid #b9770e; }
</style></head>
<body><main>
  <div class="qr">${svg}</div>
  <div>
    <h1>Open Pickel Art on your iPad</h1>
    <ol>
      <li>Turn on Tailscale on the iPad.</li>
      <li>Point the iPad's Camera at this code and tap the link.</li>
      <li>In Safari, tap Share, then <b>Add to Home Screen</b>.</li>
    </ol>
    <p>Or type: <code>${url}</code></p>
    ${warning ? `<p class="warn">${warning}</p>` : ""}
    <p>You can close this window.</p>
  </div>
</main></body></html>
`;

const found = await findAddress();
console.log("");
if (!found.url) {
  console.log(`  iPad link: ${found.problem}`);
  console.log("");
  process.exit(0); // Never stop Pickel Art from starting because of this.
}

console.log("  Open Pickel Art on your iPad: scan this with the iPad's Camera");
console.log(`  (Tailscale must be on), or type ${found.url}`);
console.log("");
console.log((await QRCode.toString(found.url, { type: "terminal", small: true })).replace(/^/gm, "  "));
if (found.warning) console.log(`  ${found.warning}\n`);

if (popup) {
  const svg = await QRCode.toString(found.url, { type: "svg", margin: 2, color: { dark: "#15281d", light: "#f7faf3" } });
  const file = path.join(os.tmpdir(), "pickel-art-ipad.html");
  await writeFile(file, page(found.url, svg, found.warning));
  openFile(file);
}
