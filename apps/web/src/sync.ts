import {
  applyOp,
  type AiJob,
  type AiRequest,
  type AiStatus,
  deserializeDoc,
  newId,
  type ClientMessage,
  type DocSummary,
  type Op,
  type PixelDoc,
  type ServerMessage,
  type Template,
  type TemplateSummary,
} from "@pickel/shared";

export type ConnectionState = "connecting" | "online" | "offline";

type Listener = () => void;

/**
 * Keeps a live connection to the studio server on the PC.
 *
 * - Holds the doc list and the currently open document.
 * - Applies local ops immediately (optimistic) and sends them to the server.
 * - Applies ops from other clients (e.g. Claude) as they arrive.
 * - Reconnects with backoff and re-subscribes, getting a fresh snapshot.
 */
export class SyncClient {
  state: ConnectionState = "connecting";
  docs: DocSummary[] = [];
  templates: TemplateSummary[] = [];
  private templateCache = new Map<string, Template>();
  doc: PixelDoc | null = null;
  lastError: string | null = null;
  /** The latest "Ask Pickel AI" request, as the server last reported it. */
  aiJob: AiJob | null = null;

  private socket: WebSocket | null = null;
  private docId: string | null = null;
  private listeners = new Set<Listener>();
  private retry = 0;
  private closed = false;
  /** Bumped on every change so React can cheaply detect updates. */
  revision = 0;

  constructor(private readonly url = SyncClient.defaultUrl()) {
    this.connect();
  }

  static defaultUrl(): string {
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    return `${proto}//${location.host}/ws`;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private changed(): void {
    this.revision++;
    for (const l of this.listeners) l();
  }

  private connect(): void {
    if (this.closed) return;
    this.state = "connecting";
    this.changed();
    const socket = new WebSocket(this.url);
    this.socket = socket;

    socket.onopen = () => {
      this.retry = 0;
      this.state = "online";
      this.send({ type: "hello", clientName: "ipad" });
      if (this.docId) this.send({ type: "subscribe", docId: this.docId });
      void this.refreshTemplates();
      this.changed();
    };
    socket.onmessage = (event) => this.onMessage(JSON.parse(event.data as string) as ServerMessage);
    socket.onclose = () => {
      if (this.socket !== socket) return;
      this.state = "offline";
      this.changed();
      const delay = Math.min(10_000, 500 * 2 ** this.retry++);
      setTimeout(() => this.connect(), delay);
    };
  }

  private send(msg: ClientMessage): boolean {
    if (this.socket?.readyState !== WebSocket.OPEN) return false;
    this.socket.send(JSON.stringify(msg));
    return true;
  }

  private onMessage(msg: ServerMessage): void {
    switch (msg.type) {
      case "welcome":
        return;
      case "docList":
        this.docs = msg.docs;
        break;
      case "snapshot":
        if (msg.doc.id !== this.docId) return;
        this.doc = deserializeDoc(msg.doc);
        break;
      case "op":
        if (!this.doc || msg.docId !== this.doc.id) return;
        try {
          applyOp(this.doc, msg.op);
          this.doc.version = msg.version;
        } catch {
          this.resync();
          return;
        }
        break;
      case "ack":
        if (this.doc && msg.docId === this.doc.id) this.doc.version = Math.max(this.doc.version, msg.version);
        return;
      case "reject":
        // Our optimistic copy diverged from the server; reload it.
        this.lastError = msg.error;
        this.resync();
        break;
      case "error":
        this.lastError = msg.error;
        break;
      case "aiJob":
        this.aiJob = msg.job;
        break;
      case "templatesChanged":
        this.templateCache.clear();
        void this.refreshTemplates();
        return;
    }
    this.changed();
  }

  private resync(): void {
    if (this.docId) this.send({ type: "subscribe", docId: this.docId });
  }

  open(docId: string | null): void {
    if (this.docId === docId) return;
    if (this.docId) this.send({ type: "unsubscribe", docId: this.docId });
    this.docId = docId;
    this.doc = null;
    if (docId) this.send({ type: "subscribe", docId });
    this.changed();
  }

  /** Apply locally right away, then send to the server. Returns false if the op was invalid. */
  dispatch(op: Op): boolean {
    if (!this.doc) return false;
    try {
      applyOp(this.doc, op);
    } catch (err) {
      this.reportError((err as Error).message);
      return false;
    }
    if (!this.send({ type: "op", docId: this.doc.id, opId: newId("op"), op })) {
      this.lastError = "Not connected to your PC. That change wasn't saved.";
    }
    this.changed();
    return true;
  }

  reportError(message: string): void {
    this.lastError = message;
    this.changed();
  }

  /** Start a canvas, blank at the given size or from a template. Returns its id. */
  async createDoc(input: { project: string; name: string; width?: number; height?: number; template?: string }): Promise<string> {
    return (await this.api<{ doc: { id: string } }>("POST", "/docs", input)).doc.id;
  }

  /** Rename a canvas or move it to another project without opening it. */
  async updateDoc(id: string, patch: { name?: string; project?: string }): Promise<void> {
    const ops: Op[] = [];
    if (patch.name) ops.push({ type: "rename", name: patch.name });
    if (patch.project) ops.push({ type: "setProject", project: patch.project });
    if (ops.length) await this.api("POST", `/docs/${id}/ops`, { ops, author: "ipad" });
  }

  async renameProject(from: string, to: string): Promise<void> {
    await Promise.all(this.docs.filter((d) => d.project === from).map((d) => this.updateDoc(d.id, { project: to })));
  }

  async aiStatus(): Promise<AiStatus> {
    const status = await this.api<AiStatus>("GET", "/ai");
    // Picks up a job that started or finished while we were offline.
    if (status.job) this.aiJob = status.job;
    this.changed();
    return status;
  }

  async askAi(req: AiRequest): Promise<void> {
    this.aiJob = (await this.api<{ job: AiJob }>("POST", "/ai", req)).job;
    this.changed();
  }

  async cancelAi(id: string): Promise<void> {
    await this.api("POST", `/ai/${id}/cancel`);
  }

  private async api<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await fetch(`/api${path}`, {
      method,
      headers: body ? { "content-type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = (await res.json().catch(() => ({}))) as T & { error?: string };
    if (!res.ok) throw new Error(json.error ?? `Request failed (${res.status})`);
    return json;
  }

  async refreshTemplates(): Promise<void> {
    try {
      this.templates = (await this.api<{ templates: TemplateSummary[] }>("GET", "/templates")).templates;
      this.changed();
    } catch {
      // offline; keep the old list
    }
  }

  async getTemplate(slug: string): Promise<Template> {
    let t = this.templateCache.get(slug);
    if (!t) {
      t = (await this.api<{ template: Template }>("GET", `/templates/${slug}`)).template;
      this.templateCache.set(slug, t);
    }
    return t;
  }

  async saveTemplate(docId: string, name: string, frameIds: string[]): Promise<void> {
    await this.api("POST", "/templates", { docId, name, frameIds });
    await this.refreshTemplates();
  }

  async deleteTemplate(slug: string): Promise<void> {
    await this.api("DELETE", `/templates/${slug}`);
    await this.refreshTemplates();
  }

  clearError(): void {
    this.lastError = null;
    this.changed();
  }

  close(): void {
    this.closed = true;
    this.socket?.close();
  }
}
