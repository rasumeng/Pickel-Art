import { colorToRgba, isColor, normalizeColor, type Color } from "./color.ts";
import { base64ToBytes, bytesToBase64 } from "./base64.ts";
import { celKey, ensureCel, validateSize, type Frame, type Layer, type PixelDoc } from "./doc.ts";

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
  /** Move the canvas to another project folder. */
  | { type: "setProject"; project: string }
  | { type: "setPalette"; palette: Color[] }
  | { type: "addLayer"; layer: Layer; index?: number }
  | { type: "updateLayer"; layerId: string; patch: Partial<Omit<Layer, "id">> }
  | { type: "removeLayer"; layerId: string }
  | { type: "addFrame"; frame: Frame; index?: number; copyFromFrameId?: string }
  | { type: "updateFrame"; frameId: string; patch: Partial<Omit<Frame, "id">> }
  | { type: "removeFrame"; frameId: string }
  | { type: "moveLayer"; layerId: string; index: number }
  | { type: "moveFrame"; frameId: string; index: number }
  /** Replace a whole cel. `data` is base64 RGBA, or null to clear it. */
  | { type: "putCel"; frameId: string; layerId: string; data: string | null }
  /**
   * Change the canvas size. The top-left corner stays put: rows and columns
   * are added or cut on the bottom and right edges only.
   */
  | { type: "resize"; width: number; height: number };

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
    case "setProject": {
      const project = op.project.trim();
      if (!project) throw new OpError("Project name cannot be empty");
      doc.project = project;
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
    case "moveLayer": {
      const layer = findLayer(doc, op.layerId);
      doc.layers = doc.layers.filter((l) => l !== layer);
      insertAt(doc.layers, layer, op.index);
      return;
    }
    case "moveFrame": {
      const frame = findFrame(doc, op.frameId);
      doc.frames = doc.frames.filter((f) => f !== frame);
      insertAt(doc.frames, frame, op.index);
      return;
    }
    case "putCel": {
      findFrame(doc, op.frameId);
      findLayer(doc, op.layerId);
      const key = celKey(op.frameId, op.layerId);
      if (op.data === null) {
        doc.cels.delete(key);
        return;
      }
      let bytes: Uint8Array;
      try {
        bytes = base64ToBytes(op.data);
      } catch {
        throw new OpError("Cel data is not valid base64");
      }
      if (bytes.length !== doc.width * doc.height * 4) throw new OpError("Cel data has the wrong size");
      doc.cels.set(key, new Uint8ClampedArray(bytes.buffer));
      return;
    }
    case "resize": {
      try {
        validateSize(op.width, op.height);
      } catch (err) {
        throw new OpError((err as Error).message);
      }
      if (op.width === doc.width && op.height === doc.height) return;
      for (const [key, cel] of doc.cels) doc.cels.set(key, resizeCel(cel, doc.width, doc.height, op.width, op.height));
      doc.width = op.width;
      doc.height = op.height;
      return;
    }
    default: {
      const never: never = op;
      throw new OpError(`Unknown op ${JSON.stringify(never)}`);
    }
  }
}

/** Copy a cel into a new size, keeping the top-left corner where it is. */
export function resizeCel(cel: Uint8ClampedArray, w: number, h: number, newW: number, newH: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(newW * newH * 4);
  const rowBytes = Math.min(w, newW) * 4;
  for (let y = 0; y < Math.min(h, newH); y++) {
    out.set(cel.subarray(y * w * 4, y * w * 4 + rowBytes), y * newW * 4);
  }
  return out;
}

function celData(doc: PixelDoc, frameId: string, layerId: string): string | null {
  const cel = doc.cels.get(celKey(frameId, layerId));
  return cel ? bytesToBase64(new Uint8Array(cel.buffer, cel.byteOffset, cel.byteLength)) : null;
}

function pixelAt(doc: PixelDoc, frameId: string, layerId: string, x: number, y: number): Color | null {
  const cel = doc.cels.get(celKey(frameId, layerId));
  if (!cel) return null;
  const o = (y * doc.width + x) * 4;
  if (cel[o + 3] === 0) return null;
  const h = (n: number) => n.toString(16).padStart(2, "0");
  return `#${h(cel[o]!)}${h(cel[o + 1]!)}${h(cel[o + 2]!)}${h(cel[o + 3]!)}`;
}

