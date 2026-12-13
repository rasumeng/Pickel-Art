import { newId, type PixelDoc } from "@pickel/shared";
import { ArrowDown, ArrowUp, Eye, EyeOff, Plus, TextCursorInput, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { History } from "../history.ts";
import { drawLayer } from "../render.ts";

interface Props {
  doc: PixelDoc;
  revision: number;
  frameId: string;
  layerId: string;
  setLayerId: (id: string) => void;
  history: History;
}

function LayerSheet({ doc, revision, frameId, layerId }: { doc: PixelDoc; revision: number; frameId: string; layerId: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => drawLayer(doc, frameId, layerId, ref.current!), [doc, revision, frameId, layerId]);
  return <canvas ref={ref} />;
}

/** Tallest the stack may get, in px between the bottom and top layer. */
const MAX_LIFT = 110;

/** The layers as sheets floating above each other. The list below does the same job for keyboards and screen readers. */
function LayerStack({ doc, revision, frameId, layerId, setLayerId }: Omit<Props, "history">) {
  const gap = Math.min(48, MAX_LIFT / Math.max(1, doc.layers.length - 1));
  return (
    <div className="layer-stack" aria-hidden="true" style={{ paddingTop: gap * (doc.layers.length - 1) * 0.85 }}>
      <div>
        {doc.layers.map((l, i) => (
          <div
            key={l.id}
            className={`${l.id === layerId ? "selected" : ""} ${l.visible ? "" : "hidden-layer"}`}
            style={{ transform: `translateZ(${i * gap}px)` }}
            onClick={() => setLayerId(l.id)}
          >
            <LayerSheet doc={doc} revision={revision} frameId={frameId} layerId={l.id} />
          </div>
        ))}
      </div>
    </div>
  );
}

export function LayersPanel({ doc, revision, frameId, layerId, setLayerId, history }: Props) {
  const [renaming, setRenaming] = useState<string | null>(null);
  const index = doc.layers.findIndex((l) => l.id === layerId);
  const active = doc.layers[index];

  function addLayer() {
    const id = newId("layer");
    const ok = history.do({
      type: "addLayer",
      layer: { id, name: `Layer ${doc.layers.length + 1}`, visible: true, opacity: 1 },
      index: index + 1,
    });
    if (ok) setLayerId(id);
  }

  function removeLayer() {
    if (doc.layers.length <= 1 || !active) return;
    const next = doc.layers[index - 1] ?? doc.layers[index + 1]!;
    if (history.do({ type: "removeLayer", layerId: active.id })) setLayerId(next.id);
  }

  const move = (delta: number) =>
    active && history.do({ type: "moveLayer", layerId: active.id, index: index + delta });

  return (
    <>
      <LayerStack doc={doc} revision={revision} frameId={frameId} layerId={layerId} setLayerId={setLayerId} />
      <div className="layer-list">
        {[...doc.layers].reverse().map((layer) => (
          <div
            key={layer.id}
            className={`layer-row ${layer.id === layerId ? "selected" : ""} ${layer.visible ? "" : "hidden-layer"}`}
            onClick={() => setLayerId(layer.id)}
            onDoubleClick={() => setRenaming(layer.id)}
          >
            <button
              title={layer.visible ? "Hide" : "Show"}
              onClick={(e) => {
                e.stopPropagation();
                history.do({ type: "updateLayer", layerId: layer.id, patch: { visible: !layer.visible } });
              }}
            >
              {layer.visible ? <Eye /> : <EyeOff />}
            </button>
            {renaming === layer.id ? (
              <input
                autoFocus
                defaultValue={layer.name}
                onBlur={(e) => {
                  const name = e.target.value.trim();
                  if (name && name !== layer.name) history.do({ type: "updateLayer", layerId: layer.id, patch: { name } });
                  setRenaming(null);
                }}
                onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
              />
            ) : (
              <span className="name">{layer.name}</span>
            )}
          </div>
        ))}
      </div>
      {active && (
        <label className="opacity">
          Opacity {Math.round(active.opacity * 100)}%
          <input
            type="range"
            min={0}
            max={100}
            value={Math.round(active.opacity * 100)}
            onChange={(e) =>
              history.do({ type: "updateLayer", layerId: active.id, patch: { opacity: Number(e.target.value) / 100 } })
            }
          />
        </label>
      )}
      <div className="panel-actions">
        <button onClick={addLayer} title="New layer"><Plus /></button>
        <button onClick={() => move(1)} disabled={index >= doc.layers.length - 1} title="Move up"><ArrowUp /></button>
        <button onClick={() => move(-1)} disabled={index <= 0} title="Move down"><ArrowDown /></button>
        <button onClick={() => active && setRenaming(active.id)} title="Rename"><TextCursorInput /></button>
        <button onClick={removeLayer} disabled={doc.layers.length <= 1} title="Delete layer"><Trash2 /></button>
      </div>
    </>
  );
}
