import type { PixelDoc } from "@pickel/shared";
import { Download } from "lucide-react";
import { useState } from "react";

type Format = "png" | "gif" | "sheet";

interface ExportedFile {
  name: string;
  path: string;
  url: string;
  bytes: number;
}

const FORMATS: { id: Format; label: string; hint: string }[] = [
  { id: "png", label: "PNG", hint: "The current frame" },
  { id: "gif", label: "GIF", hint: "Animated, loops forever" },
  { id: "sheet", label: "Sprite sheet", hint: "PNG grid + JSON frame data" },
];
const SCALES = [1, 2, 4, 8, 16];

export function ExportDialog({ doc, frameId, onClose }: { doc: PixelDoc; frameId: string; onClose: () => void }) {
  const [format, setFormat] = useState<Format>(doc.frames.length > 1 ? "gif" : "png");
  const [scale, setScale] = useState(8);
  const [columns, setColumns] = useState(Math.min(doc.frames.length, 8));
  const [busy, setBusy] = useState(false);
  const [files, setFiles] = useState<ExportedFile[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/docs/${doc.id}/export`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ format, scale, frameId, columns }),
      });
      const body = (await res.json()) as { files?: ExportedFile[]; error?: string };
      if (!res.ok || !body.files) throw new Error(body.error ?? "Export failed");
      setFiles(body.files);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const outW = doc.width * scale * (format === "sheet" ? columns : 1);
  const outH = doc.height * scale * (format === "sheet" ? Math.ceil(doc.frames.length / columns) : 1);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>Export “{doc.name}”</h2>
        <div className="choice-row">
          {FORMATS.map((f) => (
            <button key={f.id} className={format === f.id ? "selected" : ""} onClick={() => setFormat(f.id)}>
              <strong>{f.label}</strong>
              <span className="small muted">{f.hint}</span>
            </button>
          ))}
        </div>
        <div className="field">
          <span className="muted">Scale</span>
          <div className="sizes">
            {SCALES.map((s) => (
              <button key={s} className={scale === s ? "selected" : ""} onClick={() => setScale(s)}>
                {s}×
              </button>
            ))}
          </div>
        </div>
        {format === "sheet" && (
          <label className="field">
            <span className="muted">Frames per row</span>
            <input
              type="number"
              min={1}
              max={doc.frames.length}
              value={columns}
              onChange={(e) => setColumns(Math.max(1, Math.min(doc.frames.length, Number(e.target.value) || 1)))}
            />
          </label>
        )}
        <p className="muted small">
          Output: {outW}×{outH}px{format !== "png" ? `, ${doc.frames.length} frame${doc.frames.length === 1 ? "" : "s"}` : ""}. Saved to the exports folder on your PC.
        </p>
        <div className="modal-actions">
          <button onClick={onClose}>Close</button>
          <button className="primary" disabled={busy} onClick={run}>
            <Download /> {busy ? "Exporting…" : "Export"}
          </button>
        </div>
        {error && <p className="error">{error}</p>}
        {files && (
          <div className="export-results">
            {files.map((f) => (
              <div key={f.name} className="export-file">
                {!f.name.endsWith(".json") && (
                  <span className="sheet">
                    <img src={`${f.url}?inline&t=${Date.now()}`} alt="" />
                  </span>
                )}
                <div>
                  <strong>{f.name}</strong>
                  <div className="small muted">Saved on your PC: {f.path}</div>
                  <a href={f.url} download={f.name}>
                    <Download /> Download to iPad
                  </a>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
