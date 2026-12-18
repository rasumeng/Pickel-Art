import { describe, expect, it } from "vitest";
import { applyOp, celKey, createDoc, mirrorPoints, moveRegion, pickColor, rectFromCorners } from "../src/index.ts";

function setup() {
  const doc = createDoc({ name: "t", width: 8, height: 8 });
  const frameId = doc.frames[0]!.id;
  const layerId = doc.layers[0]!.id;
  return { doc, frameId, layerId };
}

describe("rectFromCorners", () => {
  it("orders corners and clips to the canvas", () => {
    expect(rectFromCorners([5, 6], [2, 1], 8, 8)).toEqual({ x: 2, y: 1, w: 4, h: 6 });
    expect(rectFromCorners([-3, -3], [20, 2], 8, 8)).toEqual({ x: 0, y: 0, w: 8, h: 3 });
    expect(rectFromCorners([9, 9], [12, 12], 8, 8)).toBeNull();
  });
});

describe("moveRegion", () => {
  it("moves painted pixels and clears where they were", () => {
    const { doc, frameId, layerId } = setup();
    applyOp(doc, { type: "setPixels", frameId, layerId, pixels: [[1, 1, "#ff0000ff"], [2, 1, "#00ff00ff"]] });
    const pixels = moveRegion(doc, frameId, layerId, { x: 1, y: 1, w: 2, h: 1 }, 1, 2);
    applyOp(doc, { type: "setPixels", frameId, layerId, pixels });
    expect(pickColor(doc, frameId, 1, 1)).toBeNull();
    expect(pickColor(doc, frameId, 2, 1)).toBeNull();
    expect(pickColor(doc, frameId, 2, 3)).toBe("#ff0000ff");
    expect(pickColor(doc, frameId, 3, 3)).toBe("#00ff00ff");
  });

  it("keeps moved pixels where the old and new spots overlap", () => {
    const { doc, frameId, layerId } = setup();
    applyOp(doc, { type: "setPixels", frameId, layerId, pixels: [[1, 1, "#ff0000ff"], [2, 1, "#00ff00ff"]] });
    const pixels = moveRegion(doc, frameId, layerId, { x: 1, y: 1, w: 2, h: 1 }, 1, 0);
    applyOp(doc, { type: "setPixels", frameId, layerId, pixels });
    expect(pickColor(doc, frameId, 1, 1)).toBeNull();
    expect(pickColor(doc, frameId, 2, 1)).toBe("#ff0000ff");
    expect(pickColor(doc, frameId, 3, 1)).toBe("#00ff00ff");
  });

  it("drops pixels moved off the canvas and leaves transparent ones alone", () => {
    const { doc, frameId, layerId } = setup();
    applyOp(doc, { type: "setPixels", frameId, layerId, pixels: [[7, 0, "#ff0000ff"], [5, 0, "#0000ffff"]] });
    const pixels = moveRegion(doc, frameId, layerId, { x: 6, y: 0, w: 2, h: 1 }, 1, 0);
    expect(pixels).toEqual([[7, 0, null]]);
    applyOp(doc, { type: "setPixels", frameId, layerId, pixels });
    expect(pickColor(doc, frameId, 5, 0)).toBe("#0000ffff");
    expect(doc.cels.has(celKey(frameId, layerId))).toBe(true);
  });
});

describe("mirrorPoints", () => {
  it("reflects across the middle of the canvas", () => {
    expect(mirrorPoints([[1, 2]], 8, 6, { x: true, y: false })).toEqual([[1, 2], [6, 2]]);
    expect(mirrorPoints([[1, 2]], 8, 6, { x: false, y: true })).toEqual([[1, 2], [1, 3]]);
    expect(mirrorPoints([[1, 2]], 8, 6, { x: true, y: true })).toEqual([[1, 2], [6, 2], [1, 3], [6, 3]]);
  });

  it("skips repeats on the mirror line", () => {
    expect(mirrorPoints([[2, 0], [2, 1]], 5, 5, { x: true, y: false })).toEqual([[2, 0], [2, 1]]);
  });
});
