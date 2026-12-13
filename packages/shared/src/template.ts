import { base64ToBytes } from "./base64.ts";
import { rgbaToColor, type Color } from "./color.ts";
import type { PixelDoc } from "./doc.ts";
import { newId } from "./id.ts";
import { OpError, type Op, type PixelWrite } from "./ops.ts";

export const TEMPLATE_FORMAT = "pickel-art-template/1";

/**
 * A reusable piece of art (a sprite, a tile, a character pose, an animation
 * loop) saved to `<dataDir>/templates/<slug>.json`. Layers are flattened.
 */
export interface Template {
  format: typeof TEMPLATE_FORMAT;
  slug: string;
  name: string;
  description: string;
  width: number;
  height: number;
  /** One base64 RGBA buffer per animation frame. */
  frames: string[];
  frameDurationsMs: number[];
  palette: Color[];
  /** Only set on marketplace art that ships with the app. */
  category?: string;
  createdAt: string;
}

export type TemplateSummary = Omit<Template, "frames" | "format"> & { frameCount: number };

export function slugify(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "template"
  );
}

export interface StampInput {
  x?: number;
  y?: number;
  frameId?: string;
  layerId?: string;
}

/**
 * Ops that paste a template onto a document at (x, y). Transparent template
 * pixels are skipped. Multi-frame templates go onto consecutive frames,
 * adding frames at the end if needed.
 */
export function stampOps(doc: PixelDoc, template: Template, input: StampInput): Op[] {
  const x0 = input.x ?? 0;
  const y0 = input.y ?? 0;
  const layerId = input.layerId ?? doc.layers[doc.layers.length - 1]!.id;
  if (!doc.layers.some((l) => l.id === layerId)) throw new OpError(`No layer with id ${layerId}`);
  let frameIndex = input.frameId ? doc.frames.findIndex((f) => f.id === input.frameId) : 0;
  if (frameIndex < 0) throw new OpError(`No frame with id ${input.frameId}`);

  const frameIds = doc.frames.map((f) => f.id);
  const ops: Op[] = [];
  template.frames.forEach((b64, i) => {
    let frameId = frameIds[frameIndex + i];
    if (!frameId) {
      frameId = newId("frame");
      frameIds.push(frameId);
      ops.push({ type: "addFrame", frame: { id: frameId, durationMs: template.frameDurationsMs[i] ?? 100 } });
    }
    const rgba = base64ToBytes(b64);
    const pixels: PixelWrite[] = [];
    for (let ty = 0; ty < template.height; ty++) {
      for (let tx = 0; tx < template.width; tx++) {
        const x = x0 + tx;
        const y = y0 + ty;
        if (x < 0 || y < 0 || x >= doc.width || y >= doc.height) continue;
        const o = (ty * template.width + tx) * 4;
        if (rgba[o + 3] === 0) continue;
        pixels.push([x, y, rgbaToColor(rgba[o]!, rgba[o + 1]!, rgba[o + 2]!, rgba[o + 3]!)]);
      }
    }
    if (pixels.length) ops.push({ type: "setPixels", frameId, layerId, pixels });
  });
  return ops;
}

