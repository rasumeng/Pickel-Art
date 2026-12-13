import { useCallback } from "react";
import { Editor } from "./components/Editor.tsx";
import { ProjectList } from "./components/ProjectList.tsx";
import { StatusPill } from "./components/StatusPill.tsx";
import { getClient, useHashRoute, useSync } from "./useSync.ts";

export function App() {
  const sync = useSync();
  const onRoute = useCallback((docId: string | null) => getClient().open(docId), []);
  useHashRoute(onRoute);

  return (
    <div className="app">
      <header className="topbar">
        <button className="brand" onClick={() => (location.hash = "")}>
          <img src="/icon-192.png" alt="" /> Pickel Art
        </button>
        <span className="title">{sync.doc?.name ?? ""}</span>
        <StatusPill state={sync.state} />
      </header>
      {sync.lastError && (
        <div className="toast" onClick={() => sync.clearError()}>
          {sync.lastError}
        </div>
      )}
      <main className="content">{location.hash.startsWith("#/doc/") ? <Editor /> : <ProjectList />}</main>
    </div>
  );
}
