import { mkdtemp, readdir, rm } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHttpServer } from "../../server/src/http.ts";
import { Hub } from "../../server/src/hub.ts";
import { DocStore } from "../../server/src/store.ts";
import { TemplateStore } from "../../server/src/templates.ts";
import { Exporter } from "../../server/src/exporter.ts";
import { StudioApi } from "../src/api.ts";
import { createServer } from "../src/server.ts";

let dir: string;
let client: Client;
let stop: () => Promise<void>;

beforeAll(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "pickel-mcp-"));
  const store = new DocStore(dir, 10);
  await store.init();
  const hub = new Hub(store);
  const http = createHttpServer({ host: "127.0.0.1", port: 0, dataDir: dir, webDist: dir }, store, hub, new TemplateStore(path.join(dir, "templates")), new Exporter(path.join(dir, "exports")));
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", r));
  const api = new StudioApi(`http://127.0.0.1:${(http.address() as AddressInfo).port}`);

  const [a, b] = InMemoryTransport.createLinkedPair();
  await createServer(api).connect(a);
  client = new Client({ name: "test", version: "0" });
  await client.connect(b);
  stop = async () => {
    await client.close();
    hub.close();
    await new Promise((r) => http.close(r));
    await store.flushAll();
  };
});

afterAll(async () => {
  await stop();
  await rm(dir, { recursive: true, force: true });
});

type Content = { type: string; text?: string; data?: string };
async function call(name: string, args: Record<string, unknown> = {}) {
  const res = (await client.callTool({ name, arguments: args })) as { content: Content[]; isError?: boolean };
  return { ...res, text: res.content.filter((c) => c.type === "text").map((c) => c.text).join("\n") };
}

describe("pickel-art MCP server", () => {
  it("lists its tools", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual(
      expect.arrayContaining(["view_canvas", "draw_sprite", "draw_shape", "save_template", "stamp_template"]),
    );
  });

  it("creates a project, draws a sprite and reads it back as a grid", async () => {
    expect((await call("create_project", { name: "Hero", width: 8, height: 8 })).isError).toBeFalsy();
    await call("add_layer", { project: "hero", name: "Claude" });
    const drawn = await call("draw_sprite", {
      project: "Hero",
      layer: "Claude",
      x: 2,
      y: 2,
      rows: [".R.", "RRR", ".R."],
      legend: { R: "#ff0000" },
    });
    expect(drawn.text).toContain("5 pixel(s)");

    const view = await call("view_canvas", { project: "Hero" });
    expect(view.content[0]!.type).toBe("image");
    expect(view.text).toContain("...A....");
    expect(view.text).toContain("A=#ff0000ff");
  });

  it("draws shapes, fills, and reports helpful errors", async () => {
    await call("draw_shape", { project: "Hero", layer: "Layer 1", shape: "rect", x0: 0, y0: 0, x1: 7, y1: 7, color: "#000" });
    const filled = await call("fill_area", { project: "Hero", layer: "Layer 1", x: 1, y: 1, color: "#00ff00" });
    expect(filled.text).toContain("36 pixel(s)");
    const bad = await call("draw_pixels", { project: "Nope", pixels: [{ x: 0, y: 0, color: "#fff" }] });
    expect(bad.isError).toBe(true);
    expect(bad.text).toContain('No project called "Nope"');
  });

  it("saves, stamps and starts projects from templates (including animated ones)", async () => {
    await call("add_frame", { project: "Hero" });
    const saved = await call("save_template", { project: "Hero", name: "Gem Badge", frames: "all", region: { x: 2, y: 2, width: 3, height: 3 } });
    expect(saved.text).toContain("3x3, 2 frame(s)");
    expect((await call("list_templates")).text).toContain("gem-badge");

    await call("create_project", { name: "Level", width: 16, height: 16 });
    const stamped = await call("stamp_template", { project: "Level", template: "Gem Badge", x: 10, y: 10 });
    expect(stamped.isError).toBeFalsy();
    const details = JSON.parse((await call("get_project", { project: "Level" })).text);
    expect(details.frames).toHaveLength(2); // a frame was added for the animation

    const fromTemplate = await call("create_project", { name: "Gem copy", template: "Gem Badge" });
    expect(fromTemplate.text).toContain("3x3");
  });

  it("exports png, gif and sprite sheets to the exports folder", async () => {
    const gif = await call("export_art", { project: "Hero", format: "gif", scale: 2 });
    expect(gif.isError).toBeFalsy();
    expect(gif.text).toContain(path.join(dir, "exports", "hero-2x.gif"));
    const sheet = await call("export_art", { project: "Hero", format: "sheet" });
    expect(sheet.isError).toBeFalsy();
    expect(sheet.text).toContain("hero-sheet.png");
    expect(sheet.text).toContain("hero-sheet.json");
    const png = await call("export_art", { project: "Hero", format: "png", frame: 2, scale: 4 });
    expect(png.isError).toBeFalsy();
    expect(png.text).toContain("hero-frame2-4x.png");
    expect((await readdir(path.join(dir, "exports"))).sort()).toEqual(
      ["hero-2x.gif", "hero-frame2-4x.png", "hero-sheet.json", "hero-sheet.png"],
    );
  });
});
