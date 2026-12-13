import { loadConfig } from "./config.ts";
import { createHttpServer } from "./http.ts";
import { Hub } from "./hub.ts";
import { DocStore } from "./store.ts";

const config = loadConfig();
const store = new DocStore(config.dataDir);
await store.init();
const hub = new Hub(store);
const server = createHttpServer(config, store, hub);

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
