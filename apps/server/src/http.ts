import { createReadStream, promises as fs } from "node:fs";
import http from "node:http";
import path from "node:path";
import { base64ToBytes, compositeRgba, OpError, serializeDoc, stampOps, type Op, type StampInput } from "@pickel/shared";
import { AiError, type AiService } from "./ai/service.ts";
import type { Config } from "./config.ts";
import type { ExportOptions, Exporter } from "./exporter.ts";
import type { Hub } from "./hub.ts";
import { SERVER_VERSION } from "./hub.ts";
import { encodePng } from "./png.ts";
import { NotFoundError, type DocStore } from "./store.ts";
import {
  BadRequestError,
  initDocFromTemplate,
  type SaveTemplateInput,
  type TemplateStore,
} from "./templates.ts";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".png": "image/png",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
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

export function createHttpServer(
  config: Config,
  store: DocStore,
  hub: Hub,
  templates: TemplateStore,
  exporter: Exporter,
  ai?: AiService,
): http.Server {
  const server = http.createServer((req, res) => {
    handle(req, res).catch((err) => {
      if (err instanceof HttpError || err instanceof AiError) return sendJson(res, err.status, { error: err.message });
      if (err instanceof NotFoundError) return sendJson(res, 404, { error: err.message });
      if (err instanceof OpError || err instanceof BadRequestError) return sendJson(res, 400, { error: err.message });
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

    if (parts[0] === "api") return handleApi(req, res, url, parts.slice(1));
    return serveStatic(url.pathname, res);
  }

  async function handleApi(req: http.IncomingMessage, res: http.ServerResponse, url: URL, parts: string[]) {
    const method = req.method ?? "GET";
    const route = `${method} /${parts.map((p, i) => (i % 2 === 1 ? ":" : p)).join("/")}`;
    const [, id, , sub] = parts;
    const body = async <T>() => (await readJson(req)) as T;

    switch (route) {
      case "GET /health":
        return sendJson(res, 200, { ok: true, version: SERVER_VERSION, dataDir: store.dataDir });

      case "GET /docs":
        return sendJson(res, 200, { docs: store.list() });

      case "POST /docs": {
        const b = await body<{ name?: string; project?: string; width?: number; height?: number; template?: string }>();
        const template = b.template ? await templates.get(b.template) : null;
        try {
          const doc = await store.create(
            {
              name: String(b.name ?? template?.name ?? "Untitled"),
              project: b.project === undefined ? undefined : String(b.project),
              width: Number(template?.width ?? b.width ?? 32),
              height: Number(template?.height ?? b.height ?? 32),
            },
            template ? (d) => initDocFromTemplate(d, template) : undefined,
          );
          return sendJson(res, 201, { doc: serializeDoc(doc) });
        } catch (err) {
          throw new HttpError(400, (err as Error).message);
        }
      }

      case "GET /docs/:":
        return sendJson(res, 200, { doc: serializeDoc(await store.get(id!)) });

      case "POST /docs/:/ops": {
        const b = await body<{ ops?: Op[]; author?: string }>();
        if (!Array.isArray(b.ops)) throw new HttpError(400, "Expected { ops: Op[] }");
        const version = await store.applyAll(id!, b.ops, String(b.author ?? "api"));
        return sendJson(res, 200, { version });
      }

      case "POST /docs/:/stamp": {
        const b = await body<StampInput & { template?: string; author?: string }>();
        if (!b.template) throw new HttpError(400, "Expected { template }");
        const doc = await store.get(id!);
        const ops = stampOps(doc, await templates.get(b.template), b);
        const version = await store.applyAll(id!, ops, String(b.author ?? "api"));
        return sendJson(res, 200, { version, opsApplied: ops.length });
      }

      case "GET /docs/:/frames/:": {
        // GET /api/docs/<id>/frames/<frameId|first>.png?scale=8&layers=a,b
        const doc = await store.get(id!);
        const name = sub!.replace(/\.png$/, "");
        const frameId = name === "first" ? doc.frames[0]!.id : name;
        if (!doc.frames.some((f) => f.id === frameId)) throw new NotFoundError(`No frame ${frameId}`);
        const layers = url.searchParams.get("layers")?.split(",").filter(Boolean);
        const scale = Math.min(32, Math.max(1, Number(url.searchParams.get("scale") ?? 1) || 1));
        const png = encodePng(compositeRgba(doc, frameId, layers), doc.width, doc.height, scale);
        res.writeHead(200, { "content-type": "image/png", "cache-control": "no-store" });
        return void res.end(png);
      }

      case "POST /docs/:/export": {
        const b = await body<ExportOptions>();
        const files = await exporter.export(await store.get(id!), b);
        return sendJson(res, 200, { files });
      }

      case "GET /exports/:": {
        const file = exporter.fileFor(id!);
        const stat = await fs.stat(file).catch(() => null);
        if (!stat) throw new NotFoundError(`No export named ${id}`);
        res.writeHead(200, {
          "content-type": MIME[path.extname(file)] ?? "application/octet-stream",
          "content-disposition": url.searchParams.has("inline") ? "inline" : `attachment; filename="${id}"`,
          "cache-control": "no-store",
        });
        createReadStream(file).pipe(res);
        return;
      }

      case "GET /templates":
        return sendJson(res, 200, { templates: await templates.list() });

      case "POST /templates": {
        const b = await body<SaveTemplateInput & { docId?: string }>();
        if (!b.docId) throw new HttpError(400, "Expected { docId, name }");
        const t = await templates.saveFromDoc(await store.get(b.docId), b);
        hub.broadcast({ type: "templatesChanged" });
        const { frames, format: _f, ...summary } = t;
        return sendJson(res, 201, { template: { ...summary, frameCount: frames.length } });
      }

      case "GET /templates/:": {
        const slug = id!.replace(/\.png$/, "");
        const t = await templates.get(slug);
        if (!id!.endsWith(".png")) return sendJson(res, 200, { template: t });
        const scale = Math.min(32, Math.max(1, Number(url.searchParams.get("scale") ?? 1) || 1));
        const frame = Math.min(t.frames.length - 1, Math.max(0, Number(url.searchParams.get("frame") ?? 0) || 0));
        res.writeHead(200, { "content-type": "image/png", "cache-control": "no-store" });
        return void res.end(encodePng(base64ToBytes(t.frames[frame]!), t.width, t.height, scale));
      }

      case "GET /ai":
        return sendJson(res, 200, requireAi().status());

      case "POST /ai": {
        const job = await requireAi().start(await body());
        return sendJson(res, 202, { job });
      }

      case "POST /ai/:/cancel":
        requireAi().cancel(id!);
        return sendJson(res, 200, { ok: true });

      case "DELETE /templates/:":
        await templates.delete(id!);
        hub.broadcast({ type: "templatesChanged" });
        return sendJson(res, 200, { ok: true });
    }
    throw new HttpError(404, `No route ${method} ${url.pathname}`);
  }

  function requireAi(): AiService {
    if (!ai) throw new HttpError(404, "Ask Pickel AI isn't available on this server");
    return ai;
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
