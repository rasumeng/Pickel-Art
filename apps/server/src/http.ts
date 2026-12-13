import { createReadStream, promises as fs } from "node:fs";
import http from "node:http";
import path from "node:path";
import { OpError, serializeDoc, type Op } from "@pickel/shared";
import type { Config } from "./config.ts";
import type { Hub } from "./hub.ts";
import { SERVER_VERSION } from "./hub.ts";
import { NotFoundError, type DocStore } from "./store.ts";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

function sendJson(res: http.ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}

async function readJson(req: http.IncomingMessage, limit = 8 * 1024 * 1024): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > limit) throw new HttpError(413, "Request body too large");
    chunks.push(chunk as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  } catch {
    throw new HttpError(400, "Invalid JSON body");
  }
}

export function createHttpServer(config: Config, store: DocStore, hub: Hub): http.Server {
  const server = http.createServer((req, res) => {
    handle(req, res).catch((err) => {
      if (err instanceof HttpError) return sendJson(res, err.status, { error: err.message });
      if (err instanceof NotFoundError) return sendJson(res, 404, { error: err.message });
      if (err instanceof OpError) return sendJson(res, 400, { error: err.message });
      console.error(err);
      sendJson(res, 500, { error: "Internal server error" });
    });
  });

  server.on("upgrade", (req, socket, head) => {
    if (new URL(req.url ?? "/", "http://x").pathname === "/ws") hub.handleUpgrade(req, socket, head);
    else socket.destroy();
  });

  async function handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", "http://x");
    const parts = url.pathname.split("/").filter(Boolean);

    if (parts[0] === "api") {
      const [, resource, id, sub] = parts;
      const method = req.method ?? "GET";

      if (resource === "health" && method === "GET") {
        return sendJson(res, 200, { ok: true, version: SERVER_VERSION, dataDir: store.dataDir });
      }
      if (resource === "docs" && !id && method === "GET") {
        return sendJson(res, 200, { docs: store.list() });
      }
      if (resource === "docs" && !id && method === "POST") {
        const body = (await readJson(req)) as { name?: string; width?: number; height?: number };
        try {
          const doc = await store.create({
            name: String(body.name ?? "Untitled"),
            width: Number(body.width ?? 32),
            height: Number(body.height ?? 32),
          });
          return sendJson(res, 201, { doc: serializeDoc(doc) });
        } catch (err) {
          throw new HttpError(400, (err as Error).message);
        }
      }
      if (resource === "docs" && id && !sub && method === "GET") {
        return sendJson(res, 200, { doc: serializeDoc(await store.get(id)) });
      }
      if (resource === "docs" && id && sub === "ops" && method === "POST") {
        const body = (await readJson(req)) as { ops?: Op[]; author?: string };
        if (!Array.isArray(body.ops)) throw new HttpError(400, "Expected { ops: Op[] }");
        const author = String(body.author ?? "api");
        let version = 0;
        for (const op of body.ops) version = await store.apply(id, op, author);
        return sendJson(res, 200, { version });
      }
      throw new HttpError(404, `No route ${method} ${url.pathname}`);
    }

    return serveStatic(url.pathname, res);
  }

  async function serveStatic(pathname: string, res: http.ServerResponse): Promise<void> {
    const root = config.webDist;
    let file = path.normalize(path.join(root, decodeURIComponent(pathname)));
    if (file !== root && !file.startsWith(root + path.sep)) throw new HttpError(403, "Forbidden");
    let stat = await fs.stat(file).catch(() => null);
    if (!stat || stat.isDirectory()) {
      // Single-page app: fall back to index.html.
      file = path.join(root, "index.html");
      stat = await fs.stat(file).catch(() => null);
      if (!stat) {
        res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
        res.end("Pickel Art studio server is running. Build the web app with `npm run build`, or use `npm run dev`.");
        return;
      }
    }
    const ext = path.extname(file);
    res.writeHead(200, {
      "content-type": MIME[ext] ?? "application/octet-stream",
      "cache-control": file.includes(`${path.sep}assets${path.sep}`) ? "public, max-age=31536000, immutable" : "no-cache",
    });
    createReadStream(file).pipe(res);
  }

  return server;
}
