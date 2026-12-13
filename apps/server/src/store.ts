import { EventEmitter } from "node:events";
import { promises as fs } from "node:fs";
import path from "node:path";
import {
  applyOp,
  createDoc,
  deserializeDoc,
  serializeDoc,
  summarize,
  type CreateDocOptions,
  type DocSummary,
  type Op,
  type PixelDoc,
  type SerializedDoc,
} from "@pickel/shared";

const DOC_ID = /^doc_[a-z0-9]+$/;

export class NotFoundError extends Error {}

export interface StoreEvents {
  op: [docId: string, op: Op, version: number, author: string];
  listChanged: [];
}

/**
 * Owns every document on disk. Documents are loaded lazily, edited in memory,
 * and written back (debounced, atomically) to `<dataDir>/projects/<id>.json`.
 */
export class DocStore extends EventEmitter<StoreEvents> {
  private docs = new Map<string, PixelDoc>();
  private loading = new Map<string, Promise<PixelDoc>>();
  private saveTimers = new Map<string, NodeJS.Timeout>();
  private loaded = false;

  constructor(
    readonly dataDir: string,
    private readonly saveDelayMs = 400,
  ) {
    super();
  }

  get projectsDir(): string {
    return path.join(this.dataDir, "projects");
  }

  private fileFor(id: string): string {
    if (!DOC_ID.test(id)) throw new NotFoundError(`Invalid document id ${id}`);
    return path.join(this.projectsDir, `${id}.json`);
  }

  async init(): Promise<void> {
    await fs.mkdir(this.projectsDir, { recursive: true });
    await fs.mkdir(path.join(this.dataDir, "templates"), { recursive: true });
    await fs.mkdir(path.join(this.dataDir, "exports"), { recursive: true });
    if (this.loaded) return;
    for (const name of await fs.readdir(this.projectsDir)) {
      if (!name.endsWith(".json")) continue;
      const id = name.slice(0, -5);
      try {
        await this.get(id);
      } catch (err) {
        console.warn(`Skipping unreadable project ${name}: ${(err as Error).message}`);
      }
    }
    this.loaded = true;
  }

  list(): DocSummary[] {
    return [...this.docs.values()]
      .map(summarize)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async get(id: string): Promise<PixelDoc> {
    const cached = this.docs.get(id);
    if (cached) return cached;
    // Share one in-flight load so concurrent callers get the same object.
    let pending = this.loading.get(id);
    if (!pending) {
      pending = this.load(id).finally(() => this.loading.delete(id));
      this.loading.set(id, pending);
    }
    return pending;
  }

  private async load(id: string): Promise<PixelDoc> {
    let raw: string;
    try {
      raw = await fs.readFile(this.fileFor(id), "utf8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") throw new NotFoundError(`No document ${id}`);
      throw err;
    }
    const doc = deserializeDoc(JSON.parse(raw) as SerializedDoc);
    if (doc.id !== id) throw new Error(`File ${id}.json contains document ${doc.id}`);
    this.docs.set(id, doc);
    return doc;
  }

  async create(options: CreateDocOptions, init?: (doc: PixelDoc) => void): Promise<PixelDoc> {
    const doc = createDoc(options);
    init?.(doc);
    this.docs.set(doc.id, doc);
    await this.save(doc.id);
    this.emit("listChanged");
    return doc;
  }

  /** Apply an op authoritatively. Throws OpError if invalid. */
  async apply(id: string, op: Op, author: string): Promise<number> {
    const doc = await this.get(id);
    applyOp(doc, op);
    doc.version += 1;
    doc.updatedAt = new Date().toISOString();
    this.scheduleSave(id);
    this.emit("op", id, op, doc.version, author);
    if (op.type !== "setPixels") this.emit("listChanged");
    return doc.version;
  }

  /** Apply several ops in order. Stops at the first invalid one. */
  async applyAll(id: string, ops: Op[], author: string): Promise<number> {
    let version = (await this.get(id)).version;
    for (const op of ops) version = await this.apply(id, op, author);
    return version;
  }

  private scheduleSave(id: string): void {
    clearTimeout(this.saveTimers.get(id));
    this.saveTimers.set(
      id,
      setTimeout(() => {
        this.saveTimers.delete(id);
        this.save(id)
          // Drawing changes the "recent works" order and previews.
          .then(() => this.emit("listChanged"))
          .catch((err) => console.error(`Failed to save ${id}:`, err));
      }, this.saveDelayMs),
    );
  }

  /** Write a document to disk atomically (temp file + rename). */
  async save(id: string): Promise<void> {
    const doc = this.docs.get(id);
    if (!doc) return;
    const file = this.fileFor(id);
    const tmp = `${file}.${process.pid}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(serializeDoc(doc)), "utf8");
    // On Windows, rename can briefly fail with EPERM/EBUSY while another
    // process (antivirus, indexer, cloud sync) has the file open.
    for (let attempt = 0; ; attempt++) {
      try {
        await fs.rename(tmp, file);
        return;
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code;
        if (attempt >= 5 || (code !== "EPERM" && code !== "EBUSY")) throw err;
        await new Promise((r) => setTimeout(r, 50 * (attempt + 1)));
      }
    }
  }

  async flushAll(): Promise<void> {
    const pending = [...this.saveTimers.keys()];
    for (const t of this.saveTimers.values()) clearTimeout(t);
    this.saveTimers.clear();
    await Promise.all(pending.map((id) => this.save(id)));
  }
}
