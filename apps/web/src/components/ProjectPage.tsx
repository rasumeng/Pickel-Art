import type { DocSummary } from "@pickel/shared";
import { Ellipsis } from "lucide-react";
import { useState } from "react";
import { groupProjects, projectHref, uniqueName } from "../projects.ts";
import { useSync } from "../useSync.ts";
import { CanvasCard } from "./CanvasCard.tsx";
import { NewCanvas } from "./NewCanvas.tsx";

export function ProjectPage({ name }: { name: string }) {
  const sync = useSync();
  const [editing, setEditing] = useState<DocSummary | null>(null);
  const projects = groupProjects(sync.docs);
  const docs = projects.find((p) => p.name === name)?.docs ?? [];

  async function rename(typed: string) {
    if (typed === name || !docs.length) return;
    const to = uniqueName(typed, projects.map((p) => p.name).filter((n) => n !== name));
    try {
      await sync.renameProject(name, to);
      location.replace(projectHref(to));
    } catch (err) {
      sync.reportError((err as Error).message);
    }
  }

  return (
    <div className="projects">
      <input
        className="project-name"
        aria-label="Project name"
        defaultValue={name}
        onBlur={(e) => {
          const typed = e.target.value.trim();
          if (typed) void rename(typed);
          else e.target.value = name;
        }}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      />
      <section>
        <h2 className="section-title">New canvas</h2>
        <NewCanvas
          placeholder="Canvas name"
          target={(typed) => ({
            project: name,
            name: uniqueName(typed || `Canvas ${docs.length + 1}`, docs.map((d) => d.name)),
          })}
        />
      </section>
      <section>
        <h2 className="section-title">Canvases</h2>
        <div className="grid">
          {docs.length === 0 && <p className="muted">{sync.state === "online" ? "No canvases yet" : "Waiting for your PC…"}</p>}
          {docs.map((d) => (
            <div key={d.id} className="canvas-item">
              <CanvasCard doc={d}>
                {d.width}×{d.height} · {d.frameCount} frame{d.frameCount === 1 ? "" : "s"}
              </CanvasCard>
              <button className="icon" title={`Rename or move ${d.name}`} onClick={() => setEditing(d)}>
                <Ellipsis />
              </button>
            </div>
          ))}
        </div>
      </section>
      {editing && <CanvasDialog doc={editing} projects={projects.map((p) => p.name)} onClose={() => setEditing(null)} />}
    </div>
  );
}

function CanvasDialog({ doc, projects, onClose }: { doc: DocSummary; projects: string[]; onClose: () => void }) {
  const sync = useSync();
  const [name, setName] = useState(doc.name);
  const [project, setProject] = useState(doc.project);

  async function save() {
    try {
      await sync.updateDoc(doc.id, {
        name: name.trim() === doc.name ? undefined : name.trim(),
        project: project === doc.project ? undefined : project,
      });
      onClose();
    } catch (err) {
      sync.reportError((err as Error).message);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>Edit canvas</h2>
        <label className="field">
          <span className="muted">Name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="field">
          <span className="muted">Project</span>
          <select value={project} onChange={(e) => setProject(e.target.value)}>
            {projects.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </label>
        <div className="modal-actions">
          <button onClick={onClose}>Cancel</button>
          <button className="primary" disabled={!name.trim()} onClick={save}>
            Save
          </button>
        </div>
      </div>
    </div>
  );
}
