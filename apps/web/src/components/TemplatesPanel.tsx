import type { PixelDoc, Template } from "@pickel/shared";
import { useState } from "react";
import { useSync } from "../useSync.ts";

interface Props {
  doc: PixelDoc;
  frameId: string;
  selected: string | null;
  onSelect: (t: Template) => void;
}

export function TemplatesPanel({ doc, frameId, selected, onSelect }: Props) {
  const sync = useSync();
  const [naming, setNaming] = useState(false);
  const [allFrames, setAllFrames] = useState(false);
  const [busy, setBusy] = useState(false);

  async function save(name: string) {
    setNaming(false);
    if (!name.trim()) return;
    setBusy(true);
    try {
      await sync.saveTemplate(doc.id, name, allFrames ? doc.frames.map((f) => f.id) : [frameId]);
    } catch (err) {
      sync.reportError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function pick(slug: string) {
    try {
      onSelect(await sync.getTemplate(slug));
    } catch (err) {
      sync.reportError((err as Error).message);
    }
  }

  return (
    <div className="templates-panel">
      <p className="muted small">Tap a template, then tap the canvas to stamp it. Claude can save and use these too.</p>
      <div className="template-grid">
        {sync.templates.length === 0 && <p className="muted small">No templates yet.</p>}
        {sync.templates.map((t) => (
          <button
            key={t.slug}
            className={`template ${selected === t.slug ? "selected" : ""}`}
            title={t.description || t.name}
            onClick={() => pick(t.slug)}
          >
            <img src={`/api/templates/${t.slug}.png?scale=4&v=${encodeURIComponent(t.createdAt)}`} alt="" />
            <span className="small">{t.name}</span>
          </button>
        ))}
      </div>
      {naming ? (
        <div className="save-template">
          <input
            autoFocus
            placeholder="Template name"
            onKeyDown={(e) => e.key === "Enter" && save((e.target as HTMLInputElement).value)}
            onBlur={(e) => save(e.target.value)}
          />
          <label className="small muted">
            <input type="checkbox" checked={allFrames} onChange={(e) => setAllFrames(e.target.checked)} /> All frames
          </label>
        </div>
      ) : (
        <button disabled={busy} onClick={() => setNaming(true)}>
          Save frame as template
        </button>
      )}
    </div>
  );
}
