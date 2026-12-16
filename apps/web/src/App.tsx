import { CircleHelp, FolderOpen } from "lucide-react";
import { useEffect } from "react";
import { ConnectionScreen } from "./components/ConnectionScreen.tsx";
import { Editor } from "./components/Editor.tsx";
import { Home } from "./components/Home.tsx";
import { Marketplace } from "./components/Marketplace.tsx";
import { ProjectPage } from "./components/ProjectPage.tsx";
import { SetupGuide } from "./components/SetupGuide.tsx";
import { StatusPill } from "./components/StatusPill.tsx";
import { projectHref } from "./projects.ts";
import { getClient, useHash, useSync } from "./useSync.ts";

export function App() {
  const sync = useSync();
  const hash = useHash();
  const docId = /^#\/doc\/([a-z0-9_]+)$/.exec(hash)?.[1] ?? null;
  const project = /^#\/project\/(.+)$/.exec(hash)?.[1];
  const market = /^#\/market(?:\/(.+))?$/.exec(hash);
  const setup = hash === "#/setup";
  useEffect(() => getClient().open(docId), [docId]);

  return (
    <div className="app">
      <header className="topbar">
        <nav>
          <a className="brand" href="#">
            <img src="/icon-192.png" alt="" /> Pickel Art
          </a>
          <a className={docId || market || setup ? "" : "current"} href="#">
            Projects
          </a>
          <a className={market ? "current" : ""} href="#/market">
            Marketplace
          </a>
          <a className={setup ? "current" : ""} href="#/setup" aria-label="Setup guide">
            <CircleHelp /> Setup
          </a>
        </nav>
        <div className="title">
          {docId && sync.doc && (
            <>
              <a href={projectHref(sync.doc.project)}>
                <FolderOpen /> {sync.doc.project}
              </a>
              <span>/</span>
              <h1>{sync.doc.name}</h1>
            </>
          )}
        </div>
        <StatusPill state={sync.state} />
      </header>
      {sync.lastError && (
        <div className="toast" onClick={() => sync.clearError()}>
          {sync.lastError}
        </div>
      )}
      <main className="content">
        {setup ? (
          <SetupGuide />
        ) : docId ? (
          <Editor />
        ) : project ? (
          <ProjectPage key={project} name={decodeURIComponent(project)} />
        ) : market ? (
          <Marketplace project={market[1] && decodeURIComponent(market[1])} />
        ) : (
          <Home />
        )}
      </main>
      {!setup && <ConnectionScreen />}
    </div>
  );
}
