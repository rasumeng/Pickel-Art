import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const studio = `http://127.0.0.1:${process.env.PORT ?? 4321}`;

/**
 * Writes dist/sw.js: the service worker that lets the home-screen app open
 * even when the PC can't be reached. It gets the exact list of files this
 * build produced, and a version made from their contents, so every new build
 * replaces the old cache. Source: src/sw-template.js.
 */
function serviceWorker(): Plugin {
  return {
    name: "pickel-service-worker",
    apply: "build",
    generateBundle(_options, bundle) {
      const publicDir = path.resolve(import.meta.dirname, "public");
      // index.html is written after this hook runs, so it's added by name.
      const files = [...new Set(["index.html", ...Object.keys(bundle), ...readdirSync(publicDir)])].filter((f) => f !== "sw.js").sort();
      const hash = createHash("sha256");
      for (const [name, chunk] of Object.entries(bundle)) {
        hash.update(name);
        hash.update(chunk.type === "chunk" ? chunk.code : chunk.source);
      }
      const template = readFileSync(path.resolve(import.meta.dirname, "src/sw-template.js"), "utf8");
      this.emitFile({
        type: "asset",
        fileName: "sw.js",
        source: template
          .replace('"__VERSION__"', JSON.stringify(hash.digest("hex").slice(0, 12)))
          .replace("[] /* __FILES__ */", JSON.stringify(files.map((f) => `/${f}`))),
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), serviceWorker()],
  server: {
    port: 5173,
    // Allow access through Tailscale Serve (https://<pc>.<tailnet>.ts.net).
    allowedHosts: [".ts.net", "localhost"],
    proxy: {
      "/api": studio,
      "/ws": { target: studio, ws: true },
    },
  },
  build: {
    target: "safari16",
  },
});
