import { describe, expect, it } from "vitest";
import {
  applyOp,
  celKey,
  createDoc,
  deserializeDoc,
  normalizeColor,
  OpError,
  serializeDoc,
} from "../src/index.ts";

describe("colors", () => {
  it("normalizes short and long hex", () => {
    expect(normalizeColor("#F00")).toBe("#ff0000ff");
    expect(normalizeColor("#ff000080")).toBe("#ff000080");
    expect(() => normalizeColor("red")).toThrow();
  });
});

describe("applyOp", () => {
  const fresh = () => createDoc({ name: "t", width: 4, height: 4 });

  it("sets and erases pixels", () => {
    const doc = fresh();
    const frameId = doc.frames[0]!.id;
    const layerId = doc.layers[0]!.id;
    applyOp(doc, { type: "setPixels", frameId, layerId, pixels: [[1, 2, "#ff0000"]] });
    const cel = doc.cels.get(celKey(frameId, layerId))!;
    const o = (2 * 4 + 1) * 4;
    expect([...cel.slice(o, o + 4)]).toEqual([255, 0, 0, 255]);
    applyOp(doc, { type: "setPixels", frameId, layerId, pixels: [[1, 2, null]] });
    expect([...cel.slice(o, o + 4)]).toEqual([0, 0, 0, 0]);
  });

  it("rejects out-of-bounds writes without partially applying", () => {
    const doc = fresh();
    const frameId = doc.frames[0]!.id;
    const layerId = doc.layers[0]!.id;
    expect(() =>
      applyOp(doc, { type: "setPixels", frameId, layerId, pixels: [[0, 0, "#fff"], [9, 9, "#fff"]] }),
    ).toThrow(OpError);
    expect(doc.cels.size).toBe(0);
  });

  it("copies cels when adding a frame from another", () => {
    const doc = fresh();
    const frameId = doc.frames[0]!.id;
    const layerId = doc.layers[0]!.id;
    applyOp(doc, { type: "setPixels", frameId, layerId, pixels: [[0, 0, "#fff"]] });
    applyOp(doc, { type: "addFrame", frame: { id: "f2", durationMs: 100 }, copyFromFrameId: frameId });
    expect(doc.frames.map((f) => f.id)).toEqual([frameId, "f2"]);
    expect(doc.cels.get(celKey("f2", layerId))![3]).toBe(255);
  });

  it("won't remove the last layer or frame", () => {
    const doc = fresh();
    expect(() => applyOp(doc, { type: "removeLayer", layerId: doc.layers[0]!.id })).toThrow(OpError);
    expect(() => applyOp(doc, { type: "removeFrame", frameId: doc.frames[0]!.id })).toThrow(OpError);
  });
});

describe("serialization", () => {
  it("round-trips through JSON", () => {
    const doc = createDoc({ name: "rt", width: 8, height: 8 });
    const frameId = doc.frames[0]!.id;
    const layerId = doc.layers[0]!.id;
    applyOp(doc, { type: "setPixels", frameId, layerId, pixels: [[7, 7, "#12345678"]] });
    const back = deserializeDoc(JSON.parse(JSON.stringify(serializeDoc(doc))));
    expect(back.name).toBe("rt");
    expect([...back.cels.get(celKey(frameId, layerId))!.slice(-4)]).toEqual([0x12, 0x34, 0x56, 0x78]);
  });
});
