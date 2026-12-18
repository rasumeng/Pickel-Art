import {
  applyOp,
  celKey,
  ellipsePoints,
  moveRegion,
  rectFromCorners,
  clipRect,
  type Rect,
  floodFill,
  linePoints,
  mirrorPoints,
  type Mirror,
  pickColor,
  rectPoints,
  rgbaToColor,
  base64ToBytes,
  stampOps,
  type Template,
  type Color,
  type PixelDoc,
  type PixelWrite,
  type Point,
} from "@pickel/shared";
import { Maximize } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { History } from "../history.ts";
import { compositeFrame } from "../render.ts";

export type Tool = "pencil" | "eraser" | "fill" | "picker" | "line" | "rect" | "ellipse" | "stamp" | "select" | "move";

interface Props {
  doc: PixelDoc;
  revision: number;
  frameId: string;
  layerId: string;
  tool: Tool;
  color: Color;
  filled: boolean;
  showGrid: boolean;
  history: History;
  /** Which transparency checkerboard to draw; colors come from styles.css. */
  lightBackdrop: boolean;
  /** Template placed by the stamp tool. */
  stamp: Template | null;
  /** Show neighboring frames faintly behind the current one. */
  onionSkin: boolean;
  /** Playback in progress: show only, no drawing. */
  readOnly: boolean;
  onPickColor: (color: Color) => void;
  /** Mirror lines: drawing on one side also draws on the other. */
  mirror: Mirror;
  /** Boxed area for the select and move tools, or null. */
  selection: Rect | null;
  setSelection: (rect: Rect | null) => void;
  /** Extra buttons for the corner, next to the zoom. */
  children?: React.ReactNode;
}

interface View {
  zoom: number;
  panX: number;
  panY: number;
}

interface TouchPoint {
  x: number;
  y: number;
  startX: number;
  startY: number;
}

interface Gesture {
  startTime: number;
  maxTouches: number;
  moved: boolean;
  base: View;
  /** Midpoint (or single finger) position and finger distance at baseline. */
  mid0: { x: number; y: number };
  d0: number;
}

interface Drawing {
  pointerId: number;
  pointerType: string;
  /** "drag" is a select or move tool drag that carries the selected pixels. */
  tool: Tool | "drag";
  /** Area being dragged (drag only). */
  region?: Rect;
  start: Point;
  last: Point | null;
  pending: PixelWrite[];
  raf: number;
}

const MIN_ZOOM = 0.5;
const MAX_ZOOM = 24;
const clampZoom = (z: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));

/** On-screen size of one checker square, the same at every zoom so it never reads as art. */
const CHECKER_PX = 8;

function checker(a: string, b: string, cell: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = cell * 2;
  const c = canvas.getContext("2d")!;
  c.fillStyle = a;
  c.fillRect(0, 0, cell * 2, cell * 2);
  c.fillStyle = b;
  c.fillRect(cell, 0, cell, cell);
  c.fillRect(0, cell, cell, cell);
  return canvas;
}

/**
 * The drawing surface. Apple Pencil and mouse draw; fingers pinch to zoom and
 * drag to pan (one finger pans once the Pencil has been used). Two-finger tap
 * undoes, three-finger tap redoes.
 */
