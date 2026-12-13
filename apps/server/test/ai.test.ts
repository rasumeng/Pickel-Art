import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { celKey, type AiJob, type SerializedDoc } from "@pickel/shared";
import { apiRunner } from "../src/ai/apiEngine.ts";
import { claudeCodeRunner, findClaude } from "../src/ai/claudeCode.ts";
import { AiService, type AiRunner } from "../src/ai/service.ts";
import { createHttpServer } from "../src/http.ts";
import { Hub } from "../src/hub.ts";
import { DocStore } from "../src/store.ts";
import { TemplateStore } from "../src/templates.ts";
import { Exporter } from "../src/exporter.ts";

let dir: string;
let base: string;
let store: DocStore;
let jobs: AiJob[];
let close: () => Promise<void>;

async function boot(opts: { env?: NodeJS.ProcessEnv; runners?: Partial<Record<"claude-code" | "api", AiRunner>> }) {
  store = new DocStore(dir, 10);
  await store.init();
  const hub = new Hub(store);
  jobs = [];
  const ai = new AiService({ store, studioUrl: () => base, broadcast: (j) => jobs.push(j), env: opts.env ?? {}, runners: opts.runners });
  const server = createHttpServer(
    { host: "127.0.0.1", port: 0, dataDir: dir, webDist: path.join(dir, "none") },
    store,
    hub,
    new TemplateStore(path.join(dir, "templates")),
    new Exporter(path.join(dir, "exports")),
    ai,
  );
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = async () => {
    hub.close();
    await new Promise((r) => server.close(r));
    await store.flushAll();
  };
}

async function api<T>(method: string, p: string, body?: unknown): Promise<{ status: number; json: T }> {
  const res = await fetch(`${base}/api${p}`, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: (await res.json()) as T };
}

const createDoc = async () => (await api<{ doc: SerializedDoc }>("POST", "/docs", { name: "Blob", project: "Test", width: 8, height: 8 })).json.doc;
const until = async (fn: () => boolean) => {
  for (let i = 0; i < 200 && !fn(); i++) await new Promise((r) => setTimeout(r, 10));
  expect(fn()).toBe(true);
};
const lastJob = () => jobs[jobs.length - 1]!;

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "pickel-ai-test-"));
});
afterEach(async () => {
  await close?.();
  await rm(dir, { recursive: true, force: true });
});

describe("AiService", () => {
  it("explains how to set up when no engine is available", async () => {
    await boot({ env: { PATH: "" } });
    const { json } = await api<{ engines: string[]; hints: string[] }>("GET", "/ai");
    expect(json.engines).toEqual([]);
    expect(json.hints.join(" ")).toMatch(/Claude Code/);
    const doc = await createDoc();
    expect((await api("POST", "/ai", { prompt: "hi", docId: doc.id })).status).toBe(503);
  });

  it("prefers Claude Code, falls back to the API, and honors PICKEL_AI", async () => {
    const fake: AiRunner = async () => "";
    await boot({ runners: { "claude-code": fake }, env: { ANTHROPIC_API_KEY: "x" } });
    expect((await api<{ engines: string[] }>("GET", "/ai")).json.engines).toEqual(["claude-code", "api"]);
    await close();
    await boot({ runners: { "claude-code": fake }, env: { PICKEL_AI: "api" } });
    expect((await api<{ engines: string[] }>("GET", "/ai")).json.engines).toEqual(["api"]);
  });

  it("runs a request, streams progress and passes the canvas context", async () => {
    let seen = "";
    await boot({
      runners: {
        api: async ({ prompt, emit, studioUrl }) => {
          seen = prompt;
          expect(studioUrl).toBe(base);
          emit({ kind: "tool", text: "Drawing" });
          return "Drew a blob.";
        },
      },
    });
    const doc = await createDoc();
    const { status, json } = await api<{ job: AiJob }>("POST", "/ai", { prompt: "draw a blob", docId: doc.id, frameId: doc.frames[0]!.id });
    expect(status).toBe(202);
    expect(json.job.engine).toBe("api");
    await until(() => lastJob().state === "done");
    expect(lastJob().log.map((l) => l.text)).toContain("Drawing");
    expect(lastJob().reply).toBe("Drew a blob.");
    expect(seen).toContain(`canvas "Test/Blob" (id ${doc.id}, 8x8)`);
    expect(seen).toContain("frame 1 of 1");
    expect(seen).toContain("Their request: draw a blob");
    expect((await api<{ job: AiJob }>("GET", "/ai")).json.job?.state).toBe("done");
  });

  it("runs one request at a time and can stop it", async () => {
    let aborted = false;
    await boot({
      runners: {
        api: ({ signal }) =>
          new Promise((_, reject) =>
            signal.addEventListener("abort", () => {
              aborted = true;
              reject(new Error("aborted"));
            }),
          ),
      },
    });
    const doc = await createDoc();
    const { json } = await api<{ job: AiJob }>("POST", "/ai", { prompt: "one", docId: doc.id });
    expect((await api<{ error: string }>("POST", "/ai", { prompt: "two", docId: doc.id })).status).toBe(409);
    await api("POST", `/ai/${json.job.id}/cancel`);
    await until(() => lastJob().state === "cancelled");
    expect(aborted).toBe(true);
    expect((await api("POST", "/ai", { prompt: "three", docId: doc.id })).status).toBe(202);
  });

  it("reports engine failures and rejects bad requests", async () => {
    await boot({ runners: { api: async () => Promise.reject(new Error("no credit")) } });
    const doc = await createDoc();
    expect((await api("POST", "/ai", { prompt: "  ", docId: doc.id })).status).toBe(400);
    expect((await api("POST", "/ai", { prompt: "x", docId: "doc_missing" })).status).toBe(404);
    await api("POST", "/ai", { prompt: "x", docId: doc.id });
    await until(() => lastJob().state === "error");
    expect(lastJob().error).toBe("no credit");
  });
});