/**
 * Ops that undo `op`. Must be called BEFORE `op` is applied, against the
 * same document. Returns them in the order they should be applied.
 * Throws OpError if `op` would not apply.
 */
export function invertOp(doc: PixelDoc, op: Op): Op[] {
  switch (op.type) {
    case "setPixels": {
      findFrame(doc, op.frameId);
      findLayer(doc, op.layerId);
      const seen = new Set<number>();
      const pixels: PixelWrite[] = [];
      for (const [x, y] of op.pixels) {
        const k = y * doc.width + x;
        if (seen.has(k) || x < 0 || y < 0 || x >= doc.width || y >= doc.height) continue;
        seen.add(k);
        pixels.push([x, y, pixelAt(doc, op.frameId, op.layerId, x, y)]);
      }
      return [{ type: "setPixels", frameId: op.frameId, layerId: op.layerId, pixels }];
    }
    case "rename":
      return [{ type: "rename", name: doc.name }];
    case "setProject":
      return [{ type: "setProject", project: doc.project }];
    case "setPalette":
      return [{ type: "setPalette", palette: [...doc.palette] }];
    case "addLayer":
      return [{ type: "removeLayer", layerId: op.layer.id }];
    case "updateLayer": {
      const layer = findLayer(doc, op.layerId);
      const patch: Partial<Omit<Layer, "id">> = {};
      if (op.patch.name !== undefined) patch.name = layer.name;
      if (op.patch.visible !== undefined) patch.visible = layer.visible;
      if (op.patch.opacity !== undefined) patch.opacity = layer.opacity;
      return [{ type: "updateLayer", layerId: op.layerId, patch }];
    }
    case "removeLayer": {
      const layer = findLayer(doc, op.layerId);
      const index = doc.layers.indexOf(layer);
      const restore: Op[] = [{ type: "addLayer", layer: { ...layer }, index }];
      for (const f of doc.frames) {
        const data = celData(doc, f.id, layer.id);
        if (data) restore.push({ type: "putCel", frameId: f.id, layerId: layer.id, data });
      }
      return restore;
    }
    case "addFrame":
      return [{ type: "removeFrame", frameId: op.frame.id }];
    case "updateFrame": {
      const frame = findFrame(doc, op.frameId);
      return [{ type: "updateFrame", frameId: op.frameId, patch: { durationMs: frame.durationMs } }];
    }
    case "removeFrame": {
      const frame = findFrame(doc, op.frameId);
      const index = doc.frames.indexOf(frame);
      const restore: Op[] = [{ type: "addFrame", frame: { ...frame }, index }];
      for (const l of doc.layers) {
        const data = celData(doc, frame.id, l.id);
        if (data) restore.push({ type: "putCel", frameId: frame.id, layerId: l.id, data });
      }
      return restore;
    }
    case "moveLayer": {
      const layer = findLayer(doc, op.layerId);
      return [{ type: "moveLayer", layerId: op.layerId, index: doc.layers.indexOf(layer) }];
    }
    case "moveFrame": {
      const frame = findFrame(doc, op.frameId);
      return [{ type: "moveFrame", frameId: op.frameId, index: doc.frames.indexOf(frame) }];
    }
    case "putCel":
      findFrame(doc, op.frameId);
      findLayer(doc, op.layerId);
      return [{ type: "putCel", frameId: op.frameId, layerId: op.layerId, data: celData(doc, op.frameId, op.layerId) }];
    case "resize": {
      try {
        validateSize(op.width, op.height);
      } catch (err) {
        throw new OpError((err as Error).message);
      }
      // Size back first, then put every cel back whole, so pixels cut off the edge come back too.
      const restore: Op[] = [{ type: "resize", width: doc.width, height: doc.height }];
      const shrinks = op.width < doc.width || op.height < doc.height;
      if (shrinks) {
        for (const [key, cel] of doc.cels) {
          const [frameId, layerId] = key.split(":") as [string, string];
          restore.push({ type: "putCel", frameId, layerId, data: bytesToBase64(new Uint8Array(cel.buffer, cel.byteOffset, cel.byteLength)) });
        }
      }
      return restore;
    }
  }
}