export function Stage(props: Props) {
  const { doc, revision, frameId, layerId, tool, color, filled, showGrid, history, lightBackdrop, stamp, onionSkin, readOnly, onPickColor, selection, setSelection, mirror, children } = props;
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // One offscreen canvas per frame drawn in a render: refilling a canvas that was
  // just drawn from makes Safari lose the earlier draw.
  const frameCanvas = useRef<HTMLCanvasElement>(document.createElement("canvas"));
  const onionCanvases = useRef([document.createElement("canvas"), document.createElement("canvas")]);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [view, setView] = useState<View>({ zoom: 1, panX: 0, panY: 0 });
  const viewRef = useRef(view);
  viewRef.current = view;
  const [preview, setPreview] = useState<PixelWrite[] | null>(null);
  /** How far the selected pixels are being dragged right now. */
  const [dragOffset, setDragOffset] = useState<Point | null>(null);

  const touches = useRef(new Map<number, TouchPoint>());
  const gesture = useRef<Gesture | null>(null);
  const drawing = useRef<Drawing | null>(null);
  const penSeen = useRef(false);

  // Latest props for event handlers that outlive a render.
  const live = useRef(props);
  live.current = props;

  useLayoutEffect(() => {
    const el = stageRef.current!;
    const ro = new ResizeObserver(([entry]) => {
      const r = entry!.contentRect;
      setBox({ w: r.width, h: r.height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => setView({ zoom: 1, panX: 0, panY: 0 }), [doc.id]);

  // Size of one pixel on screen at zoom 1 ("fit").
  // Whole device pixels, so art stays crisp while using nearly all the room.
  const dpr = window.devicePixelRatio || 1;
  const fit = Math.max(1, Math.floor(Math.min(box.w / doc.width, box.h / doc.height) * 0.96 * dpr) / dpr);

  // ---- Rendering -----------------------------------------------------------
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const cssW = doc.width * fit;
    const cssH = doc.height * fit;
    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${cssH}px`;
    // Render sharper when zoomed in so grid lines stay thin.
    const res = dpr * Math.min(Math.max(1, Math.round(view.zoom)), 4);
    const w = Math.min(4096, Math.round(cssW * res));
    const h = Math.min(4096, Math.round(cssH * res));
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    const px = w / doc.width;
    const ctx = canvas.getContext("2d")!;
    ctx.imageSmoothingEnabled = false;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const css = getComputedStyle(canvas);
    const cell = Math.max(1, Math.round((CHECKER_PX * w) / (cssW * view.zoom)));
    ctx.fillStyle = ctx.createPattern(
      checker(css.getPropertyValue("--checker-a"), css.getPropertyValue("--checker-b"), cell),
      "repeat",
    )!;
    ctx.fillRect(0, 0, w, h);

    if (onionSkin && !readOnly) {
      const i = doc.frames.findIndex((f) => f.id === frameId);
      const neighbors: [string | undefined, number][] = [
        [doc.frames[i - 1]?.id, 0.3],
        [doc.frames[i + 1]?.id, 0.15],
      ];
      neighbors.forEach(([id, alpha], n) => {
        if (!id) return;
        const onion = onionCanvases.current[n]!;
        compositeFrame(doc, id, onion);
        ctx.globalAlpha = alpha;
        ctx.drawImage(onion, 0, 0, w, h);
      });
      ctx.globalAlpha = 1;
    }
    compositeFrame(draggedDoc() ?? doc, frameId, frameCanvas.current);
    ctx.drawImage(frameCanvas.current, 0, 0, w, h);

    if (preview) {
      for (const [x, y, c] of preview) {
        if (!c) continue;
        ctx.fillStyle = c;
        ctx.fillRect(x * px, y * px, px, px);
      }
    }

    if (showGrid && fit * view.zoom >= 8) {
      ctx.strokeStyle = css.getPropertyValue("--grid-line");
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = 1; x < doc.width; x++) {
        ctx.moveTo(Math.round(x * px) + 0.5, 0);
        ctx.lineTo(Math.round(x * px) + 0.5, h);
      }
      for (let y = 1; y < doc.height; y++) {
        ctx.moveTo(0, Math.round(y * px) + 0.5);
        ctx.lineTo(w, Math.round(y * px) + 0.5);
      }
      ctx.stroke();
    }

    // Mirror lines through the middle of the canvas.
    if ((mirror.x || mirror.y) && !readOnly) {
      ctx.strokeStyle = css.getPropertyValue("--mirror-line") || "#ff3d8b";
      ctx.lineWidth = Math.max(1, Math.round((w / cssW / view.zoom) * 2));
      ctx.setLineDash([ctx.lineWidth * 3, ctx.lineWidth * 2]);
      ctx.beginPath();
      if (mirror.x) {
        ctx.moveTo(Math.round(w / 2), 0);
        ctx.lineTo(Math.round(w / 2), h);
      }
      if (mirror.y) {
        ctx.moveTo(0, Math.round(h / 2));
        ctx.lineTo(w, Math.round(h / 2));
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Selection box, moving with the drag. Dashed black and white so it shows on any art.
    const sel = selection && dragOffset ? { ...selection, x: selection.x + dragOffset[0], y: selection.y + dragOffset[1] } : selection;
    if (sel && !readOnly) {
      const x0 = Math.round(sel.x * px) + 0.5;
      const y0 = Math.round(sel.y * px) + 0.5;
      const bw = Math.round(sel.w * px) - 1;
      const bh = Math.round(sel.h * px) - 1;
      const lw = Math.max(1, Math.round(w / cssW / view.zoom * 1.5));
      const dash = lw * 4;
      ctx.lineWidth = lw;
      ctx.setLineDash([dash, dash]);
      ctx.strokeStyle = "#ffffff";
      ctx.strokeRect(x0, y0, bw, bh);
      ctx.lineDashOffset = dash;
      ctx.strokeStyle = "#15281d";
      ctx.strokeRect(x0, y0, bw, bh);
      ctx.setLineDash([]);
      ctx.lineDashOffset = 0;
    }
  }, [doc, revision, frameId, fit, view.zoom, preview, showGrid, lightBackdrop, onionSkin, readOnly, selection, dragOffset, mirror]);

  /** A copy of the document with the selected pixels shown at their dragged spot. */
  function draggedDoc(): PixelDoc | null {
    const d = drawing.current;
    if (!dragOffset || !d?.region) return null;
    const pixels = moveRegion(doc, frameId, layerId, d.region, dragOffset[0], dragOffset[1]);
    if (!pixels.length) return null;
    const key = celKey(frameId, layerId);
    const cels = new Map(doc.cels);
    cels.set(key, new Uint8ClampedArray(doc.cels.get(key)!));
    const copy = { ...doc, cels };
    applyOp(copy, { type: "setPixels", frameId, layerId, pixels });
    return copy;
  }

  // ---- Coordinates ---------------------------------------------------------
  function stageCenter() {
    const r = stageRef.current!.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }

  function toPixel(e: { clientX: number; clientY: number }): Point {
    const r = canvasRef.current!.getBoundingClientRect();
    return [
      Math.floor(((e.clientX - r.left) / r.width) * doc.width),
      Math.floor(((e.clientY - r.top) / r.height) * doc.height),
    ];
  }

  const inBounds = ([x, y]: Point) => x >= 0 && y >= 0 && x < doc.width && y < doc.height;
  const inRect = ([x, y]: Point, r: Rect) => x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;

  /** Zoom to `zoom` keeping the screen point `at` fixed. */
  function zoomAbout(base: View, zoom: number, at: { x: number; y: number }, from = at): View {
    const c = stageCenter();
    const qx = (from.x - c.x - base.panX) / base.zoom;
    const qy = (from.y - c.y - base.panY) / base.zoom;
    const z = clampZoom(zoom);
    return { zoom: z, panX: at.x - c.x - z * qx, panY: at.y - c.y - z * qy };
  }

  // Wheel / trackpad zoom (desktop). Needs a non-passive listener.
  useEffect(() => {
    const el = stageRef.current!;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002));
      setView((v) => zoomAbout(v, v.zoom * factor, { x: e.clientX, y: e.clientY }));
    };
    // Stop Safari's own pinch-zoom of the page.
    const stop = (e: Event) => e.preventDefault();
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("gesturestart", stop);
    return () => {
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("gesturestart", stop);
    };
  }, []);

  // ---- Gestures ------------------------------------------------------------
  function touchSummary() {
    const pts = [...touches.current.values()];
    const a = pts[0]!;
    const b = pts[1];
    if (!b) return { mid: { x: a.x, y: a.y }, d: 0 };
    return { mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, d: Math.hypot(a.x - b.x, a.y - b.y) };
  }

  function rebaseGesture() {
    if (touches.current.size === 0) return;
    const { mid, d } = touchSummary();
    const g = gesture.current;
    gesture.current = {
      startTime: g?.startTime ?? performance.now(),
      maxTouches: Math.max(g?.maxTouches ?? 0, touches.current.size),
      moved: g?.moved ?? false,
      base: viewRef.current,
      mid0: mid,
      d0: d,
    };
  }

  function updateGesture() {
    const g = gesture.current;
    if (!g) return;
    const { mid, d } = touchSummary();
    if (touches.current.size >= 2 && g.d0 > 0) {
      setView(zoomAbout(g.base, g.base.zoom * (d / g.d0), mid, g.mid0));
    } else {
      setView({ ...g.base, panX: g.base.panX + mid.x - g.mid0.x, panY: g.base.panY + mid.y - g.mid0.y });
    }
  }

  // ---- Drawing -------------------------------------------------------------
  function flush() {
    const d = drawing.current;
    if (!d) return;
    d.raf = 0;
    if (!d.pending.length) return;
    const pixels = d.pending;
    d.pending = [];
    const { frameId, layerId, history } = live.current;
    history.do({ type: "setPixels", frameId, layerId, pixels });
  }

  function shapePoints(d: Drawing, to: Point): Point[] {
    const [x0, y0] = d.start;
    const [x1, y1] = to;
    const { filled } = live.current;
    if (d.tool === "line") return linePoints(x0, y0, x1, y1);
    if (d.tool === "rect") return rectPoints(x0, y0, x1, y1, filled);
    return ellipsePoints(x0, y0, x1, y1, filled);
  }

  /** Points plus their mirror images, when mirroring is on. */
  function mirrored(points: Point[]): Point[] {
    return mirrorPoints(points, doc.width, doc.height, live.current.mirror);
  }

  /** Top-left corner that centers the stamp template on pixel p. */
  function stampOrigin(t: Template, p: Point): Point {
    return [p[0] - Math.floor(t.width / 2), p[1] - Math.floor(t.height / 2)];
  }

  function stampPreview(t: Template, p: Point): PixelWrite[] {
    const [ox, oy] = stampOrigin(t, p);
    const rgba = base64ToBytes(t.frames[0]!);
    const out: PixelWrite[] = [];
    for (let ty = 0; ty < t.height; ty++) {
      for (let tx = 0; tx < t.width; tx++) {
        const o = (ty * t.width + tx) * 4;
        const c = rgbaToColor(rgba[o]!, rgba[o + 1]!, rgba[o + 2]!, rgba[o + 3]!);
        if (c && inBounds([ox + tx, oy + ty])) out.push([ox + tx, oy + ty, c]);
      }
    }
    return out;
  }

  function startDraw(e: React.PointerEvent) {
    const p = toPixel(e);
    const { tool, color, frameId, layerId, stamp } = live.current;
    if (tool === "stamp" && !stamp) return; // template still loading
    if (tool === "select" || tool === "move") {
      const { selection } = live.current;
      const full: Rect = { x: 0, y: 0, w: doc.width, h: doc.height };
      // Move drags the selection from anywhere (or the whole layer if nothing is boxed);
      // Select drags it only when you start inside the box, and otherwise boxes a new area.
      const region = tool === "move" ? (selection ?? full) : selection && inRect(p, selection) ? selection : null;
      drawing.current = { pointerId: e.pointerId, pointerType: e.pointerType, tool: region ? "drag" : "select", region: region ?? undefined, start: p, last: p, pending: [], raf: 0 };
      if (region) setDragOffset([0, 0]);
      return;
    }
    if (tool === "fill") {
      if (inBounds(p)) {
        // Fill each mirrored spot, reading the cel before any of the fills land.
        const pixels = mirrored([p]).flatMap(([x, y]) => floodFill(doc, frameId, layerId, x, y, color));
        if (pixels.length) history.do({ type: "setPixels", frameId, layerId, pixels });
      }
      return;
    }
    const d: Drawing = { pointerId: e.pointerId, pointerType: e.pointerType, tool, start: p, last: null, pending: [], raf: 0 };
    drawing.current = d;
    if (tool === "pencil" || tool === "eraser") history.begin();
    continueDraw(p);
  }

  function continueDraw(p: Point) {
    const d = drawing.current;
    if (!d) return;
    const { color, frameId } = live.current;
    switch (d.tool) {
      case "pencil":
      case "eraser": {
        const from = d.last ?? p;
        const value = d.tool === "eraser" ? null : color;
        for (const pt of mirrored(linePoints(from[0], from[1], p[0], p[1]))) if (inBounds(pt)) d.pending.push([pt[0], pt[1], value]);
        d.last = p;
        if (!d.raf) d.raf = requestAnimationFrame(flush);
        return;
      }
      case "stamp": {
        d.last = p;
        const t = live.current.stamp;
        if (t) setPreview(stampPreview(t, p));
        return;
      }
      case "drag": {
        d.last = p;
        setDragOffset([p[0] - d.start[0], p[1] - d.start[1]]);
        return;
      }
      case "select": {
        d.last = p;
        live.current.setSelection(rectFromCorners(d.start, p, doc.width, doc.height));
        return;
      }
      case "picker": {
        if (inBounds(p)) {
          const c = pickColor(doc, frameId, p[0], p[1]);
          if (c) onPickColor(c);
        }
        return;
      }
      default:
        d.last = p;
        setPreview(mirrored(shapePoints(d, p)).filter(inBounds).map(([x, y]) => [x, y, color]));
    }
  }

  function finishDraw() {
    const d = drawing.current;
    if (!d) return;
    drawing.current = null;
    if (d.tool === "pencil" || d.tool === "eraser") {
      if (d.raf) cancelAnimationFrame(d.raf);
      drawing.current = d;
      flush();
      drawing.current = null;
      history.end();
    } else if (d.tool === "drag") {
      setDragOffset(null);
      const { frameId, layerId, selection, setSelection } = live.current;
      const end = d.last ?? d.start;
      const [dx, dy] = [end[0] - d.start[0], end[1] - d.start[1]];
      const region = d.region!;
      const pixels = moveRegion(doc, frameId, layerId, region, dx, dy);
      if (pixels.length) history.do({ type: "setPixels", frameId, layerId, pixels });
      if (selection && (dx || dy)) setSelection(clipRect({ ...region, x: region.x + dx, y: region.y + dy }, doc.width, doc.height));
    } else if (d.tool === "select") {
      // A tap without a drag clears the box.
      const end = d.last ?? d.start;
      if (end[0] === d.start[0] && end[1] === d.start[1]) live.current.setSelection(null);
    } else if (d.tool === "stamp") {
      setPreview(null);
      const { stamp: t, frameId, layerId } = live.current;
      if (!t) return;
      const [x, y] = stampOrigin(t, d.last ?? d.start);
      try {
        const ops = stampOps(doc, t, { x, y, frameId, layerId });
        if (ops.length) history.do(...ops);
      } catch (err) {
        console.error(err);
      }
    } else if (d.tool === "line" || d.tool === "rect" || d.tool === "ellipse") {
      setPreview(null);
      const { color, frameId, layerId } = live.current;
      const pixels: PixelWrite[] = mirrored(shapePoints(d, d.last ?? d.start))
        .filter(inBounds)
        .map(([x, y]) => [x, y, color]);
      if (pixels.length) history.do({ type: "setPixels", frameId, layerId, pixels });
    }
  }

  function cancelDraw() {
    const d = drawing.current;
    if (!d) return;
    if (d.raf) cancelAnimationFrame(d.raf);
    drawing.current = null;
    setPreview(null);
    setDragOffset(null);
    if (d.tool === "pencil" || d.tool === "eraser") history.cancel();
  }

  // ---- Pointer events ------------------------------------------------------
  function onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    e.currentTarget.setPointerCapture(e.pointerId);
    if (e.pointerType === "pen") penSeen.current = true;

    if (e.pointerType === "touch") {
      touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY });
      // A second finger turns a finger stroke into a gesture.
      if (drawing.current?.pointerType === "touch") cancelDraw();
      if (penSeen.current || touches.current.size >= 2 || gesture.current) {
        rebaseGesture();
        return;
      }
    }
    if (drawing.current || live.current.readOnly) return;
    startDraw(e);
  }

  function onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const t = touches.current.get(e.pointerId);
    if (t) {
      t.x = e.clientX;
      t.y = e.clientY;
      if (gesture.current) {
        if (Math.hypot(t.x - t.startX, t.y - t.startY) > 10) gesture.current.moved = true;
        updateGesture();
        return;
      }
    }
    const d = drawing.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const events = e.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const ev of events.length ? events : [e.nativeEvent]) continueDraw(toPixel(ev));
  }

  function onPointerUp(e: React.PointerEvent<HTMLDivElement>) {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    if (touches.current.delete(e.pointerId) && gesture.current) {
      if (touches.current.size > 0) {
        rebaseGesture();
      } else {
        const g = gesture.current;
        gesture.current = null;
        const quick = performance.now() - g.startTime < 300;
        if (quick && !g.moved && g.maxTouches === 2) live.current.history.undo();
        if (quick && !g.moved && g.maxTouches === 3) live.current.history.redo();
      }
      return;
    }
    if (drawing.current?.pointerId === e.pointerId) {
      if (e.type === "pointercancel") cancelDraw();
      else finishDraw();
    }
  }

  const cursor = tool === "picker" ? "copy" : tool === "fill" ? "cell" : tool === "move" ? "move" : "crosshair";

  return (
    <div
      className="stage"
      ref={stageRef}
      style={{ cursor }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <canvas
        ref={canvasRef}
        className="pixels"
        style={{ transform: `translate(${view.panX}px, ${view.panY}px) scale(${view.zoom})`, "--zoom": view.zoom } as React.CSSProperties}
      />
      {/* Keep the stage from capturing the pointer and drawing under the buttons. */}
      <div className="stage-buttons" onPointerDown={(e) => e.stopPropagation()}>
        {children}
        <button className="zoom" title="Fit to screen" onClick={() => setView({ zoom: 1, panX: 0, panY: 0 })}>
          <Maximize /> {Math.round(view.zoom * 100)}%
        </button>
      </div>
    </div>
  );
}
