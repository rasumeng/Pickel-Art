import { describe, expect, it } from "vitest";
import { encodeGif } from "../src/gif.ts";

describe("encodeGif", () => {
  it("writes a looping GIF89a with one image per frame", () => {
    const w = 4;
    const h = 4;
    const red = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < w * h; i++) red.set([255, 0, 0, i % 2 ? 255 : 0], i * 4);
    const blue = new Uint8ClampedArray(w * h * 4).fill(255).map((v, i) => (i % 4 === 0 || i % 4 === 1 ? 0 : v));
    const gif = encodeGif([{ rgba: red, delayMs: 100 }, { rgba: blue, delayMs: 250 }], w, h, 3);
    expect(gif.subarray(0, 6).toString("ascii")).toBe("GIF89a");
    expect(gif.readUInt16LE(6)).toBe(12);
    expect(gif.includes(Buffer.from("NETSCAPE2.0"))).toBe(true);
    expect(gif.filter((b, i) => b === 0x2c && gif[i - 8] === 0x21 && gif[i - 7] === 0xf9).length).toBe(2);
    expect(gif[gif.length - 1]).toBe(0x3b);
  });

  it("handles more than 255 colors", () => {
    const w = 32;
    const rgba = new Uint8ClampedArray(w * w * 4);
    for (let i = 0; i < w * w; i++) rgba.set([i & 0xff, (i >> 2) & 0xff, (i * 7) & 0xff, 255], i * 4);
    expect(() => encodeGif([{ rgba, delayMs: 100 }], w, w)).not.toThrow();
  });
});
