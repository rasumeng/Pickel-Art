import { newId, type PixelDoc } from "@pickel/shared";
import { ArrowLeft, ArrowRight, Blend, Copy, Play, Plus, Square, Trash2 } from "lucide-react";
import { useEffect, useRef } from "react";
import type { History } from "../history.ts";
import { compositeFrame } from "../render.ts";

interface Props {
  doc: PixelDoc;
  revision: number;
  frameId: string;
  setFrameId: (id: string) => void;
  history: History;
  playing: boolean;
  setPlaying: (p: boolean) => void;
  onionSkin: boolean;
  setOnionSkin: (o: boolean) => void;
}

function FrameThumb({ doc, frameId, revision }: { doc: PixelDoc; frameId: string; revision: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (ref.current) compositeFrame(doc, frameId, ref.current);
  }, [doc, frameId, revision]);
  return (
    <span className="sheet">
      <canvas ref={ref} className="thumb" />
    </span>
  );
}

export function Timeline(props: Props) {
  const { doc, revision, frameId, setFrameId, history, playing, setPlaying, onionSkin, setOnionSkin } = props;
  const index = doc.frames.findIndex((f) => f.id === frameId);
  const active = doc.frames[index];

  function add(copy: boolean) {
    const id = newId("frame");
    const ok = history.do({
      type: "addFrame",
      frame: { id, durationMs: active?.durationMs ?? 100 },
      index: index + 1,
      copyFromFrameId: copy ? frameId : undefined,
    });
    if (ok) setFrameId(id);
  }

  function remove() {
    if (doc.frames.length <= 1 || !active) return;
    const next = doc.frames[index + 1] ?? doc.frames[index - 1]!;
    if (history.do({ type: "removeFrame", frameId: active.id })) setFrameId(next.id);
  }

  const move = (delta: number) =>
    active && history.do({ type: "moveFrame", frameId: active.id, index: index + delta });

  return (
    <footer className="timeline">
      <div className="panel-actions">
        <button
          className={playing ? "selected" : ""}
          disabled={doc.frames.length < 2}
          onClick={() => setPlaying(!playing)}
          title={playing ? "Stop" : "Play animation"}
        >
          {playing ? <Square fill="currentColor" /> : <Play />}
        </button>
        <button className={onionSkin ? "selected" : ""} onClick={() => setOnionSkin(!onionSkin)} title="Onion skin">
          <Blend />
        </button>
        <button onClick={() => add(false)} title="New blank frame"><Plus /></button>
        <button onClick={() => add(true)} title="Duplicate frame"><Copy /></button>
        <button onClick={() => move(-1)} disabled={index <= 0} title="Move frame left"><ArrowLeft /></button>
        <button onClick={() => move(1)} disabled={index >= doc.frames.length - 1} title="Move frame right"><ArrowRight /></button>
        <button onClick={remove} disabled={doc.frames.length <= 1} title="Delete frame"><Trash2 /></button>
        {active && (
          <label className="duration" title="How long this frame shows">
            <input
              type="number"
              min={10}
              step={10}
              value={active.durationMs}
              onChange={(e) => {
                const ms = Number(e.target.value);
                if (ms >= 1) history.do({ type: "updateFrame", frameId: active.id, patch: { durationMs: ms } });
              }}
            />
            ms
          </label>
        )}
      </div>
      <div className="frames">
        {doc.frames.map((f, i) => (
          <button
            key={f.id}
            aria-label={`Frame ${i + 1}`}
            className={`frame ${f.id === frameId ? "selected" : ""}`}
            onClick={() => setFrameId(f.id)}
          >
            <FrameThumb doc={doc} frameId={f.id} revision={revision} />
            <span className="frame-number">{i + 1}</span>
          </button>
        ))}
      </div>
    </footer>
  );
}
