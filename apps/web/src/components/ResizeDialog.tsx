import { MAX_SIZE, type PixelDoc } from "@pickel/shared";
import { Minus, Plus, Scaling } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { History } from "../history.ts";
import { compositeFrame } from "../render.ts";

interface Props {
  doc: PixelDoc;
  frameId: string;
  history: History;
  onClose: () => void;
}

const clamp = (n: number) => Math.max(1, Math.min(MAX_SIZE, Math.round(n) || 1));

/** Painted pixels (in any frame or layer) that a new size would cut off the right or bottom. */
function countCut(doc: PixelDoc, width: number, height: number): number {
  if (width >= doc.width && height >= doc.height) return 0;
  let cut = 0;
  for (const cel of doc.cels.values()) {
    for (let y = 0; y < doc.height; y++) {
      for (let x = y < height ? width : 0; x < doc.width; x++) {
        if (cel[(y * doc.width + x) * 4 + 3] !== 0) cut++;
      }
    }
  }
  return cut;
}

/**
 * Change the size of an existing canvas. The top-left corner stays put, so
 * adding or removing rows and columns only touches the bottom and right edges.
 */
export function ResizeDialog({ doc, frameId, history, onClose }: Props) {
  const [width, setWidth] = useState(doc.width);
  const [height, setHeight] = useState(doc.height);
  const art = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (art.current) compositeFrame(doc, frameId, art.current);
  }, [doc, frameId]);

  const changed = width !== doc.width || height !== doc.height;
  const cut = countCut(doc, width, height);

  function apply() {
    if (changed && history.do({ type: "resize", width, height })) onClose();
  }

  // Preview: the new canvas, with the art pinned to its top-left corner.
  const boxW = Math.max(width, doc.width);
  const boxH = Math.max(height, doc.height);
  const pct = (n: number, of: number) => `${(n / of) * 100}%`;

  const stepper = (label: string, value: number, set: (n: number) => void, was: number) => (
    <label className="field">
      <span className="muted">
        {label} {value !== was && <span className="small">({value > was ? "+" : ""}{value - was} {label === "Width" ? "on the right" : "on the bottom"})</span>}
      </span>
      <div className="stepper">
        <button type="button" onClick={() => set(clamp(value - 1))} disabled={value <= 1} title={`Remove a ${label === "Width" ? "column" : "row"}`}>
          <Minus />
        </button>
        <input type="number" min={1} max={MAX_SIZE} value={value} onChange={(e) => set(clamp(Number(e.target.value)))} />
        <button type="button" onClick={() => set(clamp(value + 1))} disabled={value >= MAX_SIZE} title={`Add a ${label === "Width" ? "column" : "row"}`}>
          <Plus />
        </button>
      </div>
    </label>
  );

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>Canvas size</h2>
        <p className="muted small">
          Rows and columns are added or removed on the bottom and right edges only, so the rest of your art stays exactly where it is. This changes every frame and layer.
        </p>
        <div className="resize-body">
          <div className="resize-fields">
            {stepper("Width", width, setWidth, doc.width)}
            {stepper("Height", height, setHeight, doc.height)}
          </div>
          <div className="resize-preview" style={{ aspectRatio: `${boxW} / ${boxH}` }}>
            <div className="resize-new" style={{ width: pct(width, boxW), height: pct(height, boxH) }} />
            <canvas ref={art} style={{ width: pct(doc.width, boxW), height: pct(doc.height, boxH) }} />
            {width < doc.width && (
              <div className="resize-cut" style={{ left: pct(width, boxW), width: pct(doc.width - width, boxW), height: pct(doc.height, boxH) }} />
            )}
            {height < doc.height && (
              <div className="resize-cut" style={{ top: pct(height, boxH), width: pct(Math.min(width, doc.width), boxW), height: pct(doc.height - height, boxH) }} />
            )}
            <div className="resize-old" style={{ width: pct(doc.width, boxW), height: pct(doc.height, boxH) }} />
          </div>
        </div>
        <p className="muted small">
          {doc.width}×{doc.height} → <strong>{width}×{height}</strong>
        </p>
        {cut > 0 && (
          <p className="warning-text small">
            {cut} painted pixel{cut === 1 ? "" : "s"} past the new edge will be cut. Undo brings them back.
          </p>
        )}
        <div className="modal-actions">
          <button onClick={onClose}>Cancel</button>
          <button className="primary" disabled={!changed} onClick={apply}>
            <Scaling /> Resize
          </button>
        </div>
      </div>
    </div>
  );
}
