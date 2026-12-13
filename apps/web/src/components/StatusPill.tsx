import type { ConnectionState } from "../sync.ts";

const LABEL: Record<ConnectionState, string> = {
  online: "Connected to PC",
  connecting: "Connecting…",
  offline: "PC offline",
};

export function StatusPill({ state }: { state: ConnectionState }) {
  return <span className={`status status-${state}`}>{LABEL[state]}</span>;
}
