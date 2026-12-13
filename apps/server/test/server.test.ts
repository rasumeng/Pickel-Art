import { mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import type { ServerMessage, SerializedDoc, TemplateSummary } from "@pickel/shared";
import { createHttpServer } from "../src/http.ts";
import { Hub } from "../src/hub.ts";
import { DocStore } from "../src/store.ts";
import { TemplateStore } from "../src/templates.ts";
import { Exporter } from "../src/exporter.ts";

let dir: string;
let base: string;
let close: () => Promise<void>;
let store: DocStore;

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "pickel-"));
  store = new DocStore(dir, 10);
  await store.init();
  const hub = new Hub(store);
  const server = createHttpServer({ host: "127.0.0.1", port: 0, dataDir: dir, webDist: path.join(dir, "none") }, store, hub, new TemplateStore(path.join(dir, "templates")), new Exporter(path.join(dir, "exports")));
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = async () => {
    hub.close();
    await new Promise((r) => server.close(r));
    await store.flushAll();
  };
});

afterEach(async () => {
  await close();
  await rm(dir, { recursive: true, force: true });
});

async function createDoc(): Promise<SerializedDoc> {
  const res = await fetch(`${base}/api/docs`, {
    method: "POST",
    body: JSON.stringify({ name: "Test", width: 8, height: 8 }),
  });
  expect(res.status).toBe(201);
  return ((await res.json()) as { doc: SerializedDoc }).doc;
}

function connect(): Promise<{ ws: WebSocket; next: (type: ServerMessage["type"]) => Promise<ServerMessage> }> {
  const ws = new WebSocket(`${base.replace("http", "ws")}/ws`);
  const queue: ServerMessage[] = [];
  const waiters: (() => void)[] = [];
  ws.on("message", (d) => {
    queue.push(JSON.parse(d.toString()));
    waiters.splice(0).forEach((w) => w());
  });
  const next = async (type: ServerMessage["type"]): Promise<ServerMessage> => {
    for (;;) {
      const i = queue.findIndex((m) => m.type === type);
      if (i >= 0) return queue.splice(i, 1)[0]!;
      await new Promise<void>((r) => waiters.push(r));
    }
  };
  return new Promise((resolve) => ws.on("open", () => resolve({ ws, next })));
}