describe("Claude Code engine", () => {
  it("finds claude on PATH, including claude.cmd on Windows", async () => {
    await writeFile(path.join(dir, "claude.cmd"), "");
    expect(findClaude({ PATH: dir }, "win32")).toBe(path.join(dir, "claude.cmd"));
    expect(findClaude({ PATH: dir }, "linux")).toBeNull();
    expect(findClaude({ PICKEL_CLAUDE_BIN: path.join(dir, "claude.cmd") })).toBe(path.join(dir, "claude.cmd"));
  });

  it("runs claude -p with only the pickel-art MCP server and parses its stream", async () => {
    // A stand-in for the claude CLI: records how it was called and prints stream-json.
    const fake = path.join(dir, "claude");
    const record = path.join(dir, "record.json");
    await writeFile(
      fake,
      `#!${process.execPath}
const fs = require("fs");
let stdin = "";
process.stdin.on("data", (d) => (stdin += d));
process.stdin.on("end", () => {
  const args = process.argv.slice(2);
  const mcp = JSON.parse(fs.readFileSync(args[args.indexOf("--mcp-config") + 1], "utf8"));
  fs.writeFileSync(${JSON.stringify(record)}, JSON.stringify({ args, stdin, mcp, cwd: process.cwd() }));
  const out = (o) => console.log(JSON.stringify(o));
  out({ type: "system", subtype: "init", mcp_servers: [{ name: "pickel-art", status: "connected" }] });
  out({ type: "assistant", message: { content: [{ type: "text", text: "Let me look." }, { type: "tool_use", name: "mcp__pickel-art__view_canvas", input: {} }] } });
  out({ type: "user", message: { content: [{ type: "tool_result", content: "ok" }] } });
  out({ type: "assistant", message: { content: [{ type: "tool_use", name: "mcp__pickel-art__draw_sprite", input: {} }] } });
  out({ type: "result", subtype: "success", is_error: false, result: "Drew a mushroom." });
});
`,
    );
    await chmod(fake, 0o755);
    const log: string[] = [];
    const reply = await claudeCodeRunner(fake)({
      prompt: "draw a mushroom",
      studioUrl: "http://127.0.0.1:9",
      signal: new AbortController().signal,
      emit: (e) => log.push(`${e.kind}:${e.text}`),
    });
    expect(reply).toBe("Drew a mushroom.");
    expect(log).toEqual(["info:Claude Code is running. Thinking…", "text:Let me look.", "tool:Looking at the canvas", "tool:Drawing"]);
    const rec = JSON.parse(await readFile(record, "utf8"));
    expect(rec.stdin).toBe("draw a mushroom");
    expect(rec.args).toEqual(expect.arrayContaining(["-p", "--strict-mcp-config", "--allowedTools", "mcp__pickel-art", "--permission-mode", "dontAsk"]));
    expect(rec.mcp.mcpServers["pickel-art"].env.PICKEL_URL).toBe("http://127.0.0.1:9");
    expect(rec.mcp.mcpServers["pickel-art"].args[0]).toMatch(/apps[\\/]mcp[\\/]bin\.mjs$/);
  });

  it("reports a run that prints nothing and exits", async () => {
    const fake = path.join(dir, "claude");
    await writeFile(fake, `#!${process.execPath}\nprocess.stdin.resume();process.stdin.on("end",()=>process.exit(0));\n`);
    await chmod(fake, 0o755);
    const run = claudeCodeRunner(fake)({ prompt: "x", studioUrl: "http://x", signal: new AbortController().signal, emit: () => {} });
    await expect(run).rejects.toThrow(/without saying anything/);
  });

  it("surfaces a failed run", async () => {
    const fake = path.join(dir, "claude");
    await writeFile(fake, `#!${process.execPath}\nprocess.stdin.resume();process.stdin.on("end",()=>{console.error("Not logged in. Run claude /login");process.exit(1)});\n`);
    await chmod(fake, 0o755);
    const run = claudeCodeRunner(fake)({ prompt: "x", studioUrl: "http://x", signal: new AbortController().signal, emit: () => {} });
    await expect(run).rejects.toThrow(/Not logged in/);
  });
});

