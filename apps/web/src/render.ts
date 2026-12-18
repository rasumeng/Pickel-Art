import { celKey, compositeRgba, type PixelDoc } from "@pickel/shared";

/** Draw one layer of one frame, at full opacity, into a canvas at 1:1. */
export function drawLayer(doc: PixelDoc, frameId: string, layerId: string, target: HTMLCanvasElement): void {
  target.width = doc.width; // also clears it
  target.height = doc.height;
  const cel = doc.cels.get(celKey(frameId, layerId));
  if (cel) target.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(cel), doc.width, doc.height), 0, 0);
}

/**
 * Composite every visible layer of one frame into a canvas at 1:1.
 *
 * The layers are blended in JavaScript (the same code the PC uses for exports)
 * and written with a single putImageData. Safari on iPad can drop layers when
 * one scratch canvas is refilled with putImageData and drawn with drawImage
 * several times in a row, because it defers the draws; so no canvas-to-canvas
 * drawing happens here.
 */
export function compositeFrame(doc: PixelDoc, frameId: string, target: HTMLCanvasElement): void {
  if (target.width !== doc.width) target.width = doc.width;
  if (target.height !== doc.height) target.height = doc.height;
  const rgba = compositeRgba(doc, frameId);
  target.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(rgba.buffer as ArrayBuffer), doc.width, doc.height), 0, 0);
}
