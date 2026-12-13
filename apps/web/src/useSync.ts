import { useEffect, useSyncExternalStore } from "react";
import { SyncClient } from "./sync.ts";

let client: SyncClient | null = null;

export function getClient(): SyncClient {
  client ??= new SyncClient();
  return client;
}

/** Re-render whenever the sync client changes. Returns the client. */
export function useSync(): SyncClient {
  const c = getClient();
  useSyncExternalStore(
    (cb) => c.subscribe(cb),
    () => c.revision,
  );
  return c;
}

/** Read the doc id from the URL hash: #/doc/<id> */
export function useHashRoute(onChange: (docId: string | null) => void): void {
  useEffect(() => {
    const read = () => {
      const m = /^#\/doc\/([a-z0-9_]+)$/.exec(location.hash);
      onChange(m?.[1] ?? null);
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, [onChange]);
}