describe("Claude API engine", () => {
  it("drives the real drawing tools through the SDK's tool loop", async () => {
    await boot({});
    const doc = await createDoc();
    const layerId = doc.layers[0]!.id;
    const frameId = doc.frames[0]!.id;

    // A fake Messages API: first asks to view the canvas, then to draw, then replies.
    const requests: { body: any; headers: http.IncomingHttpHeaders }[] = [];
    const turns = [
      { tool: "view_canvas", input: { canvas: doc.id } },
      { tool: "draw_pixels", input: { canvas: doc.id, pixels: [{ x: 1, y: 2, color: "#ff0000" }] } },
      { text: "I drew a red pixel." },
    ];
    const fakeApi = http.createServer(async (req, res) => {
      let raw = "";
      for await (const c of req) raw += c;
      requests.push({ body: JSON.parse(raw), headers: req.headers });
      const turn = turns[requests.length - 1]!;
      const events: [string, unknown][] = [
        ["message_start", { type: "message_start", message: { id: `msg_${requests.length}`, type: "message", role: "assistant", model: "claude-opus-5-5", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 0 } } }],
      ];
      if ("tool" in turn) {
        events.push(
          ["content_block_start", { type: "content_block_start", index: 0, content_block: { type: "tool_use", id: `toolu_${requests.length}`, name: turn.tool, input: {} } }],
          ["content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: JSON.stringify(turn.input) } }],
        );
      } else {
        events.push(
          ["content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }],
          ["content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: turn.text } }],
        );
      }
      events.push(
        ["content_block_stop", { type: "content_block_stop", index: 0 }],
        ["message_delta", { type: "message_delta", delta: { stop_reason: "tool" in turn ? "tool_use" : "end_turn", stop_sequence: null }, usage: { output_tokens: 5 } }],
        ["message_stop", { type: "message_stop" }],
      );
      res.writeHead(200, { "content-type": "text/event-stream" });
      for (const [name, data] of events) res.write(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);
      res.end();
    });
    await new Promise<void>((r) => fakeApi.listen(0, "127.0.0.1", r));
    const client = new Anthropic({ apiKey: "test", baseURL: `http://127.0.0.1:${(fakeApi.address() as AddressInfo).port}` });

    const log: string[] = [];
    try {
      const reply = await apiRunner({ client })({ prompt: "draw", studioUrl: base, signal: new AbortController().signal, emit: (e) => log.push(e.text) });
      expect(reply).toBe("I drew a red pixel.");
    } finally {
      fakeApi.close();
    }
    expect(log).toEqual(["Looking at the canvas", "Drawing pixels"]);

    // The pixel really landed on the canvas.
    const cel = (await store.get(doc.id)).cels.get(celKey(frameId, layerId))!;
    expect([...cel.slice((2 * 8 + 1) * 4, (2 * 8 + 1) * 4 + 4)]).toEqual([255, 0, 0, 255]);

    const first = requests[0]!;
    expect(first.body.model).toBe("claude-opus-5-5");
    expect(first.body.fallbacks).toBe("default");
    expect(String(first.headers["anthropic-beta"])).toContain("server-side-fallback-2026-07-01");
    expect(first.body.system).toMatch(/Pickel Art is a pixel art studio/);
    expect(first.body.tools.map((t: { name: string }) => t.name)).toEqual(expect.arrayContaining(["view_canvas", "draw_sprite", "add_frame"]));
    expect(first.body.tools.every((t: { eager_input_streaming?: boolean }) => t.eager_input_streaming)).toBe(true);
    // view_canvas's result went back as an image the model can see.
    const result = requests[1]!.body.messages.at(-1).content[0];
    expect(result.type).toBe("tool_result");
    expect(result.content.some((c: { type: string }) => c.type === "image")).toBe(true);
  });
});
