import { celKey, type PixelDoc } from "@pickel/shared";

/** Composite every visible layer of one frame into an offscreen canvas at 1:1. */
export function compositeFrame(doc: PixelDoc, frameId: string, target: HTMLCanvasElement): void {
  if (target.width !== doc.width) target.width = doc.width;
  if (target.height !== doc.height) target.height = doc.height;
  const ctx = target.getContext("2d")!;
  ctx.clearRect(0, 0, doc.width, doc.height);
  const scratch = document.createElement("canvas");
  scratch.width = doc.width;
  scratch.height = doc.height;
  const sctx = scratch.getContext("2d")!;
  for (const layer of doc.layers) {
    if (!layer.visible || layer.opacity === 0) continue;
    const cel = doc.cels.get(celKey(frameId, layer.id));
    if (!cel) continue;
    sctx.putImageData(new ImageData(new Uint8ClampedArray(cel), doc.width, doc.height), 0, 0);
    ctx.globalAlpha = layer.opacity;
    ctx.drawImage(scratch, 0, 0);
  }
  ctx.globalAlpha = 1;
}

/** Every integer point on the line from (x0,y0) to (x1,y1) (Bresenham). */
export function linePoints(x0: number, y0: number, x1: number, y1: number): [number, number][] {
  const points: [number, number][] = [];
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
