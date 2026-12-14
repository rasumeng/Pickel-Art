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
const server = createHttpServer(config, store, hub, templates, exporter);

server.on("error", (err: NodeJS.ErrnoException) => {
  if (err.code !== "EADDRINUSE") throw err;
  console.error(`Port ${config.port} is in use. Pickel Art is probably already running: http://${config.host}:${config.port}`);
  process.exit(1);
});

server.listen(config.port, config.host, () => {
  console.log(`Pickel Art studio server on http://${config.host}:${config.port}`);
  console.log(`Saving projects to ${store.projectsDir}`);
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
