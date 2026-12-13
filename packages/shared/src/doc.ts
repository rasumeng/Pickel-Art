import { base64ToBytes, bytesToBase64 } from "./base64.ts";
import { DEFAULT_PALETTE, type Color } from "./color.ts";
import { newId } from "./id.ts";

export const FORMAT = "pickel-art/1";
export const MAX_SIZE = 512;

export interface Layer {
  id: string;
  name: string;
  visible: boolean;
  /** 0..1 */
  opacity: number;
}

export interface Frame {
  id: string;
  /** How long this frame shows during playback. */
  durationMs: number;
}

export interface DocSummary {
  id: string;
  project: string;
  name: string;
  width: number;
  height: number;
  frameCount: number;
  layerCount: number;
  createdAt: string;
  updatedAt: string;
}

/**
 * In-memory document. Pixels live in "cels": one RGBA buffer per
 * (frame, layer) pair, created lazily. A missing cel is fully transparent.
 */
export interface PixelDoc {
  id: string;
  /** Name of the project folder this canvas is in. A project is just every canvas sharing this name. */
  project: string;
  name: string;
  width: number;
  height: number;
  palette: Color[];
  /** Bottom-most layer first. */
  layers: Layer[];
  frames: Frame[];
  cels: Map<string, Uint8ClampedArray>;
  /** Incremented by the server for every applied op. */
  version: number;
  createdAt: string;
  updatedAt: string;
}

/** On-disk / on-the-wire JSON shape. Cels are base64 RGBA. */
export interface SerializedDoc extends Omit<PixelDoc, "cels"> {
  format: typeof FORMAT;
  cels: Record<string, string>;
}

/** Turn a project or canvas name into a name Windows, macOS and Linux all accept. */
export function safeFileName(name: string): string {
  const clean = name
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, "-")
    .slice(0, 80)
    .replace(/[. ]+$/, "")
    .trim();
  if (!clean) return "Untitled";
  return /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(clean) ? `${clean}_` : clean;
}

export function celKey(frameId: string, layerId: string): string {
  return `${frameId}:${layerId}`;
}

export interface CreateDocOptions {
  name: string;
  /** Default: a project with the same name as the canvas. */
  project?: string;
  width: number;
  height: number;
  palette?: Color[];
}

export function validateSize(width: number, height: number): void {
  for (const [label, v] of [["width", width], ["height", height]] as const) {
    if (!Number.isInteger(v) || v < 1 || v > MAX_SIZE) {
      throw new Error(`${label} must be an integer between 1 and ${MAX_SIZE}`);
    }
  }
}

export function createDoc({ name, project, width, height, palette }: CreateDocOptions): PixelDoc {
  validateSize(width, height);
  const now = new Date().toISOString();
  const cleanName = name.trim() || "Untitled";
  return {
    id: newId("doc"),
    project: project?.trim() || cleanName,
    name: cleanName,
    width,
    height,
    palette: palette ? [...palette] : [...DEFAULT_PALETTE],
    layers: [{ id: newId("layer"), name: "Layer 1", visible: true, opacity: 1 }],
    frames: [{ id: newId("frame"), durationMs: 100 }],
    cels: new Map(),
    version: 0,
    createdAt: now,
    updatedAt: now,
  };
}

/** Get a cel buffer, creating a transparent one if it doesn't exist yet. */
export function ensureCel(doc: PixelDoc, frameId: string, layerId: string): Uint8ClampedArray {
  const key = celKey(frameId, layerId);
  let cel = doc.cels.get(key);
  if (!cel) {
    cel = new Uint8ClampedArray(doc.width * doc.height * 4);
    doc.cels.set(key, cel);
  }
  return cel;
}

export function serializeDoc(doc: PixelDoc): SerializedDoc {
  const cels: Record<string, string> = {};
  // Sorted so the same document always serializes to the same JSON.
  for (const [key, buf] of [...doc.cels].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    // Skip cels that are completely empty to keep files small.
    if (buf.some((v, i) => i % 4 === 3 && v !== 0)) {
      cels[key] = bytesToBase64(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength));
    }
  }
  const { cels: _ignored, ...rest } = doc;
  return { format: FORMAT, ...rest, cels };
}

export function deserializeDoc(data: SerializedDoc): PixelDoc {
  if (data.format !== FORMAT) throw new Error(`Unsupported document format "${data.format}"`);
  validateSize(data.width, data.height);
  const expected = data.width * data.height * 4;
  const cels = new Map<string, Uint8ClampedArray>();
  for (const [key, b64] of Object.entries(data.cels)) {
    const bytes = base64ToBytes(b64);
    if (bytes.length !== expected) throw new Error(`Cel ${key} has wrong size`);
    cels.set(key, new Uint8ClampedArray(bytes.buffer));
  }
  const { format: _f, cels: _c, ...rest } = data;
  // Files saved before projects could hold several canvases have no project.
  return { ...rest, project: data.project ?? data.name, cels };
}

export function summarize(doc: PixelDoc): DocSummary {
  return {
    id: doc.id,
    project: doc.project,
    name: doc.name,
    width: doc.width,
    height: doc.height,
    frameCount: doc.frames.length,
    layerCount: doc.layers.length,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}
