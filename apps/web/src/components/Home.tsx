import { FolderPlus } from "lucide-react";
import { useState } from "react";
import { groupProjects, uniqueName } from "../projects.ts";
import { useSync } from "../useSync.ts";
import { CanvasSheet } from "./CanvasSheet.tsx";
import { Folder } from "./Folder.tsx";
import { InstallHint } from "./InstallHint.tsx";
import { NewCanvas } from "./NewCanvas.tsx";

export function Home() {
  const sync = useSync();
  const [creating, setCreating] = useState(false);
  const projects = groupProjects(sync.docs);
  const [latest, ...others] = projects;

  const newProject = (
    <button className="primary" onClick={() => setCreating(true)}>
      <FolderPlus /> New project
    </button>
  );

  return (
    <div className="page">
      <div>
        <InstallHint />
        {latest ? (
          <>
            <section className="desk">
              <Folder key={latest.name} project={latest} big />
              <div className="recent">
                <h2>Recent works</h2>
                {sync.docs.slice(0, 3).map((d) => (
                  <a key={d.id} href={`#/doc/${d.id}`}>
                    <CanvasSheet doc={d} />
                    <span className="caption">
                      <strong>{d.name}</strong>
                      <span>{d.project}</span>
                      <span>
                        {new Date(d.updatedAt).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
                      </span>
                    </span>
                  </a>
                ))}
              </div>
            </section>
            <section>
              <div className="heading-row">
                <h2>Other projects</h2>
                {newProject}
              </div>
              <div className="folders">
                {others.length === 0 && <p>Your other projects will show up here.</p>}
                {others.map((p) => (
                  <Folder key={p.name} project={p} />
                ))}
              </div>
            </section>
          </>
        ) : sync.state === "online" ? (
          <section className="empty">
            <h2>Start your first project</h2>
            <p>A project is a folder for everything you draw for one thing, like a game or an app.</p>
            {newProject}
          </section>
        ) : (
          <p>Waiting for your PC…</p>
        )}
        {creating && (
          <NewCanvas
            title="New project"
            label="Project name"
            target={(typed) => ({ project: uniqueName(typed || "Untitled", projects.map((p) => p.name)), name: "Canvas 1" })}
            onClose={() => setCreating(false)}
          />
        )}
      </div>
    </div>
  );
}
