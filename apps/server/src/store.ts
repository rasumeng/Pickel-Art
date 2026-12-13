import { EventEmitter } from "node:events";
import { existsSync, promises as fs } from "node:fs";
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

/** Turn a project or canvas name into a name Windows, macOS and Linux all accept. */
export function safeFileName(name: string): string {
  const clean = name
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, "-")
    .slice(0, 80)
    .replace(/[. ]+$/, "")
    .trim();
  if (!clean) return "Untitled";
  return /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(clean) ? `${clean}_` : clean;
}

/** Windows paths ignore case, so two names that differ only in case are the same file. */
const samePath = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * On Windows, renames and deletes can briefly fail with EPERM/EBUSY while
 * another process (antivirus, indexer, cloud sync) has the file open.
 */
async function retry(action: () => Promise<void>): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await action();
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (attempt >= 5 || (code !== "EPERM" && code !== "EBUSY")) throw err;
      await new Promise((r) => setTimeout(r, 50 * (attempt + 1)));
    }
  }
}

export class NotFoundError extends Error {}

export interface StoreEvents {
  op: [docId: string, op: Op, version: number, author: string];
  listChanged: [];
}

/**
 * Owns every document on disk. Documents are loaded at startup, edited in
 * memory, and written back (debounced, atomically) to
 * `<dataDir>/projects/<project>/<canvas>.json`. Files follow renames and moves.
 */
export class DocStore extends EventEmitter<StoreEvents> {
  private docs = new Map<string, PixelDoc>();
  /** Where each document is on disk. */
  private files = new Map<string, string>();
  /** Last save of each document, so saves of one document never overlap. */
  private saving = new Map<string, Promise<void>>();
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

  /** The file `doc` should be in: its current one if that still fits its names, else a free one. */
  private fileFor(doc: PixelDoc): string {
    const dir = path.join(this.projectsDir, safeFileName(doc.project));
    const base = safeFileName(doc.name);
    const candidate = (n: number) => path.join(dir, n === 1 ? `${base}.json` : `${base} (${n}).json`);
    const current = this.files.get(doc.id);
    const taken = [...this.files].filter(([id]) => id !== doc.id).map(([, file]) => file);
    for (let n = 1; ; n++) {
      const file = candidate(n);
      if (current && samePath(current, file)) return current;
      if (!taken.some((t) => samePath(t, file)) && !existsSync(file)) return file;
    }
  }

  async init(): Promise<void> {
    await fs.mkdir(this.projectsDir, { recursive: true });
    await fs.mkdir(path.join(this.dataDir, "templates"), { recursive: true });
    await fs.mkdir(path.join(this.dataDir, "exports"), { recursive: true });
    if (this.loaded) return;
    for (const entry of await fs.readdir(this.projectsDir, { withFileTypes: true })) {
      const full = path.join(this.projectsDir, entry.name);
      if (entry.isDirectory()) {
        for (const name of await fs.readdir(full)) if (name.endsWith(".json")) await this.load(path.join(full, name), entry.name);
      } else if (entry.name.endsWith(".json")) {
        await this.load(full);
      }
    }
    // Canvases used to sit loose in projects/ as <id>.json. Move them into their project's folder, unchanged.
    for (const [id, file] of this.files) {
      if (!samePath(path.dirname(file), this.projectsDir)) continue;
      const target = this.fileFor(this.docs.get(id)!);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await retry(() => fs.rename(file, target));
      this.files.set(id, target);
    }
    this.loaded = true;
  }

  list(): DocSummary[] {
    return [...this.docs.values()]
      .map(summarize)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async get(id: string): Promise<PixelDoc> {
    const doc = this.docs.get(id);
    if (!doc) throw new NotFoundError(`No document ${id}`);
    return doc;
  }

  private async load(file: string, folder?: string): Promise<void> {
    try {
      const doc = deserializeDoc(JSON.parse(await fs.readFile(file, "utf8")) as SerializedDoc);
      // The folder wins, so renaming one or moving files between them in Explorer works.
      if (folder && !samePath(folder, safeFileName(doc.project))) doc.project = folder;
      const other = this.docs.get(doc.id);
      if (other) {
        console.warn(`${file} and ${this.files.get(doc.id)} are the same canvas; using the newer one`);
        if (other.version >= doc.version) return;
      }
      this.docs.set(doc.id, doc);
      this.files.set(doc.id, file);
    } catch (err) {
      console.warn(`Skipping unreadable canvas ${file}: ${(err as Error).message}`);
    }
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

  save(id: string): Promise<void> {
    const before = this.saving.get(id) ?? Promise.resolve();
    const next = before.catch(() => {}).then(() => this.write(id));
    this.saving.set(id, next);
    return next;
  }

  /** Write a document to disk atomically (temp file + rename), then remove it from its old place if it moved. */
  private async write(id: string): Promise<void> {
    const doc = this.docs.get(id);
    if (!doc) return;
    const old = this.files.get(id);
    const file = this.fileFor(doc);
    this.files.set(id, file); // claim it before anyone else can
    try {
      await fs.mkdir(path.dirname(file), { recursive: true });
      const tmp = `${file}.${process.pid}.tmp`;
      await fs.writeFile(tmp, JSON.stringify(serializeDoc(doc)), "utf8");
      await retry(() => fs.rename(tmp, file));
    } catch (err) {
      if (old) this.files.set(id, old);
      else this.files.delete(id);
      throw err;
    }
    if (old && old !== file) {
      await retry(() => fs.rm(old, { force: true }));
      // Only succeeds when the project folder is now empty.
      await fs.rmdir(path.dirname(old)).catch(() => {});
    }
  }

  async flushAll(): Promise<void> {
    const pending = [...this.saveTimers.keys()];
    for (const t of this.saveTimers.values()) clearTimeout(t);
    this.saveTimers.clear();
    for (const id of pending) void this.save(id);
    await Promise.all(this.saving.values());
  }
}
