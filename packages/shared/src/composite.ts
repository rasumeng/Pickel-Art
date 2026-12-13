import { celKey, type PixelDoc } from "./doc.ts";

/**
 * Flatten the visible layers of one frame into a single RGBA buffer
 * (straight alpha, source-over), honoring layer opacity.
 * Pass `layerIds` to only include some layers.
 */
export function compositeRgba(doc: PixelDoc, frameId: string, layerIds?: string[]): Uint8ClampedArray {
  const out = new Uint8ClampedArray(doc.width * doc.height * 4);
  for (const layer of doc.layers) {
    if (layerIds ? !layerIds.includes(layer.id) : !layer.visible) continue;
    const cel = doc.cels.get(celKey(frameId, layer.id));
    if (!cel) continue;
    const opacity = layerIds ? 1 : layer.opacity;
    for (let o = 0; o < out.length; o += 4) {
      const sa = (cel[o + 3]! / 255) * opacity;
      if (sa === 0) continue;
      const da = out[o + 3]! / 255;
      const a = sa + da * (1 - sa);
      for (let c = 0; c < 3; c++) {
        out[o + c] = Math.round((cel[o + c]! * sa + out[o + c]! * da * (1 - sa)) / a);
      }
      out[o + 3] = Math.round(a * 255);
    }
  }
  return out;
}

/** Copy a rectangle out of an RGBA buffer. */
export function cropRgba(
  src: Uint8ClampedArray,
  srcWidth: number,
  x: number,
  y: number,
  width: number,
  height: number,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(width * height * 4);
  for (let row = 0; row < height; row++) {
    const start = ((y + row) * srcWidth + x) * 4;
    out.set(src.subarray(start, start + width * 4), row * width * 4);
  }
  return out;
}
