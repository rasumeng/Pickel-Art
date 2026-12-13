import { safeFileName, type DocSummary } from "@pickel/shared";
import { Ellipsis, PenLine, Plus, Store } from "lucide-react";
import { useRef, useState } from "react";
import { groupProjects, projectHref, uniqueName } from "../projects.ts";
import { useSync } from "../useSync.ts";
import { CanvasSheet } from "./CanvasSheet.tsx";
import { useFolderStyle } from "./Folder.tsx";
import { NewCanvas } from "./NewCanvas.tsx";

export function ProjectPage({ name }: { name: string }) {
  const sync = useSync();
  const nameInput = useRef<HTMLInputElement>(null);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<DocSummary | null>(null);
  const projects = groupProjects(sync.docs);
  const docs = projects.find((p) => p.name === name)?.docs ?? [];
  const style = useFolderStyle(docs);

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
    <div className="page">
      <div className="hued" style={style}>
        <div className="open-tab stepped">
          <input
            ref={nameInput}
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
        </div>
        <div className="open-back stepped">
          <div className="open-inside">
            <div className="cards">
              {docs.length === 0 && <p>{sync.state === "online" ? "This folder is empty." : "Waiting for your PC…"}</p>}
              {docs.map((d) => (
                <div key={d.id} className="card">
                  <a href={`#/doc/${d.id}`}>
                    <CanvasSheet doc={d} />
                    <span className="caption">
                      <strong>{d.name}</strong>
                      <span>
                        {d.width}×{d.height}
                        {d.frameCount > 1 && `, ${d.frameCount} frames`}
                      </span>
                    </span>
                  </a>
                  <button className="more" title={`Rename or move ${d.name}`} onClick={() => setEditing(d)}>
                    <Ellipsis />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="open-front">
          <div className="stepped">
            <button className="primary" onClick={() => setCreating(true)}>
              <Plus /> New canvas
            </button>
            <a className="button" href={`#/market/${encodeURIComponent(name)}`}>
              <Store /> Add from marketplace
            </a>
            <button
              onClick={() => {
                nameInput.current?.focus();
                nameInput.current?.select();
              }}
            >
              <PenLine /> Rename
            </button>
            <span>On your PC: projects\{safeFileName(name)}</span>
          </div>
        </div>
        {creating && (
          <NewCanvas
            title={`New canvas in ${name}`}
            label="Canvas name"
            target={(typed) => ({
              project: name,
              name: uniqueName(typed || `Canvas ${docs.length + 1}`, docs.map((d) => d.name)),
            })}
            onClose={() => setCreating(false)}
          />
        )}
        {editing && <CanvasDialog doc={editing} projects={projects.map((p) => p.name)} onClose={() => setEditing(null)} />}
      </div>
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
