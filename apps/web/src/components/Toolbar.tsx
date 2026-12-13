import { normalizeColor, type Color, type PixelDoc } from "@pickel/shared";
import type { History } from "../history.ts";
import type { Tool } from "./Stage.tsx";

const TOOLS: { id: Tool; icon: string; label: string; key: string }[] = [
  { id: "pencil", icon: "✏️", label: "Pencil", key: "B" },
  { id: "eraser", icon: "🩹", label: "Eraser", key: "E" },
  { id: "fill", icon: "🪣", label: "Fill", key: "G" },
  { id: "picker", icon: "💧", label: "Color picker", key: "I" },
  { id: "line", icon: "╱", label: "Line", key: "L" },
  { id: "rect", icon: "▭", label: "Rectangle", key: "U" },
  { id: "ellipse", icon: "◯", label: "Ellipse", key: "O" },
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
  history: History;
  onFit: () => void;
}

export function Toolbar({ doc, tool, setTool, color, setColor, filled, setFilled, showGrid, setShowGrid, history, onFit }: Props) {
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
            {t.icon}
          </button>
        ))}
        <button
          className={filled ? "selected" : ""}
          disabled={!shapeTool}
          onClick={() => setFilled(!filled)}
          title="Filled shapes"
        >
          {filled ? "■" : "□"}
        </button>
      </div>
      <div className="divider" />
      <div className="tool-grid">
        <button disabled={!history.canUndo} onClick={() => history.undo()} title="Undo (Ctrl+Z, two-finger tap)">
          ↶
        </button>
        <button disabled={!history.canRedo} onClick={() => history.redo()} title="Redo (Ctrl+Shift+Z, three-finger tap)">
          ↷
        </button>
        <button className={showGrid ? "selected" : ""} onClick={() => setShowGrid(!showGrid)} title="Grid">
          #
        </button>
        <button onClick={onFit} title="Fit to screen">
          ⤢
        </button>
      </div>
      <div className="divider" />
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
          {inPalette ? "−" : "+"}
        </button>
      </div>
    </aside>
  );
}
