import type { TemplateSummary } from "@pickel/shared";
import { Plus } from "lucide-react";
import { useState } from "react";
import { groupProjects, uniqueName } from "../projects.ts";
import { useSync } from "../useSync.ts";

export const templateImg = (t: TemplateSummary) => `/api/templates/${t.slug}.png?scale=4&v=${encodeURIComponent(t.createdAt)}`;

export function Marketplace() {
  const sync = useSync();
  const [tab, setTab] = useState<"browse" | "mine">("browse");
  const [picked, setPicked] = useState<TemplateSummary | null>(null);
  // Only art that ships with the app has a category.
  const shown = sync.templates.filter((t) => !!t.category === (tab === "browse"));
  const groups = [...new Set(shown.map((t) => t.category))];

  return (
    <div className="projects">
      <div className="tabs market-tabs">
        <button className={tab === "browse" ? "selected" : ""} onClick={() => setTab("browse")}>
          Browse
        </button>
        <button className={tab === "mine" ? "selected" : ""} onClick={() => setTab("mine")}>
          My templates
        </button>
      </div>
      {tab === "mine" && shown.length === 0 && (
        <p className="muted">Nothing saved yet. Open a canvas, then use Save as template in its Templates tab.</p>
      )}
      {groups.map((group) => (
        <section key={group ?? "mine"}>
          {group && <h2 className="section-title">{group}</h2>}
          <div className="grid market-grid">
            {shown
              .filter((t) => t.category === group)
              .map((t) => (
                <button key={t.slug} className="project" onClick={() => setPicked(t)}>
                  <img src={templateImg(t)} loading="lazy" alt="" />
                  <strong>{t.name}</strong>
                  <span className="muted small">
                    {t.width}×{t.height}
                    {t.frameCount > 1 && ` · ${t.frameCount} frames`}
                  </span>
                </button>
              ))}
          </div>
        </section>
      ))}
      {picked && <UseDialog template={picked} onClose={() => setPicked(null)} />}
    </div>
  );
}

function UseDialog({ template, onClose }: { template: TemplateSummary; onClose: () => void }) {
  const sync = useSync();
  const projects = groupProjects(sync.docs);
  // "" means a new project; real project names are never empty.
  const [project, setProject] = useState("");
  const [busy, setBusy] = useState(false);

  async function create() {
    setBusy(true);
    const existing = projects.find((p) => p.name === project);
    try {
      const id = await sync.createDoc({
        project: existing?.name ?? uniqueName(template.name, projects.map((p) => p.name)),
        name: uniqueName(template.name, existing?.docs.map((d) => d.name) ?? []),
        template: template.slug,
      });
      location.hash = `#/doc/${id}`;
    } catch (err) {
      sync.reportError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal use-dialog" onClick={(e) => e.stopPropagation()}>
        <img src={templateImg(template)} alt="" />
        <h2>{template.name}</h2>
        {template.description && <p className="muted">{template.description}</p>}
        <label className="field">
          <span className="muted">Make an editable copy in</span>
          <select value={project} onChange={(e) => setProject(e.target.value)}>
            <option value="">New project</option>
            {projects.map((p) => (
              <option key={p.name} value={p.name}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <p className="muted small">To add it to a canvas you already have, open that canvas and stamp it from the Templates tab.</p>
        <div className="modal-actions">
          <button onClick={onClose}>Close</button>
          <button className="primary" disabled={busy || sync.state !== "online"} onClick={create}>
            <Plus /> Create canvas
          </button>
        </div>
      </div>
    </div>
  );
}
