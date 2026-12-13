import { Plus } from "lucide-react";
import { useState } from "react";
import { useSync } from "../useSync.ts";

const SIZES = [16, 32, 64, 128];

interface Props {
  title: string;
  label: string;
  /** Which project and canvas name the typed name (maybe empty) means. */
  target: (typed: string) => { project: string; name: string };
  onClose: () => void;
}

export function NewCanvas({ title, label, target, onClose }: Props) {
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
    <div className="modal-backdrop" onClick={onClose}>
      <form
        className="modal"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          void create();
        }}
      >
        <h2>{title}</h2>
        <label className="field">
          <span>{label}</span>
          <input autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} />
        </label>
        <div className="field">
          <span>Canvas size in pixels</span>
          <div className="sizes">
            {SIZES.map((s) => (
              <button key={s} type="button" className={s === size ? "selected" : ""} onClick={() => setSize(s)}>
                {s}×{s}
              </button>
            ))}
          </div>
        </div>
        <div className="modal-actions">
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button className="primary" disabled={busy || sync.state !== "online"}>
            <Plus /> Create
          </button>
        </div>
      </form>
    </div>
  );
}
