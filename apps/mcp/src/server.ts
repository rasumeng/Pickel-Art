import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import {
  compositeRgba,
  ellipsePoints,
  floodFill,
  isColor,
  linePoints,
  newId,
  normalizeColor,
  rectPoints,
  rgbaToColor,
  slugify,
  type Color,
  type DocSummary,
  type Frame,
  type Layer,
  type PixelDoc,
  type PixelWrite,
} from "@pickel/shared";
import { z } from "zod";
import { StudioApi, StudioError } from "./api.ts";
import { saveToProject } from "./saveTo.ts";

const INSTRUCTIONS = `Pickel Art is a pixel art studio. The user draws on an iPad; everything you draw shows up on their screen live and is saved to their PC.

Conventions:
- Coordinates are in pixels, (0,0) is the top-left, x grows right, y grows down.
- Colors are hex: #rrggbb or #rrggbbaa. null means transparent (erase).
- A project is a folder of canvases; you draw on canvases. "canvas" accepts a canvas id, its name, or "Project/Canvas". "frame" accepts a 1-based frame number (as shown in the app's timeline) or a frame id; default is frame 1. "layer" accepts a layer name or id; default is the top layer.
- Look before you draw: call view_canvas to see the current art. Prefer drawing on your own layer (add_layer) unless the user asks you to edit theirs, so they can hide or delete your work.
- draw_sprite is the easiest way to draw detailed art: give rows of characters plus a legend mapping characters to colors.
- Templates are reusable pieces of art: the user's own, saved on their PC, plus ready-made marketplace art. Save one when the user asks you to remember something they or you drew.
- To use art in the app you are working on, call export_art with save_to set to that app's asset folder. Follow the project's own convention for where assets live (its CLAUDE.md or existing images), and ask if there is none.`;

type Result = CallToolResult;

const text = (t: string): Result => ({ content: [{ type: "text", text: t }] });

const colorSchema = z
  .string()
  .refine(isColor, "Use #rrggbb or #rrggbbaa")
  .transform((c) => normalizeColor(c));
const colorOrNull = colorSchema.nullable();
const canvasArg = z.string().describe('Canvas id, name, or "Project/Canvas"');
const frameArg = z
  .union([z.number().int().min(1), z.string()])
  .optional()
  .describe("1-based frame number or frame id. Default: 1");
const layerArg = z.string().optional().describe("Layer name or id. Default: the top layer");

