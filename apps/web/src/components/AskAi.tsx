import { AI_QUICK_ACTIONS, type AiEngine, type AiStatus, type PixelDoc } from "@pickel/shared";
import { ArrowUp, LoaderCircle, MessageSquareText, Sparkles, Square, Wrench, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useSync } from "../useSync.ts";
import "./AskAi.css";

const ENGINE_LABEL: Record<AiEngine, string> = { "claude-code": "Claude Code", api: "Claude API" };

interface Props {
  doc: PixelDoc;
  frameId: string;
  layerId: string;
}

/**
 * "Ask Pickel AI": a floating button over the canvas that opens a prompt panel.
 * The studio server runs Claude with the drawing tools; its strokes arrive
 * through the normal live sync, and its progress through `sync.aiJob`.
 */
export function AskAi({ doc, frameId, layerId }: Props) {
  const sync = useSync();
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [engine, setEngine] = useState<AiEngine | null>(null);
  const [prompt, setPrompt] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const logRef = useRef<HTMLOListElement>(null);

  const job = sync.aiJob;
  const running = job?.state === "running";

  // Tick once a second while Claude works, for the elapsed time next to Stop.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [running]);
  const elapsed = job ? Math.max(0, Math.floor((now - Date.parse(job.startedAt)) / 1000)) : 0;

  useEffect(() => {
    if (!open) return;
    sync.aiStatus().then(setStatus, (err: Error) => setError(err.message));
  }, [open, sync]);

  // Keep the newest step in view.
  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
  }, [job?.log.length, job?.state]);

  async function ask(text: string) {
    const trimmed = text.trim();
    if (!trimmed || running || sending) return;
    setSending(true);
    setError(null);
    try {
      await sync.askAi({ prompt: trimmed, docId: doc.id, frameId, layerId, engine: engine ?? undefined });
      setPrompt("");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSending(false);
    }
  }

  const engines = status?.engines ?? [];
  const chosen = engine ?? status?.defaultEngine ?? null;
  const ready = engines.length > 0;

  return (
    // Keys typed here must not reach the editor's tool shortcuts.
    <div className="ai-dock" onKeyDown={(e) => e.stopPropagation()}>
      <button
        className={`ai-launch ${open ? "selected" : ""}`}
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        title="Ask Pickel AI"
      >
        {running ? <LoaderCircle className="spin" /> : <Sparkles />}
        <span>Ask Pickel AI</span>
      </button>

      {open && (
        <section className="ai-panel" aria-label="Ask Pickel AI">
          <header>
            <h2>
              <Sparkles /> Ask Pickel AI
            </h2>
            <button className="ghost" onClick={() => setOpen(false)} aria-label="Close">
              <X />
            </button>
          </header>

          {status && !ready && (
            <div className="ai-setup">
              <p>Claude isn't set up on your PC yet.</p>
              <ul>
                {status.hints.map((h) => (
                  <li key={h}>{h}</li>
                ))}
              </ul>
            </div>
          )}

          {engines.length > 1 && (
            <div className="ai-engines" role="radiogroup" aria-label="Run with">
              {engines.map((e) => (
                <button key={e} role="radio" aria-checked={chosen === e} className={chosen === e ? "selected" : ""} onClick={() => setEngine(e)}>
                  {ENGINE_LABEL[e]}
                </button>
              ))}
            </div>
          )}

          {job && job.docId === doc.id && (
            <div className={`ai-job ${job.state}`}>
              <p className="ai-prompt">{job.prompt}</p>
              <ol ref={logRef} className="ai-log">
                {job.log.map((entry, i) => (
                  <li key={i} className={entry.kind}>
                    {entry.kind === "tool" ? <Wrench /> : entry.kind === "text" ? <MessageSquareText /> : null}
                    <span>{entry.text}</span>
                  </li>
                ))}
                {job.state === "done" && job.reply && <li className="reply">{job.reply}</li>}
                {job.state === "error" && <li className="error">{job.error}</li>}
                {job.state === "cancelled" && <li className="info">Stopped.</li>}
              </ol>
              {running && (
                <div className="ai-running">
                  <button className="ai-stop" onClick={() => void sync.cancelAi(job.id)}>
                    <Square /> Stop
                  </button>
                  <span className="muted">
                    Working… {Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, "0")}
                  </span>
                </div>
              )}
            </div>
          )}
          {running && job && job.docId !== doc.id && <p className="muted">Claude is working on another canvas.</p>}

          {/* While Claude works the panel shrinks to its log, so more of the canvas shows. */}
          {ready && !running && (
            <>
              <div className="ai-quick">
                {AI_QUICK_ACTIONS.map((a) => (
                  <button key={a.label} disabled={sending} onClick={() => void ask(a.prompt)}>
                    {a.label}
                  </button>
                ))}
              </div>
              <form
                className="ai-input"
                onSubmit={(e) => {
                  e.preventDefault();
                  void ask(prompt);
                }}
              >
                <textarea
                  value={prompt}
                  rows={2}
                  maxLength={4000}
                  placeholder="Draw a tiny red mushroom in the corner…"
                  onChange={(e) => setPrompt(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void ask(prompt);
                    }
                  }}
                />
                <button className="primary" type="submit" disabled={!prompt.trim() || sending} aria-label="Send">
                  <ArrowUp />
                </button>
              </form>
              <p className="ai-foot muted">
                {chosen === "api" ? `Claude API · ${status?.model}` : chosen ? "Claude Code on your PC" : ""} · draws on this canvas live
              </p>
            </>
          )}
          {error && <p className="ai-error">{error}</p>}
        </section>
      )}
    </div>
  );
}
