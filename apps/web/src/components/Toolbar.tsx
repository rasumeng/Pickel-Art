import { normalizeColor, type Color, type Mirror, type PixelDoc } from "@pickel/shared";
import {
  Circle,
  Contrast,
  Eraser,
  FlipHorizontal2,
  FlipVertical2,
  Grid3x3,
  Minus,
  Move,
  PaintBucket,
  Pencil,
  Pipette,
  Plus,
  RectangleHorizontal,
  Redo2,
  Scaling,
  Slash,
  Square,
  SquareDashed,
  Undo2,
  type LucideIcon,
} from "lucide-react";
import type { History } from "../history.ts";
import type { Tool } from "./Stage.tsx";

const TOOLS: { id: Tool; icon: LucideIcon; label: string; key: string }[] = [
  { id: "pencil", icon: Pencil, label: "Pencil", key: "B" },
  { id: "eraser", icon: Eraser, label: "Eraser", key: "E" },
  { id: "fill", icon: PaintBucket, label: "Fill", key: "G" },
  { id: "picker", icon: Pipette, label: "Color picker", key: "I" },
  { id: "line", icon: Slash, label: "Line", key: "L" },
  { id: "rect", icon: RectangleHorizontal, label: "Rectangle", key: "U" },
  { id: "ellipse", icon: Circle, label: "Ellipse", key: "O" },
  { id: "select", icon: SquareDashed, label: "Select: box an area, then drag inside it to move it", key: "M" },
  { id: "move", icon: Move, label: "Move: drag the boxed area (or the whole layer)", key: "V" },
];

export const TOOL_KEYS: Record<string, Tool> = Object.fromEntries(TOOLS.map((t) => [t.key.toLowerCase(), t.id]));

interface Props {
  doc: PixelDoc;
  tool: Tool;
  setTool: (t: Tool) => void;
  color: Color;
  setColor: (c: Color) => void;
  filled: boolean;
  setFilled: (f: boolean) => void;
  showGrid: boolean;
  setShowGrid: (g: boolean) => void;
  lightBackdrop: boolean;
  setLightBackdrop: (l: boolean) => void;
  history: History;
  mirror: Mirror;
  setMirror: (m: Mirror) => void;
  onResize: () => void;
}

export function Toolbar(props: Props) {
  const { doc, tool, setTool, color, setColor, filled, setFilled, showGrid, setShowGrid, history } = props;
  const { lightBackdrop, setLightBackdrop, mirror, setMirror, onResize } = props;
  const inPalette = doc.palette.includes(color);
  const shapeTool = tool === "rect" || tool === "ellipse";

  return (
    <aside className="toolbar">
      <div className="tool-grid">
        {TOOLS.map((t) => (
          <button
            key={t.id}
            className={tool === t.id ? "selected" : ""}
            onClick={() => setTool(t.id)}
            title={`${t.label} (${t.key})`}
          >
            <t.icon />
          </button>
        ))}
        <button
          className={filled ? "selected" : ""}
          disabled={!shapeTool}
          onClick={() => setFilled(!filled)}
          title="Filled shapes"
        >
          <Square fill={filled ? "currentColor" : "none"} />
        </button>
      </div>
      <div className="tool-grid">
        <button disabled={!history.canUndo} onClick={() => history.undo()} title="Undo (Ctrl+Z, two-finger tap)">
          <Undo2 />
        </button>
        <button disabled={!history.canRedo} onClick={() => history.redo()} title="Redo (Ctrl+Shift+Z, three-finger tap)">
          <Redo2 />
        </button>
        <button className={showGrid ? "selected" : ""} onClick={() => setShowGrid(!showGrid)} title="Grid">
          <Grid3x3 />
        </button>
        <button
          onClick={() => setLightBackdrop(!lightBackdrop)}
          title={lightBackdrop ? "Dark transparency background" : "Light transparency background"}
        >
          <Contrast />
        </button>
        <button
          className={mirror.x ? "selected" : ""}
          aria-pressed={mirror.x}
          onClick={() => setMirror({ ...mirror, x: !mirror.x })}
          title="Mirror left and right (X)"
        >
          {/* Lucide names these by the line, not the flip: this one has a vertical line. */}
          <FlipVertical2 />
        </button>
        <button
          className={mirror.y ? "selected" : ""}
          aria-pressed={mirror.y}
          onClick={() => setMirror({ ...mirror, y: !mirror.y })}
          title="Mirror top and bottom (Shift+X)"
        >
          <FlipHorizontal2 />
        </button>
        <button onClick={onResize} title={`Canvas size: ${doc.width}×${doc.height} (adds or cuts on the bottom and right)`}>
          <Scaling />
        </button>
      </div>
      <label className="custom-color" title="Pick any color">
        <input type="color" value={color.slice(0, 7)} onChange={(e) => setColor(normalizeColor(e.target.value))} />
        <span style={{ background: color }} />
      </label>
      <div className="palette">
        {doc.palette.map((c, i) => (
          <button
            key={`${c}-${i}`}
            className={`swatch ${c === color ? "selected" : ""}`}
            style={{ background: c }}
            title={c.slice(0, 7)}
            onClick={() => setColor(c)}
          />
        ))}
        <button
          className="swatch add"
          title={inPalette ? "Remove this color from the palette" : "Add this color to the palette"}
          onClick={() =>
            history.do({
              type: "setPalette",
              palette: inPalette ? doc.palette.filter((c) => c !== color) : [...doc.palette, color],
            })
          }
        >
          {inPalette ? <Minus /> : <Plus />}
        </button>
      </div>
    </aside>
  );
}
