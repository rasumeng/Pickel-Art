import { normalizeColor, type Color, type PixelWrite } from "@pickel/shared";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { compositeFrame, linePoints } from "../render.ts";
import { useSync } from "../useSync.ts";

type Tool = "pencil" | "eraser";

let checkerCanvas: HTMLCanvasElement | null = null;
function checker(): HTMLCanvasElement {
  if (checkerCanvas) return checkerCanvas;
  checkerCanvas = document.createElement("canvas");
  checkerCanvas.width = checkerCanvas.height = 2;
  const c = checkerCanvas.getContext("2d")!;
  c.fillStyle = "#2c2e44";
  c.fillRect(0, 0, 2, 2);
  c.fillStyle = "#3a3d55";
  c.fillRect(1, 0, 1, 1);
  c.fillRect(0, 1, 1, 1);
  return checkerCanvas;
}

export function Editor() {
  const sync = useSync();
  const doc = sync.doc;
  const [tool, setTool] = useState<Tool>("pencil");
  const [color, setColor] = useState<Color>("#000000ff");
  const [showGrid, setShowGrid] = useState(true);
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const frameCanvas = useRef<HTMLCanvasElement>(document.createElement("canvas"));
  const [box, setBox] = useState({ w: 0, h: 0 });

  // Which frame/layer we draw on. Step 2 adds pickers for these.
  const frameId = doc?.frames[0]?.id;
  const layerId = doc?.layers[doc.layers.length - 1]?.id;

  // Track the available space so the canvas fits the screen.
  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const r = entry!.contentRect;
      setBox({ w: r.width, h: r.height });
    });
    ro.observe(el);
    return () => ro.disconnect();
    // The stage only mounts once the doc has loaded.
  }, [doc !== null]);

  const scale = doc ? Math.max(1, Math.floor(Math.min(box.w / doc.width, box.h / doc.height) * 0.95)) : 1;

  // Redraw whenever the doc changes (local strokes or remote ops).
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!doc || !canvas || !frameId) return;
    const dpr = window.devicePixelRatio || 1;
    const cssW = doc.width * scale;
    const cssH = doc.height * scale;
    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${cssH}px`;
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    const ctx = canvas.getContext("2d")!;
    const px = scale * dpr;

    // Checkerboard for transparency: a 2x2 pattern scaled up, one cell per pixel.
    ctx.imageSmoothingEnabled = false;
    ctx.save();
    ctx.scale(px, px);
    ctx.fillStyle = ctx.createPattern(checker(), "repeat")!;
    ctx.fillRect(0, 0, doc.width, doc.height);
    ctx.restore();
    compositeFrame(doc, frameId, frameCanvas.current);
    ctx.drawImage(frameCanvas.current, 0, 0, canvas.width, canvas.height);

    if (showGrid && scale >= 8) {
      ctx.strokeStyle = "rgba(255,255,255,0.08)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = 1; x < doc.width; x++) {
        ctx.moveTo(Math.round(x * px) + 0.5, 0);
        ctx.lineTo(Math.round(x * px) + 0.5, canvas.height);
      }
      for (let y = 1; y < doc.height; y++) {
        ctx.moveTo(0, Math.round(y * px) + 0.5);
        ctx.lineTo(canvas.width, Math.round(y * px) + 0.5);
      }
      ctx.stroke();
    }
  }, [doc, sync.revision, scale, frameId, showGrid]);

  // --- Drawing -------------------------------------------------------------
  const stroke = useRef<{ last: [number, number] | null; pending: PixelWrite[]; raf: number }>({
    last: null,
    pending: [],
    raf: 0,
  });
  const penSeen = useRef(false);

  function toPixel(e: PointerEvent | React.PointerEvent): [number, number] | null {
    const canvas = canvasRef.current;
    if (!canvas || !doc) return null;
    const r = canvas.getBoundingClientRect();
    const x = Math.floor(((e.clientX - r.left) / r.width) * doc.width);
    const y = Math.floor(((e.clientY - r.top) / r.height) * doc.height);
    return [x, y];
  }

  function flush() {
    const s = stroke.current;
    s.raf = 0;
    if (!s.pending.length || !frameId || !layerId) return;
    const pixels = s.pending;
    s.pending = [];
    sync.dispatch({ type: "setPixels", frameId, layerId, pixels });
  }

  function paint(to: [number, number]) {
    if (!doc) return;
    const s = stroke.current;
    const from = s.last ?? to;
    const value = tool === "eraser" ? null : color;
    for (const [x, y] of linePoints(from[0], from[1], to[0], to[1])) {
      if (x >= 0 && y >= 0 && x < doc.width && y < doc.height) s.pending.push([x, y, value]);
    }
    s.last = to;
    if (!s.raf) s.raf = requestAnimationFrame(flush);
  }

  function onPointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    if (e.pointerType === "pen") penSeen.current = true;
    // Palm rejection: once the Apple Pencil has been used, fingers don't draw.
    if (e.pointerType === "touch" && penSeen.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    stroke.current.last = null;
    const p = toPixel(e);
    if (p) paint(p);
  }

  function onPointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const events = e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent];
    for (const ev of events.length ? events : [e.nativeEvent]) {
      const p = toPixel(ev);
      if (p) paint(p);
    }
  }

  function onPointerUp(e: React.PointerEvent<HTMLCanvasElement>) {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    stroke.current.last = null;
    if (stroke.current.raf) cancelAnimationFrame(stroke.current.raf);
    flush();
  }

  if (!doc) return <div className="center muted">{sync.state === "online" ? "Loading…" : "Waiting for your PC…"}</div>;

  return (
    <div className="editor">
      <aside className="toolbar">
        <button className={tool === "pencil" ? "selected" : ""} onClick={() => setTool("pencil")} title="Pencil">
          ✏️
        </button>
        <button className={tool === "eraser" ? "selected" : ""} onClick={() => setTool("eraser")} title="Eraser">
          🩹
        </button>
        <button className={showGrid ? "selected" : ""} onClick={() => setShowGrid((g) => !g)} title="Grid">
          #
        </button>
        <div className="divider" />
        <div className="palette">
          {doc.palette.map((c) => (
            <button
              key={c}
              className={`swatch ${c === color && tool === "pencil" ? "selected" : ""}`}
              style={{ background: c }}
              onClick={() => {
                setColor(c);
                setTool("pencil");
              }}
            />
          ))}
        </div>
        <label className="custom-color" title="Custom color">
          <input
            type="color"
            value={color.slice(0, 7)}
            onChange={(e) => {
              setColor(normalizeColor(e.target.value));
              setTool("pencil");
            }}
          />
          <span style={{ background: color }} />
        </label>
      </aside>
      <div className="stage" ref={wrapRef}>
        <canvas
          ref={canvasRef}
          className="pixels"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        />
      </div>
    </div>
  );
}
