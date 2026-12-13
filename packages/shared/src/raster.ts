import { celKey, type PixelDoc } from "./doc.ts";
import type { Color } from "./color.ts";
import type { PixelWrite } from "./ops.ts";

/** Pure pixel algorithms shared by the iPad tools and the MCP server. */

export type Point = [x: number, y: number];

/** Every integer point on the line from (x0,y0) to (x1,y1) (Bresenham). */
export function linePoints(x0: number, y0: number, x1: number, y1: number): Point[] {
  const points: Point[] = [];
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    points.push([x0, y0]);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
  return points;
}

export function rectPoints(x0: number, y0: number, x1: number, y1: number, filled: boolean): Point[] {
  const [l, r] = x0 < x1 ? [x0, x1] : [x1, x0];
  const [t, b] = y0 < y1 ? [y0, y1] : [y1, y0];
  const points: Point[] = [];
  for (let y = t; y <= b; y++) {
    for (let x = l; x <= r; x++) {
      if (filled || x === l || x === r || y === t || y === b) points.push([x, y]);
    }
  }
  return points;
}

/** Ellipse inscribed in the box (x0,y0)-(x1,y1), inclusive. */
export function ellipsePoints(x0: number, y0: number, x1: number, y1: number, filled: boolean): Point[] {
  const [l, r] = x0 < x1 ? [x0, x1] : [x1, x0];
  const [t, b] = y0 < y1 ? [y0, y1] : [y1, y0];
  const cx = (l + r) / 2;
  const cy = (t + b) / 2;
  const rx = (r - l + 1) / 2;
  const ry = (b - t + 1) / 2;
  const inside = (x: number, y: number) => {
    if (x < l || x > r || y < t || y > b) return false;
    const nx = (x - cx) / rx;
    const ny = (y - cy) / ry;
    return nx * nx + ny * ny <= 1;
  };
  const points: Point[] = [];
  for (let y = t; y <= b; y++) {
    for (let x = l; x <= r; x++) {
      if (!inside(x, y)) continue;
      if (filled || !inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1)) {
        points.push([x, y]);
      }
    }
  }
  return points;
}

/** 4-connected flood fill on one cel. Returns the writes to make. */
export function floodFill(
  doc: PixelDoc,
  frameId: string,
  layerId: string,
  x: number,
  y: number,
  color: Color | null,
): PixelWrite[] {
  const { width: w, height: h } = doc;
  if (x < 0 || y < 0 || x >= w || y >= h) return [];
  const cel = doc.cels.get(celKey(frameId, layerId)) ?? new Uint8ClampedArray(w * h * 4);
  const read = (i: number) => {
    const o = i * 4;
    // Treat every fully transparent pixel as the same color.
    return cel[o + 3] === 0 ? 0 : ((cel[o]! << 24) | (cel[o + 1]! << 16) | (cel[o + 2]! << 8) | cel[o + 3]!) >>> 0;
  };
  const target = read(y * w + x);
  const seen = new Uint8Array(w * h);
  const stack = [y * w + x];
  const out: PixelWrite[] = [];
  while (stack.length) {
    const i = stack.pop()!;
    if (seen[i] || read(i) !== target) continue;
    seen[i] = 1;
    const px = i % w;
    const py = (i - px) / w;
    out.push([px, py, color]);
    if (px > 0) stack.push(i - 1);
    if (px < w - 1) stack.push(i + 1);
    if (py > 0) stack.push(i - w);
    if (py < h - 1) stack.push(i + w);
  }
  return out;
}

/** The color you see at (x, y): topmost visible, non-transparent layer. */
export function pickColor(doc: PixelDoc, frameId: string, x: number, y: number): Color | null {
  for (let i = doc.layers.length - 1; i >= 0; i--) {
    const layer = doc.layers[i]!;
    if (!layer.visible) continue;
    const cel = doc.cels.get(celKey(frameId, layer.id));
    if (!cel) continue;
    const o = (y * doc.width + x) * 4;
    if (cel[o + 3] === 0) continue;
    const hex = (n: number) => n.toString(16).padStart(2, "0");
    return `#${hex(cel[o]!)}${hex(cel[o + 1]!)}${hex(cel[o + 2]!)}${hex(cel[o + 3]!)}`;
  }
  return null;
}