describe("studio server", () => {
  it("creates, lists and saves documents to disk", async () => {
    const doc = await createDoc();
    const list = (await (await fetch(`${base}/api/docs`)).json()) as { docs: { id: string }[] };
    expect(list.docs.map((d) => d.id)).toContain(doc.id);
    const file = JSON.parse(await readFile(path.join(dir, "projects", "Test", "Test.json"), "utf8"));
    expect(file.format).toBe("pickel-art/1");
  });

  it("rejects bad sizes", async () => {
    const res = await fetch(`${base}/api/docs`, { method: "POST", body: JSON.stringify({ width: 0, height: 8 }) });
    expect(res.status).toBe(400);
  });

  it("serves a project preview from its first frame", async () => {
    const doc = await createDoc();
    const png = async (name: string) => {
      const res = await fetch(`${base}/api/docs/${doc.id}/frames/${name}.png`);
      return { status: res.status, body: Buffer.from(await res.arrayBuffer()) };
    };
    expect(await png("first")).toEqual(await png(doc.frames[0]!.id));
    expect((await png("first")).status).toBe(200);
    expect((await png("nope")).status).toBe(404);
  });

  it("puts canvases in projects, including ones saved before projects existed", async () => {
    const doc = await createDoc();
    expect(doc.project).toBe("Test");
    const res = await fetch(`${base}/api/docs/${doc.id}/ops`, {
      method: "POST",
      body: JSON.stringify({ ops: [{ type: "setProject", project: " Zoo " }] }),
    });
    expect(res.status).toBe(200);
    expect(store.list()[0]).toMatchObject({ project: "Zoo", name: "Test" });
    await store.flushAll();

    const { project: _p, ...old } = { ...doc, id: "doc_old", name: "Old pig" };
    await writeFile(path.join(dir, "projects", "doc_old.json"), JSON.stringify(old));
    const reopened = new DocStore(dir, 10);
    await reopened.init();
    expect((await reopened.get("doc_old")).project).toBe("Old pig");
    expect(await readdir(path.join(dir, "projects"))).toEqual(["Old pig", "Zoo"]);
  });

  it("keeps a real folder per project", async () => {
    const files = async (project: string) => (await readdir(path.join(dir, "projects", project))).sort();
    const a = await store.create({ project: "His Sheep", name: "Lamb", width: 2, height: 2 });
    const b = await store.create({ project: "His Sheep", name: "lamb", width: 2, height: 2 });
    await store.create({ project: "What: is/this?", name: "con", width: 2, height: 2 });
    expect(await files("His Sheep")).toEqual(["Lamb.json", "lamb (2).json"]);
    expect(await files("What- is-this-")).toEqual(["con_.json"]);

    // Changing only the case must not delete the file on Windows.
    await store.apply(a.id, { type: "rename", name: "LAMB" }, "x");
    await store.apply(b.id, { type: "setProject", project: "Flock" }, "x");
    await store.flushAll();
    expect(await files("His Sheep")).toEqual(["Lamb.json"]);
    expect(await files("Flock")).toEqual(["lamb.json"]);

    // Renaming the folder on the PC renames the project.
    await rename(path.join(dir, "projects", "His Sheep"), path.join(dir, "projects", "Her Sheep"));
    const reopened = new DocStore(dir, 10);
    await reopened.init();
    expect(reopened.list().map((d) => d.project + "/" + d.name).sort()).toEqual(["Flock/lamb", "Her Sheep/LAMB", "What: is/this?/con"]);
    await reopened.apply(a.id, { type: "setProject", project: "Flock" }, "x");
    await reopened.flushAll();
    expect(await readdir(path.join(dir, "projects"))).not.toContain("Her Sheep");
  });

  it("announces the list again after drawing, so recent works stay current", async () => {
    const doc = await createDoc();
    const { ws, next } = await connect();
    await next("docList");
    const pixels: [number, number, string][] = [[0, 0, "#ff0000"]];
    await store.apply(doc.id, { type: "setPixels", frameId: doc.frames[0]!.id, layerId: doc.layers[0]!.id, pixels }, "x");
    expect(await next("docList")).toMatchObject({ docs: [{ id: doc.id }] });
    ws.close();
  });

  it("offers marketplace art that can start a canvas but not be deleted", async () => {
    const { templates } = (await (await fetch(`${base}/api/templates`)).json()) as { templates: TemplateSummary[] };
    const coin = templates.find((t) => t.slug === "market-coin")!;
    expect(coin).toMatchObject({ category: "Items", width: 16, height: 16, frameCount: 4 });
    const res = await fetch(`${base}/api/docs`, { method: "POST", body: JSON.stringify({ template: coin.slug, project: "Shop" }) });
    expect(((await res.json()) as { doc: SerializedDoc }).doc).toMatchObject({ project: "Shop", name: "Coin" });
    expect((await fetch(`${base}/api/templates/market-coin`, { method: "DELETE" })).status).toBe(404);
  });

  it("broadcasts REST ops live to subscribed sockets", async () => {
    const doc = await createDoc();
    const { ws, next } = await connect();
    ws.send(JSON.stringify({ type: "subscribe", docId: doc.id }));
    await next("snapshot");

    const op = { type: "setPixels", frameId: doc.frames[0]!.id, layerId: doc.layers[0]!.id, pixels: [[1, 1, "#ff0000"]] };
    const res = await fetch(`${base}/api/docs/${doc.id}/ops`, {
      method: "POST",
      body: JSON.stringify({ ops: [op], author: "claude" }),
    });
    expect(res.status).toBe(200);
    const msg = await next("op");
    expect(msg).toMatchObject({ type: "op", author: "claude", version: 1, op });
    ws.close();
  });

  it("acks socket ops, relays them to others, and rejects invalid ones", async () => {
    const doc = await createDoc();
    const a = await connect();
    const b = await connect();
    for (const c of [a, b]) {
      c.ws.send(JSON.stringify({ type: "subscribe", docId: doc.id }));
      await c.next("snapshot");
    }
    const op = { type: "rename", name: "Renamed" };
    a.ws.send(JSON.stringify({ type: "op", docId: doc.id, opId: "1", op }));
    expect(await a.next("ack")).toMatchObject({ opId: "1", version: 1 });
    expect(await b.next("op")).toMatchObject({ op });

    a.ws.send(JSON.stringify({ type: "op", docId: doc.id, opId: "2", op: { type: "removeLayer", layerId: "nope" } }));
    expect(await a.next("reject")).toMatchObject({ opId: "2" });

    await store.flushAll();
    const file = JSON.parse(await readFile(path.join(dir, "projects", "Test", "Renamed.json"), "utf8"));
    expect(file.name).toBe("Renamed");
    a.ws.close();
    b.ws.close();
  });

  it("404s unknown and malformed doc ids", async () => {
    expect((await fetch(`${base}/api/docs/doc_missing`)).status).toBe(404);
    expect((await fetch(`${base}/api/docs/..%2Fetc`)).status).toBe(404);
  });
});
