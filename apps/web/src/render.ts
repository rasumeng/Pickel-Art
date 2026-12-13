import { celKey, type PixelDoc } from "@pickel/shared";

/** Draw one layer of one frame, at full opacity, into a canvas at 1:1. */
export function drawLayer(doc: PixelDoc, frameId: string, layerId: string, target: HTMLCanvasElement): void {
  target.width = doc.width; // also clears it
  target.height = doc.height;
  const cel = doc.cels.get(celKey(frameId, layerId));
  if (cel) target.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(cel), doc.width, doc.height), 0, 0);
}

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
