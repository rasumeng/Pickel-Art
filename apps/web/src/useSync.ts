import { useSyncExternalStore } from "react";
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

/** The URL hash, which is the app's router: #/doc/<id>, #/project/<name>, #/market, or empty for home. */
export function useHash(): string {
  return useSyncExternalStore(
    (cb) => {
      window.addEventListener("hashchange", cb);
      return () => window.removeEventListener("hashchange", cb);
    },
    () => location.hash,
  );
}
