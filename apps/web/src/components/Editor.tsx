import { clipRect, moveRegion, type Color, type Mirror, type Rect, type Template } from "@pickel/shared";
import { Download, PanelBottom, PanelRight, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { History } from "../history.ts";
import { useSync } from "../useSync.ts";
import { LayersPanel } from "./LayersPanel.tsx";
import { Stage, type Tool } from "./Stage.tsx";
import { TemplatesPanel } from "./TemplatesPanel.tsx";
import { ExportDialog } from "./ExportDialog.tsx";
import { ResizeDialog } from "./ResizeDialog.tsx";
import { Timeline } from "./Timeline.tsx";
import { TOOL_KEYS, Toolbar } from "./Toolbar.tsx";

const BACKDROP_KEY = "pickel-backdrop";
const HIDDEN_KEY = "pickel-hidden-panels";

export function Editor() {
  const sync = useSync();
  const doc = sync.doc;
  const [tool, setTool] = useState<Tool>("pencil");
  const [color, setColor] = useState<Color>("#000000ff");
  const [filled, setFilled] = useState(false);
  const [showGrid, setShowGrid] = useState(true);
  const [lightBackdrop, setLightBackdrop] = useState(() => localStorage.getItem(BACKDROP_KEY) === "light");
  /** Panels put away to give the canvas more room: "side", "timeline" or both. */
  const [hidden, setHidden] = useState(() => (localStorage.getItem(HIDDEN_KEY) ?? "").split(",").filter(Boolean));
  const [layerPick, setLayerId] = useState<string | null>(null);
  const [framePick, setFrameId] = useState<string | null>(null);
  const [panel, setPanel] = useState<"layers" | "templates">("layers");
  const [stamp, setStamp] = useState<Template | null>(null);
  const [onionSkin, setOnionSkin] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [playIndex, setPlayIndex] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [resizing, setResizing] = useState(false);
  const [selection, setSelection] = useState<Rect | null>(null);
  const [mirror, setMirror] = useState<Mirror>({ x: false, y: false });

  // Undo history is per document and per device.
  const history = useMemo(() => new History(sync), [sync, doc?.id]);

  // Fall back to a valid layer/frame if ours was deleted (maybe by Claude).
  const layerId =
    doc && layerPick && doc.layers.some((l) => l.id === layerPick) ? layerPick : doc?.layers[doc.layers.length - 1]?.id;
  const frameId = doc && framePick && doc.frames.some((f) => f.id === framePick) ? framePick : doc?.frames[0]?.id;

  // A boxed area belongs to one canvas at one size, and to the select and move tools.
  useEffect(() => setSelection(null), [doc?.id, doc?.width, doc?.height]);
  useEffect(() => {
    if (tool !== "select" && tool !== "move") setSelection(null);
  }, [tool]);

  // Hold on to the layer we start on, so one Claude adds on top later doesn't catch our strokes.
  useEffect(() => {
    if (layerId) setLayerId(layerId);
  }, [layerId]);

  useEffect(() => localStorage.setItem(HIDDEN_KEY, hidden.join()), [hidden]);
  const toggle = (name: string) => setHidden((h) => (h.includes(name) ? h.filter((n) => n !== name) : [...h, name]));

  // Playback: step through frames using each frame's duration.
  useEffect(() => {
    if (!playing || !doc || doc.frames.length < 2) return;
    const frame = doc.frames[playIndex % doc.frames.length]!;
    const t = setTimeout(() => setPlayIndex((i) => (i + 1) % doc.frames.length), frame.durationMs);
    return () => clearTimeout(t);
  }, [playing, playIndex, doc, sync.revision]);

  // Latest values for the key handler below.
  const live = { doc, frameId, layerId, selection, history };
  const liveRef = useRef(live);
  liveRef.current = live;

  /** Erase the painted pixels inside the box on the current layer. */
  function clearSelection() {
    const { doc, frameId, layerId, selection, history } = liveRef.current;
    if (!doc || !frameId || !layerId || !selection) return;
    // Moving everything off the canvas leaves only the erase writes.
    const pixels = moveRegion(doc, frameId, layerId, selection, doc.width, 0);
    if (pixels.length) history.do({ type: "setPixels", frameId, layerId, pixels });
  }

  /** Arrow keys nudge the boxed pixels one pixel at a time. */
  function nudge(dx: number, dy: number) {
    const { doc, frameId, layerId, selection, history } = liveRef.current;
    if (!doc || !frameId || !layerId || !selection) return;
    const pixels = moveRegion(doc, frameId, layerId, selection, dx, dy);
    if (pixels.length) history.do({ type: "setPixels", frameId, layerId, pixels });
    setSelection(clipRect({ ...selection, x: selection.x + dx, y: selection.y + dy }, doc.width, doc.height));
  }

  useEffect(() => {
    const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      const mod = e.ctrlKey || e.metaKey;
      const hasSelection = liveRef.current.selection !== null;
      if (hasSelection && e.key === "Escape") {
        setSelection(null);
      } else if (hasSelection && (e.key === "Delete" || e.key === "Backspace")) {
        e.preventDefault();
        clearSelection();
      } else if (hasSelection && arrows[e.key]) {
        e.preventDefault();
        nudge(...arrows[e.key]!);
      } else if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) history.redo();
        else history.undo();
      } else if (mod && e.key.toLowerCase() === "y") {
        e.preventDefault();
        history.redo();
      } else if (!mod && e.key === " ") {
        e.preventDefault();
        setPlaying((p) => !p);
      } else if (!mod && e.key.toLowerCase() === "x") {
        setMirror((m) => (e.shiftKey ? { ...m, y: !m.y } : { ...m, x: !m.x }));
      } else if (!mod && e.key.toLowerCase() === "f") {
        setHidden((h) => (h.length ? [] : ["side", "timeline"]));
      } else if (!mod && TOOL_KEYS[e.key.toLowerCase()]) {
        setTool(TOOL_KEYS[e.key.toLowerCase()]!);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [history]);

  if (!doc || !layerId || !frameId) {
    return <div className="center muted">{sync.state === "online" ? "Loading…" : "Waiting for your PC…"}</div>;
  }

  const shownFrameId = playing && doc.frames.length > 1 ? doc.frames[playIndex % doc.frames.length]!.id : frameId;

  return (
    <div className="editor" data-backdrop={lightBackdrop ? "light" : "dark"}>
      {exporting && <ExportDialog doc={doc} frameId={frameId} onClose={() => setExporting(false)} />}
      {resizing && <ResizeDialog doc={doc} frameId={frameId} history={history} onClose={() => setResizing(false)} />}
      <Toolbar
        doc={doc}
        tool={tool}
        setTool={setTool}
        color={color}
        setColor={(c) => {
          setColor(c);
          if (tool === "eraser" || tool === "picker") setTool("pencil");
        }}
        filled={filled}
        setFilled={setFilled}
        showGrid={showGrid}
        setShowGrid={setShowGrid}
        lightBackdrop={lightBackdrop}
        setLightBackdrop={(light) => {
          setLightBackdrop(light);
          localStorage.setItem(BACKDROP_KEY, light ? "light" : "dark");
        }}
        history={history}
        mirror={mirror}
        setMirror={setMirror}
        onResize={() => {
          setPlaying(false);
          setResizing(true);
        }}
      />
      <Stage
        doc={doc}
        revision={sync.revision}
        frameId={shownFrameId}
        layerId={layerId}
        tool={tool}
        color={color}
        filled={filled}
        showGrid={showGrid}
        history={history}
        lightBackdrop={lightBackdrop}
        stamp={stamp}
        onionSkin={onionSkin}
        readOnly={playing}
        onPickColor={setColor}
        selection={selection}
        setSelection={setSelection}
        mirror={mirror}
      >
        {selection && !playing && (
          <>
            <button onClick={clearSelection} title="Erase the boxed area on this layer (Delete)">
              <Trash2 />
            </button>
            <button onClick={() => setSelection(null)} title="Drop the box (Esc)">
              <X />
            </button>
          </>
        )}
        <button
          className={hidden.includes("side") ? "" : "selected"}
          aria-pressed={!hidden.includes("side")}
          onClick={() => toggle("side")}
          title="Layers and templates panel (F for both panels)"
        >
          <PanelRight />
        </button>
        <button
          className={hidden.includes("timeline") ? "" : "selected"}
          aria-pressed={!hidden.includes("timeline")}
          onClick={() => toggle("timeline")}
          title="Timeline (F for both panels)"
        >
          <PanelBottom />
        </button>
      </Stage>
      {!hidden.includes("side") && <aside className="side-panel">
        <button className="primary" onClick={() => setExporting(true)}>
          <Download /> Export
        </button>
        <div className="tabs">
          <button className={panel === "layers" ? "selected" : ""} onClick={() => setPanel("layers")}>
            Layers
          </button>
          <button className={panel === "templates" ? "selected" : ""} onClick={() => setPanel("templates")}>
            Templates
          </button>
        </div>
        {panel === "layers" ? (
          <LayersPanel doc={doc} revision={sync.revision} frameId={shownFrameId} layerId={layerId} setLayerId={setLayerId} history={history} />
        ) : (
          <TemplatesPanel
            doc={doc}
            frameId={frameId}
            selected={tool === "stamp" ? (stamp?.slug ?? null) : null}
            onSelect={(t) => {
              setStamp(t);
              setTool("stamp");
            }}
          />
        )}
      </aside>}
      {!hidden.includes("timeline") && <Timeline
        doc={doc}
        revision={sync.revision}
        frameId={shownFrameId}
        setFrameId={(id) => {
          setPlaying(false);
          setFrameId(id);
        }}
        history={history}
        playing={playing}
        setPlaying={(p) => {
          if (p) setPlayIndex(Math.max(0, doc.frames.findIndex((f) => f.id === frameId)));
          setPlaying(p);
        }}
        onionSkin={onionSkin}
        setOnionSkin={setOnionSkin}
      />}
    </div>
  );
}
