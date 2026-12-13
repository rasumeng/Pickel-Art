import { groupProjects, projectHref, uniqueName } from "../projects.ts";
import { useSync } from "../useSync.ts";
import { CanvasCard, CanvasThumb } from "./CanvasCard.tsx";
import { NewCanvas } from "./NewCanvas.tsx";

export function Home() {
  const sync = useSync();
  const projects = groupProjects(sync.docs);

  return (
    <div className="projects">
      {sync.docs.length > 0 && (
        <section>
          <h2 className="section-title">Recent works</h2>
          <div className="recent">
            {sync.docs.slice(0, 4).map((d) => (
              <CanvasCard key={d.id} doc={d}>
                {d.project}
              </CanvasCard>
            ))}
          </div>
        </section>
      )}
      <section>
        <h2 className="section-title">New project</h2>
        <NewCanvas
          placeholder="Project name"
          target={(typed) => ({ project: uniqueName(typed || "Untitled", projects.map((p) => p.name)), name: "Canvas 1" })}
        />
      </section>
      <section>
        <h2 className="section-title">Projects</h2>
        <div className="grid">
          {projects.length === 0 && <p className="muted">No projects yet</p>}
          {projects.map((p) => (
            <a key={p.name} className="project" href={projectHref(p.name)}>
              <div className="folder">
                {p.docs.slice(0, 4).map((d) => (
                  <CanvasThumb key={d.id} doc={d} />
                ))}
              </div>
              <strong>{p.name}</strong>
              <span className="muted small">
                {p.docs.length} canvas{p.docs.length === 1 ? "" : "es"}
              </span>
            </a>
          ))}
        </div>
      </section>
    </div>
  );
}
