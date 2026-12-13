import { Plus } from "lucide-react";
import { useState } from "react";
import { useSync } from "../useSync.ts";

const SIZES = [16, 32, 64, 128];

export function ProjectList() {
  const sync = useSync();
  const [name, setName] = useState("");
  const [size, setSize] = useState(32);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create() {
    setBusy(true);
    setError(null);
    try {
      const id = await sync.createDoc(name || "Untitled", size, size);
      location.hash = `#/doc/${id}`;
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="projects">
      <section className="new-project">
        <h2>New canvas</h2>
        <input placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
        <div className="sizes">
          {SIZES.map((s) => (
            <button key={s} className={s === size ? "selected" : ""} onClick={() => setSize(s)}>
              {s}×{s}
            </button>
          ))}
        </div>
        <button className="primary" disabled={busy || sync.state !== "online"} onClick={create}>
          <Plus /> Create
        </button>
        {error && <p className="error">{error}</p>}
      </section>

      {sync.templates.length > 0 && (
        <section>
          <h2 className="section-title">Start from a template</h2>
          <div className="grid">
            {sync.templates.map((t) => (
              <button
                key={t.slug}
                className="project"
                onClick={async () => {
                  try {
                    location.hash = `#/doc/${await sync.createDocFromTemplate(t.slug)}`;
                  } catch (err) {
                    setError((err as Error).message);
                  }
                }}
              >
                <img src={`/api/templates/${t.slug}.png?scale=4&v=${encodeURIComponent(t.createdAt)}`} alt="" />
                <strong>{t.name}</strong>
                <span className="muted small">
                  {t.width}×{t.height} · {t.frameCount} frame{t.frameCount === 1 ? "" : "s"}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      <h2 className="section-title">Projects</h2>
      <section className="grid">
        {sync.docs.length === 0 && <p className="muted">No projects yet</p>}
        {sync.docs.map((d) => (
          <a key={d.id} className="project" href={`#/doc/${d.id}`}>
            <img
              src={`/api/docs/${d.id}/frames/first.png?scale=4&v=${encodeURIComponent(d.updatedAt)}`}
              loading="lazy"
              alt=""
            />
            <strong>{d.name}</strong>
            <span className="muted small">
              {d.width}×{d.height} · {d.frameCount} frame{d.frameCount === 1 ? "" : "s"}
            </span>
            <span className="muted small">{new Date(d.updatedAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</span>
          </a>
        ))}
      </section>
    </div>
  );
}
