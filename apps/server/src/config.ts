import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

export interface Config {
  host: string;
  port: number;
  /** Where projects and templates are saved on this computer. */
  dataDir: string;
  /** Built iPad app, served at / when it exists. */
  webDist: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    // Localhost only by default: Tailscale Serve (or the Vite dev proxy) is the
    // way in from the iPad. Set HOST=0.0.0.0 to expose it on your LAN.
    host: env.HOST ?? "127.0.0.1",
    port: Number(env.PORT ?? 4321),
    dataDir: path.resolve(env.PICKEL_DATA_DIR ?? path.join(os.homedir(), "Documents", "PickelArt")),
    webDist: path.resolve(here, "../../web/dist"),
  };
}
