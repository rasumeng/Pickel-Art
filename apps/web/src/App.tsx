import { useEffect } from "react";
import { Editor } from "./components/Editor.tsx";
import { Home } from "./components/Home.tsx";
import { Marketplace } from "./components/Marketplace.tsx";
import { ProjectPage } from "./components/ProjectPage.tsx";
import { StatusPill } from "./components/StatusPill.tsx";
import { projectHref } from "./projects.ts";
import { getClient, useHash, useSync } from "./useSync.ts";

export function App() {
  const sync = useSync();
  const hash = useHash();
  const docId = /^#\/doc\/([a-z0-9_]+)$/.exec(hash)?.[1] ?? null;
  const project = /^#\/project\/(.+)$/.exec(hash)?.[1];
  useEffect(() => getClient().open(docId), [docId]);

  return (
    <div className="app">
      <header className="topbar">
        <nav>
          <a className="brand" href="#">
            <img src="/icon-192.png" alt="" /> Pickel Art
          </a>
          <a className={hash === "#/market" ? "current" : ""} href="#/market">
            Marketplace
          </a>
        </nav>
        <span className="title">
          {docId && sync.doc && (
            <>
              <a href={projectHref(sync.doc.project)}>{sync.doc.project}</a> / {sync.doc.name}
            </>
          )}
        </span>
        <StatusPill state={sync.state} />
      </header>
      {sync.lastError && (
        <div className="toast" onClick={() => sync.clearError()}>
          {sync.lastError}
        </div>
      )}
      <main className="content">
        {docId ? (
          <Editor />
        ) : project ? (
          <ProjectPage key={project} name={decodeURIComponent(project)} />
        ) : hash === "#/market" ? (
          <Marketplace />
        ) : (
          <Home />
        )}
      </main>
    </div>
  );
}
