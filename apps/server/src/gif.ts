/**
 * Minimal animated GIF89a encoder for pixel art. Uses an exact palette when the
 * art has <= 255 colors (almost always for pixel art), otherwise falls back to
 * a 6x7x6 color cube. Pixels with alpha < 128 become transparent.
 */

export interface GifFrame {
  rgba: Uint8ClampedArray | Uint8Array;
  delayMs: number;
}

function scaleRgba(src: Uint8ClampedArray | Uint8Array, w: number, h: number, s: number): Uint8Array {
  if (s === 1) return new Uint8Array(src.buffer, src.byteOffset, src.byteLength);
  const out = new Uint8Array(w * s * h * s * 4);
  for (let y = 0; y < h * s; y++) {
    for (let x = 0; x < w * s; x++) {
      const si = (Math.floor(y / s) * w + Math.floor(x / s)) * 4;
      out.set(src.subarray(si, si + 4), (y * w * s + x) * 4);
    }
  }
  return out;
}

function lzwEncode(indices: Uint8Array, minCodeSize: number): Buffer {
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;
  let codeSize = minCodeSize + 1;
  let next = eoiCode + 1;
  const dict = new Map<number, number>();
  const bytes: number[] = [];
  let bitBuf = 0;
  let bitCount = 0;
  const emit = (code: number) => {
    bitBuf |= code << bitCount;
    bitCount += codeSize;
    while (bitCount >= 8) {
      bytes.push(bitBuf & 0xff);
      bitBuf >>>= 8;
      bitCount -= 8;
    }
  };

  emit(clearCode);
  let prefix = indices[0]!;
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i]!;
    const key = prefix * 256 + k;
    const found = dict.get(key);
    if (found !== undefined) {
      prefix = found;
      continue;
    }
    emit(prefix);
    if (next === 4096) {
      emit(clearCode);
      dict.clear();
      codeSize = minCodeSize + 1;
      next = eoiCode + 1;
    } else {
      if (next >= 1 << codeSize) codeSize++;
      dict.set(key, next++);
    }
    prefix = k;
  }
  emit(prefix);
  emit(eoiCode);
  if (bitCount > 0) bytes.push(bitBuf & 0xff);

  // Split into sub-blocks of at most 255 bytes.
  const out: number[] = [minCodeSize];
  for (let i = 0; i < bytes.length; i += 255) {
    const block = bytes.slice(i, i + 255);
    out.push(block.length, ...block);
  }
  out.push(0);
  return Buffer.from(out);
}

export function encodeGif(frames: GifFrame[], width: number, height: number, scale = 1): Buffer {
  if (!frames.length) throw new Error("GIF needs at least one frame");
  const s = Math.max(1, Math.floor(scale));
  const w = width * s;
  const h = height * s;
  const scaled = frames.map((f) => scaleRgba(f.rgba, width, height, s));

  // Build the palette. Index 0 is reserved for transparency.
  const colors = new Map<number, number>();
  let exact = true;
  for (const px of scaled) {
    for (let o = 0; o < px.length; o += 4) {
      if (px[o + 3]! < 128) continue;
      const key = (px[o]! << 16) | (px[o + 1]! << 8) | px[o + 2]!;
      if (!colors.has(key)) {
        if (colors.size >= 255) {
          exact = false;
          break;
        }
        colors.set(key, colors.size + 1);
      }
    }
    if (!exact) break;
  }

  const paletteRgb: number[] = [0, 0, 0];
  let indexOf: (r: number, g: number, b: number) => number;
  if (exact) {
    for (const key of colors.keys()) paletteRgb.push((key >> 16) & 0xff, (key >> 8) & 0xff, key & 0xff);
    indexOf = (r, g, b) => colors.get((r << 16) | (g << 8) | b)!;
  } else {
    for (let r = 0; r < 6; r++)
      for (let g = 0; g < 7; g++)
        for (let b = 0; b < 6; b++) paletteRgb.push(Math.round((r * 255) / 5), Math.round((g * 255) / 6), Math.round((b * 255) / 5));
    indexOf = (r, g, b) => 1 + Math.round((r * 5) / 255) * 42 + Math.round((g * 6) / 255) * 6 + Math.round((b * 5) / 255);
  }
  const count = paletteRgb.length / 3;
  let bits = 1;
  while (1 << bits < count) bits++;
  while (paletteRgb.length < (1 << bits) * 3) paletteRgb.push(0);
  const minCodeSize = Math.max(2, bits);

  const parts: Buffer[] = [];
  const header = Buffer.alloc(13);
  header.write("GIF89a", 0, "ascii");
  header.writeUInt16LE(w, 6);
  header.writeUInt16LE(h, 8);
  header[10] = 0x80 | (7 << 4) | (bits - 1); // global color table
  header[11] = 0; // background index
  header[12] = 0;
  parts.push(header, Buffer.from(paletteRgb));
  // Loop forever.
  parts.push(Buffer.from([0x21, 0xff, 0x0b, ...Buffer.from("NETSCAPE2.0", "ascii"), 0x03, 0x01, 0x00, 0x00, 0x00]));

  frames.forEach((frame, i) => {
    const px = scaled[i]!;
    const indices = new Uint8Array(w * h);
    for (let p = 0, o = 0; p < indices.length; p++, o += 4) {
      indices[p] = px[o + 3]! < 128 ? 0 : indexOf(px[o]!, px[o + 1]!, px[o + 2]!);
    }
    const delay = Math.max(2, Math.round(frame.delayMs / 10)); // centiseconds
    // Graphic control: dispose to background (2), transparent index 0.
    parts.push(Buffer.from([0x21, 0xf9, 0x04, (2 << 2) | 1, delay & 0xff, delay >> 8, 0, 0]));
    const desc = Buffer.alloc(10);
    desc[0] = 0x2c;
    desc.writeUInt16LE(0, 1);
    desc.writeUInt16LE(0, 3);
    desc.writeUInt16LE(w, 5);
    desc.writeUInt16LE(h, 7);
    desc[9] = 0;
    parts.push(desc, lzwEncode(indices, minCodeSize));
  });
  parts.push(Buffer.from([0x3b]));
  return Buffer.concat(parts);
}
