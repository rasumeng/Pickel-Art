import { newId, type AiEngine, type AiJob, type AiLogEntry, type AiRequest, type AiStatus } from "@pickel/shared";
import type { DocStore } from "../store.ts";
import { apiRunner, DEFAULT_MODEL } from "./apiEngine.ts";
import { claudeCodeRunner, findClaude } from "./claudeCode.ts";
import { buildPrompt } from "./prompt.ts";

export interface AiRunContext {
  /** The full prompt, including which canvas, frame and layer the user has open. */
  prompt: string;
  /** Base URL of this studio server, for the drawing tools. */
  studioUrl: string;
  signal: AbortSignal;
  emit(entry: AiLogEntry): void;
}

/** Runs one request and resolves with Claude's final message. */
export type AiRunner = (ctx: AiRunContext) => Promise<string>;

export class AiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

const MAX_LOG = 200;

export interface AiOptions {
  store: DocStore;
  studioUrl: () => string;
  broadcast: (job: AiJob) => void;
  env?: NodeJS.ProcessEnv;
  /** Replace the real engines (tests). */
  runners?: Partial<Record<AiEngine, AiRunner>>;
}

/**
 * "Ask Pickel AI". One request runs at a time; its progress is broadcast to
 * every connected app, so closing and reopening the panel loses nothing.
 */
export class AiService {
  private job: AiJob | null = null;
  private abort: AbortController | null = null;
  private readonly env: NodeJS.ProcessEnv;
  readonly model: string;

  constructor(private readonly opts: AiOptions) {
    this.env = opts.env ?? process.env;
    this.model = this.env.PICKEL_AI_MODEL || DEFAULT_MODEL;
  }

  /** Which engines work on this PC. Checked on every call, so installing Claude Code later just works. */
  private engines(): { engines: AiEngine[]; hints: string[]; claudeBin: string | null } {
    const pref = (this.env.PICKEL_AI ?? "auto").toLowerCase();
    const hints: string[] = [];
    if (pref === "off") return { engines: [], hints: ["Ask Pickel AI is turned off (PICKEL_AI=off)."], claudeBin: null };

    const claudeBin = this.opts.runners?.["claude-code"] ? "test" : findClaude(this.env);
    const hasKey = Boolean(this.opts.runners?.api || this.env.ANTHROPIC_API_KEY || this.env.ANTHROPIC_AUTH_TOKEN);
    const engines: AiEngine[] = [];
    if (claudeBin && pref !== "api") engines.push("claude-code");
    // PICKEL_AI=api forces the API engine even without a key in the environment (e.g. an `ant auth login` profile).
    if (hasKey || pref === "api") engines.push("api");
    if (!claudeBin) hints.push("Install Claude Code on your PC and sign in to use your Claude plan.");
    if (!hasKey && pref !== "api") hints.push("Or set ANTHROPIC_API_KEY before `npm start` to use the Claude API.");
    return { engines, hints, claudeBin };
  }

  status(): AiStatus {
    const { engines, hints } = this.engines();
    return { engines, defaultEngine: engines[0] ?? null, model: this.model, hints, job: this.job };
  }

  async start(req: AiRequest): Promise<AiJob> {
    const prompt = String(req.prompt ?? "").trim().slice(0, 4000);
    if (!prompt) throw new AiError(400, "Type what you'd like Claude to do.");
    if (this.job?.state === "running") throw new AiError(409, "Claude is still working on the last request.");
    const doc = await this.opts.store.get(String(req.docId));

    const { engines, claudeBin } = this.engines();
    const engine = req.engine && engines.includes(req.engine) ? req.engine : engines[0];
    if (!engine) throw new AiError(503, "Ask Pickel AI isn't set up on this PC yet. See the README.");
    const runner =
      this.opts.runners?.[engine] ??
      (engine === "claude-code" ? claudeCodeRunner(claudeBin!, { model: this.env.PICKEL_CLAUDE_MODEL }) : apiRunner({ model: this.model }));

    const job: AiJob = {
      id: newId("ai"),
      docId: doc.id,
      prompt,
      engine,
      state: "running",
      log: [{ kind: "info", text: engine === "claude-code" ? "Starting Claude Code on your PC…" : "Asking Claude…" }],
      startedAt: new Date().toISOString(),
    };
    const abort = new AbortController();
    this.job = job;
    this.abort = abort;
    this.publish();

    const emit = (entry: AiLogEntry) => {
      if (this.job !== job || job.state !== "running") return;
      job.log.push(entry);
      if (job.log.length > MAX_LOG) job.log.splice(1, job.log.length - MAX_LOG);
      this.publish();
    };

    runner({ prompt: buildPrompt({ ...req, prompt }, doc), studioUrl: this.opts.studioUrl(), signal: abort.signal, emit })
      .then((reply) => this.finish(job, abort.signal.aborted ? "cancelled" : "done", { reply }))
      .catch((err: Error) =>
        this.finish(job, abort.signal.aborted ? "cancelled" : "error", { error: err.message || "Something went wrong." }),
      );
    return job;
  }

  cancel(id: string): void {
    if (this.job?.id !== id || this.job.state !== "running") return;
    this.abort?.abort();
    // Engines stop at their next step; tell the app right away.
    this.finish(this.job, "cancelled", {});
  }

  private finish(job: AiJob, state: AiJob["state"], extra: { reply?: string; error?: string }): void {
    if (job.state !== "running") return;
    job.state = state;
    job.finishedAt = new Date().toISOString();
    if (state === "done") job.reply = extra.reply || "Done.";
    if (state === "error") job.error = extra.error;
    this.publish();
  }

  private publish(): void {
    if (this.job) this.opts.broadcast(structuredClone(this.job));
  }
}
