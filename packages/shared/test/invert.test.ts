import { describe, expect, it } from "vitest";
import {
  applyOp,
  createDoc,
  ellipsePoints,
  floodFill,
  invertOp,
  rectPoints,
  serializeDoc,
  type Op,
  type PixelDoc,
} from "../src/index.ts";

function setup(): { doc: PixelDoc; f: string; l: string } {
  const doc = createDoc({ name: "t", width: 6, height: 6 });
  const f = doc.frames[0]!.id;
  const l = doc.layers[0]!.id;
  applyOp(doc, { type: "setPixels", frameId: f, layerId: l, pixels: [[0, 0, "#ff0000"], [5, 5, "#00ff00"]] });
  return { doc, f, l };
}

/** Apply op, then its inverse, and check the doc is back where it started. */
function roundTrip(doc: PixelDoc, op: Op) {
  const before = JSON.stringify(serializeDoc(doc));
  const inverse = invertOp(doc, op);
  applyOp(doc, op);
  expect(JSON.stringify(serializeDoc(doc))).not.toBe(before);
  for (const inv of inverse) applyOp(doc, inv);
  expect(JSON.stringify(serializeDoc(doc))).toBe(before);
}

describe("invertOp", () => {
  it("undoes pixel writes, including repeated pixels", () => {
    const { doc, f, l } = setup();
    roundTrip(doc, { type: "setPixels", frameId: f, layerId: l, pixels: [[0, 0, "#0000ff"], [0, 0, "#ffffff"], [1, 1, "#123456"]] });
  });

  it("undoes layer removal with its pixels", () => {
    const { doc } = setup();
    applyOp(doc, { type: "addLayer", layer: { id: "l2", name: "Two", visible: true, opacity: 1 } });
    roundTrip(doc, { type: "removeLayer", layerId: doc.layers[0]!.id });
  });

  it("undoes frame removal, moves, renames and palette changes", () => {
    const { doc, f } = setup();
    applyOp(doc, { type: "addFrame", frame: { id: "f2", durationMs: 50 }, copyFromFrameId: f });
    roundTrip(doc, { type: "removeFrame", frameId: f });
    roundTrip(doc, { type: "moveFrame", frameId: "f2", index: 0 });
    roundTrip(doc, { type: "rename", name: "New name" });
    roundTrip(doc, { type: "setPalette", palette: ["#ffffff"] });
    roundTrip(doc, { type: "updateFrame", frameId: "f2", patch: { durationMs: 300 } });
    roundTrip(doc, { type: "putCel", frameId: f, layerId: doc.layers[0]!.id, data: null });
  });
});

describe("resize", () => {
  const at = (doc: PixelDoc, f: string, l: string, x: number, y: number) =>
    Array.from(doc.cels.get(`${f}:${l}`)!.subarray((y * doc.width + x) * 4, (y * doc.width + x) * 4 + 4));

  it("grows on the bottom and right, keeping pixels where they were", () => {
    const { doc, f, l } = setup();
    applyOp(doc, { type: "resize", width: 8, height: 7 });
    expect([doc.width, doc.height]).toEqual([8, 7]);
    expect(at(doc, f, l, 0, 0)).toEqual([255, 0, 0, 255]);
    expect(at(doc, f, l, 5, 5)).toEqual([0, 255, 0, 255]);
    expect(at(doc, f, l, 7, 6)).toEqual([0, 0, 0, 0]);
  });

  it("cuts only the bottom and right edges when shrinking", () => {
    const { doc, f, l } = setup();
    applyOp(doc, { type: "resize", width: 5, height: 6 });
    expect(at(doc, f, l, 0, 0)).toEqual([255, 0, 0, 255]);
    expect(doc.cels.get(`${f}:${l}`)!.length).toBe(5 * 6 * 4);
  });

  it("undoes a shrink with the cut pixels back", () => {
    const { doc } = setup();
    applyOp(doc, { type: "addFrame", frame: { id: "f2", durationMs: 50 }, copyFromFrameId: doc.frames[0]!.id });
    roundTrip(doc, { type: "resize", width: 3, height: 4 });
    roundTrip(doc, { type: "resize", width: 9, height: 2 });
    roundTrip(doc, { type: "resize", width: 10, height: 10 });
  });

  it("rejects bad sizes", () => {
    const { doc } = setup();
    expect(() => applyOp(doc, { type: "resize", width: 0, height: 4 })).toThrow();
    expect(() => applyOp(doc, { type: "resize", width: 4, height: 9999 })).toThrow();
  });
});

describe("raster", () => {
  it("fills a contiguous region only", () => {
    const { doc, f, l } = setup();
    // Wall down column 2.
    applyOp(doc, { type: "setPixels", frameId: f, layerId: l, pixels: [0, 1, 2, 3, 4, 5].map((y) => [2, y, "#000000"] as [number, number, string]) });
    const writes = floodFill(doc, f, l, 4, 0, "#ffffff");
    // Columns 3..5 minus the green pixel at (5,5).
    expect(writes.length).toBe(3 * 6 - 1);
    expect(writes.every(([x]) => x >= 3)).toBe(true);
  });

  it("draws rectangle outlines and filled ellipses", () => {
    expect(rectPoints(0, 0, 2, 2, false).length).toBe(8);
    expect(rectPoints(2, 2, 0, 0, true).length).toBe(9);
    const e = ellipsePoints(0, 0, 4, 4, true);
    expect(e).toContainEqual([2, 2]);
    expect(e).not.toContainEqual([0, 0]);
  });
});
