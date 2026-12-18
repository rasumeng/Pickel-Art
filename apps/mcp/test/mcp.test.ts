import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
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
let project: string;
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
  project = path.join(dir, "my-app");
  await mkdir(project);
  await createServer(api, project).connect(a);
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
    expect((await call("create_canvas", { name: "Hero", width: 8, height: 8 })).isError).toBeFalsy();
    await call("add_layer", { canvas: "hero", name: "Claude" });
    const drawn = await call("draw_sprite", {
      canvas: "Hero",
      layer: "Claude",
      x: 2,
      y: 2,
      rows: [".R.", "RRR", ".R."],
      legend: { R: "#ff0000" },
    });
    expect(drawn.text).toContain("5 pixel(s)");

    const view = await call("view_canvas", { canvas: "Hero" });
    expect(view.content[0]!.type).toBe("image");
    expect(view.text).toContain("...A....");
    expect(view.text).toContain("A=#ff0000ff");
  });

  it("resizes a canvas from the bottom-right, keeping the art in place", async () => {
    await call("create_canvas", { name: "Grow", width: 4, height: 4 });
    await call("draw_pixels", { canvas: "Grow", pixels: [{ x: 0, y: 0, color: "#ff0000" }, { x: 3, y: 3, color: "#0000ff" }] });
    const grown = await call("resize_canvas", { canvas: "Grow", width: 6, height: 5 });
    expect(grown.text).toContain("from 4x4 to 6x5");
    expect(JSON.parse((await call("get_canvas", { canvas: "Grow" })).text)).toMatchObject({ width: 6, height: 5 });
    await call("resize_canvas", { canvas: "Grow", width: 3, height: 3 });
    const view = await call("view_canvas", { canvas: "Grow" });
    expect(view.text).toContain("3x3");
    expect(view.text).toContain("A=#ff0000ff");
    expect(view.text).not.toContain("#0000ff");
  });

  it("draws shapes, fills, and reports helpful errors", async () => {
    await call("draw_shape", { canvas: "Hero", layer: "Layer 1", shape: "rect", x0: 0, y0: 0, x1: 7, y1: 7, color: "#000" });
    const filled = await call("fill_area", { canvas: "Hero", layer: "Layer 1", x: 1, y: 1, color: "#00ff00" });
    expect(filled.text).toContain("36 pixel(s)");
    const bad = await call("draw_pixels", { canvas: "Nope", pixels: [{ x: 0, y: 0, color: "#fff" }] });
    expect(bad.isError).toBe(true);
    expect(bad.text).toContain('No canvas called "Nope"');
  });

  it("saves, stamps and starts projects from templates (including animated ones)", async () => {
    await call("add_frame", { canvas: "Hero" });
    const saved = await call("save_template", { canvas: "Hero", name: "Gem Badge", frames: "all", region: { x: 2, y: 2, width: 3, height: 3 } });
    expect(saved.text).toContain("3x3, 2 frame(s)");
    expect((await call("list_templates")).text).toContain("gem-badge");

    await call("create_canvas", { name: "Level", width: 16, height: 16 });
    const stamped = await call("stamp_template", { canvas: "Level", template: "Gem Badge", x: 10, y: 10 });
    expect(stamped.isError).toBeFalsy();
    const details = JSON.parse((await call("get_canvas", { canvas: "Level" })).text);
    expect(details.frames).toHaveLength(2); // a frame was added for the animation

    const fromTemplate = await call("create_canvas", { name: "Gem copy", template: "Gem Badge" });
    expect(fromTemplate.text).toContain("3x3");
  });

  it("groups canvases into projects and refuses ambiguous names", async () => {
    await call("create_canvas", { name: "Idle", project: "Fox", width: 8, height: 8 });
    await call("create_canvas", { name: "Idle", project: "Bear", width: 8, height: 8 });
    expect((await call("list_projects")).text).toMatch(/Bear\/\n- Idle \(doc_/);
    expect(JSON.parse((await call("get_canvas", { canvas: "fox/idle" })).text).project).toBe("Fox");
    const vague = await call("get_canvas", { canvas: "Idle" });
    expect(vague.isError).toBe(true);
    expect(vague.text).toContain("matches several canvases");
  });

  it("exports png, gif and sprite sheets to the exports folder", async () => {
    const gif = await call("export_art", { canvas: "Hero", format: "gif", scale: 2 });
    expect(gif.isError).toBeFalsy();
    expect(gif.text).toContain(path.join(dir, "exports", "hero-2x.gif"));
    const sheet = await call("export_art", { canvas: "Hero", format: "sheet" });
    expect(sheet.isError).toBeFalsy();
    expect(sheet.text).toContain("hero-sheet.png");
    expect(sheet.text).toContain("hero-sheet.json");
    const png = await call("export_art", { canvas: "Hero", format: "png", frame: 2, scale: 4 });
    expect(png.isError).toBeFalsy();
    expect(png.text).toContain("hero-frame2-4x.png");
    expect((await readdir(path.join(dir, "exports"))).sort()).toEqual(
      ["hero-2x.gif", "hero-frame2-4x.png", "hero-sheet.json", "hero-sheet.png"],
    );
  });

  it("saves exports into the current project, and refuses to replace a different file", async () => {
    const sheet = { canvas: "Hero", format: "sheet", save_to: "public/sprites" };
    expect((await call("export_art", sheet)).isError).toBeFalsy();
    const sprites = path.join(project, "public", "sprites");
    expect((await readdir(sprites)).sort()).toEqual(["hero-sheet.json", "hero-sheet.png"]);
    const png = await readFile(path.join(sprites, "hero-sheet.png"));
    expect(png.equals(await readFile(path.join(dir, "exports", "hero-sheet.png")))).toBe(true);
    expect((await call("export_art", sheet)).isError).toBeFalsy(); // same contents

    await writeFile(path.join(sprites, "hero-sheet.json"), "mine");
    await rm(path.join(sprites, "hero-sheet.png"));
    const refused = await call("export_art", sheet);
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain("overwrite: true");
    expect(await readdir(sprites)).toEqual(["hero-sheet.json"]); // neither file was written
    expect(await readFile(path.join(sprites, "hero-sheet.json"), "utf8")).toBe("mine");

    expect((await call("export_art", { ...sheet, overwrite: true })).isError).toBeFalsy();
    expect((await readFile(path.join(sprites, "hero-sheet.png"))).equals(png)).toBe(true);
    expect(await readFile(path.join(sprites, "hero-sheet.json"), "utf8")).toContain("Pickel Art");
  });

  it("refuses to save outside the current project", async () => {
    const outside = path.join(dir, "outside");
    await mkdir(outside);
    await symlink(outside, path.join(project, "link"), "junction");
    for (const save_to of ["../outside", outside, "link", "link/new"]) {
      const res = await call("export_art", { canvas: "Hero", format: "png", save_to, overwrite: true });
      expect(res.isError).toBe(true);
      expect(res.text).toContain("outside the project");
    }
    expect(await readdir(outside)).toEqual([]);
  });
});
