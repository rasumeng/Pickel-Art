import { Plus } from "lucide-react";
import { useState } from "react";
import { useSync } from "../useSync.ts";

const SIZES = [16, 32, 64, 128];

interface Props {
  placeholder: string;
  /** Which project and canvas name the typed name (maybe empty) means. */
  target: (typed: string) => { project: string; name: string };
}

export function NewCanvas({ placeholder, target }: Props) {
  const sync = useSync();
  const [typed, setTyped] = useState("");
  const [size, setSize] = useState(32);
  const [busy, setBusy] = useState(false);

  async function create() {
    setBusy(true);
    try {
      const id = await sync.createDoc({ ...target(typed.trim()), width: size, height: size });
      location.hash = `#/doc/${id}`;
    } catch (err) {
      sync.reportError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="new-project">
      <input placeholder={placeholder} value={typed} onChange={(e) => setTyped(e.target.value)} />
      <div className="sizes">
        {SIZES.map((s) => (
          <button key={s} className={s === size ? "selected" : ""} onClick={() => setSize(s)}>
            {s}×{s}
          </button>
        ))}
      </div>
      <button className="primary" disabled={busy || sync.state !== "online"} onClick={create}>
        <Plus /> Create
      </button>
    </div>
  );
}
