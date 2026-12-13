import { colorToRgba, isColor, normalizeColor, type Color } from "./color.ts";
import { celKey, ensureCel, type Frame, type Layer, type PixelDoc } from "./doc.ts";

/** One pixel write: [x, y, color]. `null` erases to transparent. */
export type PixelWrite = [x: number, y: number, color: Color | null];

/**
 * Every change to a document is an Op. Clients apply ops optimistically,
 * the server applies them authoritatively and broadcasts them to everyone
 * else watching the document (the iPad, the MCP server, other tabs).
 */
export type Op =
  | { type: "setPixels"; frameId: string; layerId: string; pixels: PixelWrite[] }
  | { type: "rename"; name: string }
  | { type: "setPalette"; palette: Color[] }
  | { type: "addLayer"; layer: Layer; index?: number }
  | { type: "updateLayer"; layerId: string; patch: Partial<Omit<Layer, "id">> }
  | { type: "removeLayer"; layerId: string }
  | { type: "addFrame"; frame: Frame; index?: number; copyFromFrameId?: string }
  | { type: "updateFrame"; frameId: string; patch: Partial<Omit<Frame, "id">> }
  | { type: "removeFrame"; frameId: string };

export class OpError extends Error {}

function findLayer(doc: PixelDoc, id: string): Layer {
  const layer = doc.layers.find((l) => l.id === id);
  if (!layer) throw new OpError(`No layer with id ${id}`);
  return layer;
}

function findFrame(doc: PixelDoc, id: string): Frame {
  const frame = doc.frames.find((f) => f.id === id);
  if (!frame) throw new OpError(`No frame with id ${id}`);
  return frame;
}

function insertAt<T>(list: T[], item: T, index: number | undefined): void {
  const i = index === undefined ? list.length : Math.max(0, Math.min(list.length, index));
  list.splice(i, 0, item);
}

/**
 * Apply an op to a document in place. Throws OpError if the op is invalid,
 * in which case the document is left unchanged.
 */
export function applyOp(doc: PixelDoc, op: Op): void {
  switch (op.type) {
    case "setPixels": {
      findFrame(doc, op.frameId);
      findLayer(doc, op.layerId);
      const writes: [number, [number, number, number, number]][] = [];
      for (const write of op.pixels) {
        const [x, y, color] = write;
        if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= doc.width || y >= doc.height) {
          throw new OpError(`Pixel (${x}, ${y}) is outside the ${doc.width}x${doc.height} canvas`);
        }
        if (color !== null && !isColor(color)) throw new OpError(`Invalid color ${String(color)}`);
        writes.push([(y * doc.width + x) * 4, color === null ? [0, 0, 0, 0] : colorToRgba(color)]);
      }
      const cel = ensureCel(doc, op.frameId, op.layerId);
      for (const [offset, rgba] of writes) cel.set(rgba, offset);
      return;
    }
    case "rename": {
      const name = op.name.trim();
      if (!name) throw new OpError("Name cannot be empty");
      doc.name = name;
      return;
    }
    case "setPalette": {
      doc.palette = op.palette.map((c) => {
        if (!isColor(c)) throw new OpError(`Invalid color ${String(c)}`);
        return normalizeColor(c);
      });
      return;
    }
    case "addLayer": {
      if (doc.layers.some((l) => l.id === op.layer.id)) throw new OpError(`Layer ${op.layer.id} already exists`);
      insertAt(doc.layers, { ...op.layer }, op.index);
      return;
    }
    case "updateLayer": {
      const layer = findLayer(doc, op.layerId);
      const { name, visible, opacity } = op.patch;
      if (opacity !== undefined && !(opacity >= 0 && opacity <= 1)) throw new OpError("Opacity must be 0..1");
      if (name !== undefined) layer.name = name;
      if (visible !== undefined) layer.visible = visible;
      if (opacity !== undefined) layer.opacity = opacity;
      return;
    }
    case "removeLayer": {
      findLayer(doc, op.layerId);
      if (doc.layers.length === 1) throw new OpError("Cannot remove the last layer");
      doc.layers = doc.layers.filter((l) => l.id !== op.layerId);
      for (const f of doc.frames) doc.cels.delete(celKey(f.id, op.layerId));
      return;
    }
    case "addFrame": {
      if (doc.frames.some((f) => f.id === op.frame.id)) throw new OpError(`Frame ${op.frame.id} already exists`);
      if (op.copyFromFrameId) {
        findFrame(doc, op.copyFromFrameId);
        for (const l of doc.layers) {
          const src = doc.cels.get(celKey(op.copyFromFrameId, l.id));
          if (src) doc.cels.set(celKey(op.frame.id, l.id), new Uint8ClampedArray(src));
        }
      }
      insertAt(doc.frames, { ...op.frame }, op.index);
      return;
    }
    case "updateFrame": {
      const frame = findFrame(doc, op.frameId);
      const { durationMs } = op.patch;
      if (durationMs !== undefined) {
        if (!Number.isFinite(durationMs) || durationMs < 1) throw new OpError("durationMs must be >= 1");
        frame.durationMs = durationMs;
      }
      return;
    }
    case "removeFrame": {
      findFrame(doc, op.frameId);
      if (doc.frames.length === 1) throw new OpError("Cannot remove the last frame");
      doc.frames = doc.frames.filter((f) => f.id !== op.frameId);
      for (const l of doc.layers) doc.cels.delete(celKey(op.frameId, l.id));
      return;
    }
    default: {
      const never: never = op;
      throw new OpError(`Unknown op ${JSON.stringify(never)}`);
    }
  }
}