/** `projectDir` is the app Claude Code is working in; export_art's save_to can only write inside it. */
export function createServer(api = new StudioApi(), projectDir = process.env.CLAUDE_PROJECT_DIR ?? process.cwd()): McpServer {
  const server = new McpServer({ name: "pickel-art", version: "0.1.0" }, { instructions: INSTRUCTIONS });

  // ---- helpers -------------------------------------------------------------
  async function resolveDoc(ref: string): Promise<PixelDoc> {
    if (ref.startsWith("doc_")) return api.getDoc(ref);
    const docs = await api.listDocs();
    const lower = ref.trim().toLowerCase();
    const path = (d: DocSummary) => `${d.project}/${d.name}`;
    const tiers: ((d: DocSummary) => boolean)[] = [
      (d) => d.name.toLowerCase() === lower || path(d).toLowerCase() === lower,
      (d) => d.project.toLowerCase() === lower,
      (d) => path(d).toLowerCase().includes(lower),
    ];
    const matches = tiers.map((t) => docs.filter(t)).find((found) => found.length) ?? [];
    const names = (list: DocSummary[]) => list.map((d) => `${path(d)} (${d.id})`).join(", ") || "(none)";
    if (!matches.length) throw new StudioError(`No canvas called "${ref}". Canvases: ${names(docs)}`);
    // Guessing could draw over the wrong art.
    if (matches.length > 1) throw new StudioError(`"${ref}" matches several canvases, use an id: ${names(matches)}`);
    return api.getDoc(matches[0]!.id);
  }

  function resolveFrame(doc: PixelDoc, ref: number | string | undefined): Frame {
    if (ref === undefined) return doc.frames[0]!;
    const frame =
      typeof ref === "number" || /^\d+$/.test(ref) ? doc.frames[Number(ref) - 1] : doc.frames.find((f) => f.id === ref);
    if (!frame) throw new StudioError(`No frame ${ref}. This canvas has ${doc.frames.length} frame(s).`);
    return frame;
  }

  function resolveLayer(doc: PixelDoc, ref: string | undefined): Layer {
    if (ref === undefined) return doc.layers[doc.layers.length - 1]!;
    const lower = ref.toLowerCase();
    const layer = doc.layers.find((l) => l.id === ref) ?? doc.layers.find((l) => l.name.toLowerCase() === lower);
    if (!layer) throw new StudioError(`No layer "${ref}". Layers: ${doc.layers.map((l) => l.name).join(", ")}`);
    return layer;
  }

  function describe(doc: PixelDoc) {
    return {
      id: doc.id,
      project: doc.project,
      name: doc.name,
      width: doc.width,
      height: doc.height,
      palette: doc.palette,
      layers: [...doc.layers].reverse().map((l) => ({ id: l.id, name: l.name, visible: l.visible, opacity: l.opacity })),
      layerOrder: "top layer first",
      frames: doc.frames.map((f, i) => ({ number: i + 1, id: f.id, durationMs: f.durationMs })),
    };
  }

  const inBounds = (doc: PixelDoc, x: number, y: number) => x >= 0 && y >= 0 && x < doc.width && y < doc.height;

  /** Wrap a handler so studio errors come back as tool errors Claude can read. */
  function safe<A>(fn: (args: A) => Promise<Result>): (args: A) => Promise<Result> {
    return async (args) => {
      try {
        return await fn(args);
      } catch (err) {
        return { content: [{ type: "text", text: (err as Error).message }], isError: true };
      }
    };
  }

  /** Text grid of a frame: one char per pixel plus a legend. */
  function textGrid(doc: PixelDoc, rgba: Uint8ClampedArray): string {
    const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
    const legend = new Map<Color, string>();
    const rows: string[] = [];
    for (let y = 0; y < doc.height; y++) {
      let row = "";
      for (let x = 0; x < doc.width; x++) {
        const o = (y * doc.width + x) * 4;
        const c = rgbaToColor(rgba[o]!, rgba[o + 1]!, rgba[o + 2]!, rgba[o + 3]!);
        if (!c) {
          row += ".";
          continue;
        }
        let ch = legend.get(c);
        if (!ch) {
          ch = chars[legend.size] ?? "?";
          legend.set(c, ch);
        }
        row += ch;
      }
      rows.push(row);
    }
    const key = [...legend].map(([c, ch]) => `${ch}=${c}`).join(" ");
    return `Grid (${doc.width}x${doc.height}, "." = transparent):\n${rows.join("\n")}\nLegend: ${key || "(empty)"}`;
  }

  async function drawPixels(doc: PixelDoc, frame: Frame, layer: Layer, pixels: PixelWrite[], what: string) {
    const inside = pixels.filter(([x, y]) => inBounds(doc, x, y));
    if (!inside.length) return text(`Nothing to draw: all pixels were outside the ${doc.width}x${doc.height} canvas.`);
    await api.applyOps(doc.id, [{ type: "setPixels", frameId: frame.id, layerId: layer.id, pixels: inside }]);
    const skipped = pixels.length - inside.length;
    return text(
      `${what}: ${inside.length} pixel(s) on layer "${layer.name}", frame ${doc.frames.indexOf(frame) + 1}.` +
        (skipped ? ` ${skipped} pixel(s) outside the canvas were skipped.` : ""),
    );
  }

  // ---- projects ------------------------------------------------------------
  server.registerTool(
    "list_projects",
    { title: "List projects", description: "List the user's projects and the canvases in each.", annotations: { readOnlyHint: true } },
    safe(async () => {
      const docs = await api.listDocs();
      if (!docs.length) return text("No projects yet. Create one with create_canvas.");
      return text(
        [...new Set(docs.map((d) => d.project))]
          .map((project) =>
            [
              `${project}/`,
              ...docs
                .filter((d) => d.project === project)
                .map((d) => `- ${d.name} (${d.id}): ${d.width}x${d.height}, ${d.frameCount} frame(s), ${d.layerCount} layer(s), updated ${d.updatedAt}`),
            ].join("\n"),
          )
          .join("\n"),
      );
    }),
  );

  server.registerTool(
    "create_canvas",
    {
      title: "Create canvas",
      description: "Create a new canvas in a project (the project is created if it doesn't exist). It appears on the user's iPad right away. Optionally start from a saved template.",
      inputSchema: {
        name: z.string().min(1),
        project: z.string().min(1).optional().describe("Project folder. Default: a project named after the canvas"),
        width: z.number().int().min(1).max(512).optional().describe("Default 32"),
        height: z.number().int().min(1).max(512).optional().describe("Default 32"),
        template: z.string().optional().describe("Template name to start from (sets the size)"),
      },
    },
    safe(async ({ name, project, width, height, template }) => {
      const doc = await api.createDoc({ name, project, width, height, template: template ? slugify(template) : undefined });
      return text(`Created "${doc.name}" (${doc.id}), ${doc.width}x${doc.height}.\n${JSON.stringify(describe(doc), null, 2)}`);
    }),
  );

  server.registerTool(
    "get_canvas",
    {
      title: "Get canvas details",
      description: "Size, palette, layers (with ids) and frames of a canvas.",
      inputSchema: { canvas: canvasArg },
      annotations: { readOnlyHint: true },
    },
    safe(async ({ canvas }) => text(JSON.stringify(describe(await resolveDoc(canvas)), null, 2))),
  );

  server.registerTool(
    "view_canvas",
    {
      title: "View canvas",
      description:
        "See a frame of a canvas as an image, plus (for canvases up to 64px wide, or when as_text is true) an exact character grid with a color legend.",
      inputSchema: {
        canvas: canvasArg,
        frame: frameArg,
        layers: z.array(z.string()).optional().describe("Only show these layers (names or ids). Default: all visible layers"),
        as_text: z.boolean().optional().describe("Force the character grid on or off"),
      },
      annotations: { readOnlyHint: true },
    },
    safe(async ({ canvas, frame, layers, as_text }) => {
      const doc = await resolveDoc(canvas);
      const f = resolveFrame(doc, frame);
      const layerIds = layers?.map((l) => resolveLayer(doc, l).id);
      const scale = Math.max(1, Math.min(16, Math.floor(512 / Math.max(doc.width, doc.height))));
      const png = await api.framePng(doc.id, f.id, scale, layerIds);
      const content: Result["content"] = [
        { type: "image", data: png.toString("base64"), mimeType: "image/png" },
        { type: "text", text: `"${doc.name}" frame ${doc.frames.indexOf(f) + 1}/${doc.frames.length}, ${doc.width}x${doc.height} (shown at ${scale}x).` },
      ];
      if (as_text ?? doc.width <= 64) content.push({ type: "text", text: textGrid(doc, compositeRgba(doc, f.id, layerIds)) });
      return { content };
    }),
  );

  // ---- drawing -------------------------------------------------------------
  server.registerTool(
    "draw_pixels",
    {
      title: "Draw pixels",
      description: "Set individual pixels. Use color null to erase.",
      inputSchema: {
        canvas: canvasArg,
        frame: frameArg,
        layer: layerArg,
        pixels: z.array(z.object({ x: z.number().int(), y: z.number().int(), color: colorOrNull })).min(1),
      },
    },
    safe(async ({ canvas, frame, layer, pixels }) => {
      const doc = await resolveDoc(canvas);
      return drawPixels(doc, resolveFrame(doc, frame), resolveLayer(doc, layer), pixels.map((p) => [p.x, p.y, p.color]), "Drew");
    }),
  );

  server.registerTool(
    "draw_sprite",
    {
      title: "Draw sprite",
      description:
        'Draw art from rows of characters. Each character is one pixel; the legend maps characters to colors (null erases). Characters not in the legend (like ".") are left untouched. Example: rows ["..X..", ".XXX.", "XXXXX"], legend {"X": "#ff0000"}.',
      inputSchema: {
        canvas: canvasArg,
        frame: frameArg,
        layer: layerArg,
        x: z.number().int().default(0).describe("Left edge of the sprite on the canvas"),
        y: z.number().int().default(0).describe("Top edge of the sprite on the canvas"),
        rows: z.array(z.string()).min(1),
        legend: z.record(z.string().length(1), colorOrNull),
      },
    },
    safe(async ({ canvas, frame, layer, x, y, rows, legend }) => {
      const doc = await resolveDoc(canvas);
      const pixels: PixelWrite[] = [];
      rows.forEach((row, dy) => {
        [...row].forEach((ch, dx) => {
          if (ch in legend) pixels.push([x + dx, y + dy, legend[ch]!]);
        });
      });
      if (!pixels.length) return text("No characters in the rows matched the legend, so nothing was drawn.");
      return drawPixels(doc, resolveFrame(doc, frame), resolveLayer(doc, layer), pixels, "Drew sprite");
    }),
  );

  server.registerTool(
    "draw_shape",
    {
      title: "Draw shape",
      description: "Draw a line, rectangle or ellipse between two corner points (inclusive). Use color null to erase.",
      inputSchema: {
        canvas: canvasArg,
        frame: frameArg,
        layer: layerArg,
        shape: z.enum(["line", "rect", "ellipse"]),
        x0: z.number().int(),
        y0: z.number().int(),
        x1: z.number().int(),
        y1: z.number().int(),
        color: colorOrNull,
        filled: z.boolean().optional().describe("Fill rectangles and ellipses. Default false (outline)"),
      },
    },
    safe(async ({ canvas, frame, layer, shape, x0, y0, x1, y1, color, filled }) => {
      const doc = await resolveDoc(canvas);
      const pts =
        shape === "line"
          ? linePoints(x0, y0, x1, y1)
          : shape === "rect"
            ? rectPoints(x0, y0, x1, y1, !!filled)
            : ellipsePoints(x0, y0, x1, y1, !!filled);
      return drawPixels(doc, resolveFrame(doc, frame), resolveLayer(doc, layer), pts.map(([px, py]) => [px, py, color]), `Drew ${shape}`);
    }),
  );

  server.registerTool(
    "fill_area",
    {
      title: "Fill area",
      description: "Paint-bucket fill of the connected area of same-colored pixels at (x, y) on one layer.",
      inputSchema: { canvas: canvasArg, frame: frameArg, layer: layerArg, x: z.number().int(), y: z.number().int(), color: colorOrNull },
    },
    safe(async ({ canvas, frame, layer, x, y, color }) => {
      const doc = await resolveDoc(canvas);
      const f = resolveFrame(doc, frame);
      const l = resolveLayer(doc, layer);
      if (!inBounds(doc, x, y)) throw new StudioError(`(${x}, ${y}) is outside the ${doc.width}x${doc.height} canvas`);
      return drawPixels(doc, f, l, floodFill(doc, f.id, l.id, x, y, color), "Filled");
    }),
  );

  server.registerTool(
    "clear_layer",
    {
      title: "Clear layer",
      description: "Erase everything on one layer in one frame.",
      inputSchema: { canvas: canvasArg, frame: frameArg, layer: layerArg },
      annotations: { destructiveHint: true },
    },
    safe(async ({ canvas, frame, layer }) => {
      const doc = await resolveDoc(canvas);
      const f = resolveFrame(doc, frame);
      const l = resolveLayer(doc, layer);
      await api.applyOps(doc.id, [{ type: "putCel", frameId: f.id, layerId: l.id, data: null }]);
      return text(`Cleared layer "${l.name}" in frame ${doc.frames.indexOf(f) + 1}.`);
    }),
  );

  // ---- structure -----------------------------------------------------------
  server.registerTool(
    "add_layer",
    {
      title: "Add layer",
      description: "Add a new layer on top (or above a given layer). Good for keeping your work separate from the user's.",
      inputSchema: {
        canvas: canvasArg,
        name: z.string().min(1),
        above: z.string().optional().describe("Put it just above this layer (name or id). Default: on top"),
      },
    },
    safe(async ({ canvas, name, above }) => {
      const doc = await resolveDoc(canvas);
      const index = above ? doc.layers.indexOf(resolveLayer(doc, above)) + 1 : doc.layers.length;
      const id = newId("layer");
      await api.applyOps(doc.id, [{ type: "addLayer", layer: { id, name, visible: true, opacity: 1 }, index }]);
      return text(`Added layer "${name}" (${id}).`);
    }),
  );

  server.registerTool(
    "update_layer",
    {
      title: "Update layer",
      description: "Rename, hide/show, or change the opacity of a layer.",
      inputSchema: {
        canvas: canvasArg,
        layer: z.string(),
        name: z.string().min(1).optional(),
        visible: z.boolean().optional(),
        opacity: z.number().min(0).max(1).optional(),
      },
    },
    safe(async ({ canvas, layer, name, visible, opacity }) => {
      const doc = await resolveDoc(canvas);
      const l = resolveLayer(doc, layer);
      await api.applyOps(doc.id, [{ type: "updateLayer", layerId: l.id, patch: { name, visible, opacity } }]);
      return text(`Updated layer "${name ?? l.name}".`);
    }),
  );

  server.registerTool(
    "add_frame",
    {
      title: "Add animation frame",
      description: "Add an animation frame after a given frame (default: at the end), blank or as a copy.",
      inputSchema: {
        canvas: canvasArg,
        after: frameArg.describe("Insert after this frame (number or id). Default: at the end"),
        duplicate: z.boolean().optional().describe("Copy the 'after' frame's pixels (default true)"),
        duration_ms: z.number().int().min(1).optional(),
      },
    },
    safe(async ({ canvas, after, duplicate, duration_ms }) => {
      const doc = await resolveDoc(canvas);
      const source = after === undefined ? doc.frames[doc.frames.length - 1]! : resolveFrame(doc, after);
      const index = doc.frames.indexOf(source) + 1;
      const id = newId("frame");
      await api.applyOps(doc.id, [
        {
          type: "addFrame",
          frame: { id, durationMs: duration_ms ?? source.durationMs },
          index,
          copyFromFrameId: duplicate === false ? undefined : source.id,
        },
      ]);
      return text(`Added frame ${index + 1} (${id}).`);
    }),
  );

  server.registerTool(
    "set_frame_duration",
    {
      title: "Set frame duration",
      description: "How long a frame shows during playback, in milliseconds.",
      inputSchema: { canvas: canvasArg, frame: frameArg, duration_ms: z.number().int().min(1) },
    },
    safe(async ({ canvas, frame, duration_ms }) => {
      const doc = await resolveDoc(canvas);
      const f = resolveFrame(doc, frame);
      await api.applyOps(doc.id, [{ type: "updateFrame", frameId: f.id, patch: { durationMs: duration_ms } }]);
      return text(`Frame ${doc.frames.indexOf(f) + 1} now lasts ${duration_ms}ms.`);
    }),
  );

  server.registerTool(
    "resize_canvas",
    {
      title: "Resize canvas",
      description:
        "Change the size of an existing canvas. The top-left corner stays put: rows and columns are added or cut on the bottom and right edges only, in every frame and layer.",
      inputSchema: {
        canvas: canvasArg,
        width: z.number().int().min(1).max(512),
        height: z.number().int().min(1).max(512),
      },
    },
    safe(async ({ canvas, width, height }) => {
      const doc = await resolveDoc(canvas);
      const was = `${doc.width}x${doc.height}`;
      await api.applyOps(doc.id, [{ type: "resize", width, height }]);
      return text(`Resized "${doc.name}" from ${was} to ${width}x${height} (anchored at the top-left).`);
    }),
  );

  server.registerTool(
    "set_palette",
    {
      title: "Set palette",
      description: "Replace the canvas's color palette (shown as swatches in the app).",
      inputSchema: { canvas: canvasArg, colors: z.array(colorSchema).min(1).max(64) },
    },
    safe(async ({ canvas, colors }) => {
      const doc = await resolveDoc(canvas);
      await api.applyOps(doc.id, [{ type: "setPalette", palette: colors }]);
      return text(`Palette set to ${colors.length} color(s).`);
    }),
  );

  // ---- export --------------------------------------------------------------
  server.registerTool(
    "export_art",
    {
      title: "Export art",
      description:
        "Export a canvas to files on the user's PC (Documents\\PickelArt\\exports): a PNG of one frame, an animated GIF, or a sprite sheet PNG + JSON frame data. Re-exporting overwrites the same files there. Set save_to to also put them in the project you are working in.",
      inputSchema: {
        canvas: canvasArg,
        format: z.enum(["png", "gif", "sheet"]),
        scale: z.number().int().min(1).max(32).optional().describe("Pixel scale. Default 1 (sheet), 8 (png/gif)"),
        frame: frameArg.describe("For png: which frame. Default 1"),
        columns: z.number().int().min(1).optional().describe("For sheet: frames per row"),
        save_to: z
          .string()
          .min(1)
          .optional()
          .describe('Folder inside the current project to save into, such as "public/sprites". Created if missing. Use scale 1 for app assets unless told otherwise'),
        overwrite: z
          .boolean()
          .optional()
          .describe("Replace files in save_to that have different contents. Only when the user wants the old version replaced"),
      },
    },
    safe(async ({ canvas, format, scale, frame, columns, save_to, overwrite }) => {
      const doc = await resolveDoc(canvas);
      const files = await api.exportDoc(doc.id, {
        format,
        scale: scale ?? (format === "sheet" ? 1 : 8),
        frameId: format === "png" ? resolveFrame(doc, frame).id : undefined,
        columns,
      });
      if (save_to !== undefined) {
        const data = await Promise.all(files.map(async (f) => ({ name: f.name, data: await api.exportedFile(f.name) })));
        const saved = await saveToProject(projectDir, save_to, data, overwrite);
        return text(`Saved to the project:\n${saved.map((f) => `- ${f}`).join("\n")}`);
      }
      return text(`Exported:\n${files.map((f) => `- ${f.path} (${f.bytes} bytes)`).join("\n")}`);
    }),
  );

  // ---- templates -----------------------------------------------------------
  server.registerTool(
    "save_template",
    {
      title: "Save template",
      description:
        "Save part or all of a canvas as a reusable template on the user's PC (layers are flattened). Saving with an existing name replaces it.",
      inputSchema: {
        canvas: canvasArg,
        name: z.string().min(1),
        description: z.string().optional(),
        frames: z
          .union([z.literal("all"), z.array(z.union([z.number().int().min(1), z.string()]))])
          .optional()
          .describe('"all" for an animated template, or a list of frames. Default: frame 1'),
        region: z
          .object({ x: z.number().int().min(0), y: z.number().int().min(0), width: z.number().int().min(1), height: z.number().int().min(1) })
          .optional()
          .describe("Only save this rectangle. Default: the whole canvas"),
      },
    },
    safe(async ({ canvas, name, description, frames, region }) => {
      const doc = await resolveDoc(canvas);
      const frameIds = frames === "all" ? doc.frames.map((f) => f.id) : frames?.map((f) => resolveFrame(doc, f).id);
      const t = await api.saveTemplate({ docId: doc.id, name, description, frameIds, ...region });
      return text(`Saved template "${t.name}" (${t.width}x${t.height}, ${t.frameCount} frame(s)).`);
    }),
  );

  server.registerTool(
    "list_templates",
    { title: "List templates", description: "List the user's templates and the marketplace art. Refer to one by the slug in parentheses.", annotations: { readOnlyHint: true } },
    safe(async () => {
      const list = await api.listTemplates();
      if (!list.length) return text("No templates saved yet.");
      return text(
        list
          .map((t) => `- ${t.category ? "[marketplace] " : ""}${t.name} (${t.slug}): ${t.width}x${t.height}, ${t.frameCount} frame(s)${t.description ? `: ${t.description}` : ""}`)
          .join("\n"),
      );
    }),
  );

  server.registerTool(
    "view_template",
    {
      title: "View template",
      description: "See a saved template as an image.",
      inputSchema: { name: z.string(), frame: z.number().int().min(1).optional() },
      annotations: { readOnlyHint: true },
    },
    safe(async ({ name, frame }) => {
      const t = await api.getTemplate(slugify(name));
      const scale = Math.max(1, Math.min(16, Math.floor(256 / Math.max(t.width, t.height))));
      const png = await api.templatePng(t.slug, (frame ?? 1) - 1, scale);
      return {
        content: [
          { type: "image", data: png.toString("base64"), mimeType: "image/png" },
          { type: "text", text: `Template "${t.name}": ${t.width}x${t.height}, ${t.frames.length} frame(s). ${t.description}` },
        ],
      };
    }),
  );

  server.registerTool(
    "stamp_template",
    {
      title: "Stamp template",
      description:
        "Paste a template onto a canvas with its top-left corner at (x, y). Transparent pixels are skipped. Animated templates go onto consecutive frames starting at 'frame', adding frames if needed.",
      inputSchema: {
        canvas: canvasArg,
        template: z.string(),
        x: z.number().int().default(0),
        y: z.number().int().default(0),
        frame: frameArg,
        layer: layerArg,
      },
    },
    safe(async ({ canvas, template, x, y, frame, layer }) => {
      const doc = await resolveDoc(canvas);
      const res = await api.stamp(doc.id, {
        template: slugify(template),
        x,
        y,
        frameId: resolveFrame(doc, frame).id,
        layerId: resolveLayer(doc, layer).id,
      });
      return text(`Stamped "${template}" at (${x}, ${y}) (${res.opsApplied} change(s)).`);
    }),
  );

  server.registerTool(
    "delete_template",
    {
      title: "Delete template",
      description: "Permanently delete a saved template. Only do this when the user asks.",
      inputSchema: { name: z.string() },
      annotations: { destructiveHint: true },
    },
    safe(async ({ name }) => {
      await api.deleteTemplate(slugify(name));
      return text(`Deleted template "${name}".`);
    }),
  );

  return server;
}
