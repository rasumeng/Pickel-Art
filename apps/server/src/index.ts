import type { AddressInfo } from "node:net";
import { AiService } from "./ai/service.ts";
import { loadConfig } from "./config.ts";
import { Exporter } from "./exporter.ts";
import { createHttpServer } from "./http.ts";
import { Hub } from "./hub.ts";
import { DocStore } from "./store.ts";
import { TemplateStore } from "./templates.ts";
import path from "node:path";

const config = loadConfig();
const store = new DocStore(config.dataDir);
await store.init();
const hub = new Hub(store);
const templates = new TemplateStore(path.join(config.dataDir, "templates"));
const exporter = new Exporter(path.join(config.dataDir, "exports"));
const ai = new AiService({
  store,
  // The drawing tools talk to this server over loopback, whichever interface it listens on.
  studioUrl: () => `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
  broadcast: (job) => hub.broadcast({ type: "aiJob", job }),
});
const server = createHttpServer(config, store, hub, templates, exporter, ai);

server.listen(config.port, config.host, () => {
  console.log(`Pickel Art studio server on http://${config.host}:${config.port}`);
  console.log(`Saving projects to ${store.projectsDir}`);
  const { defaultEngine, hints } = ai.status();
  console.log(defaultEngine ? `Ask Pickel AI: using ${defaultEngine === "claude-code" ? "Claude Code" : `the Claude API (${ai.model})`}` : `Ask Pickel AI: off. ${hints.join(" ")}`);
});

let shuttingDown = false;
async function shutdown(): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log("Saving and shutting down...");
  hub.close();
  server.close();
  await store.flushAll();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
