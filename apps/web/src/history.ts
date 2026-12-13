import { invertOp, type Op } from "@pickel/shared";
import type { SyncClient } from "./sync.ts";

interface Entry {
  forward: Op[];
  /** Already in the order to apply. */
  inverse: Op[];
}

/**
 * Local undo/redo for this device. Each entry stores the ops that were
 * applied and the ops that undo them (computed just before applying).
 * Strokes are grouped with begin()/end() so one undo removes a whole stroke.
 */
export class History {
  private undoStack: Entry[] = [];
  private redoStack: Entry[] = [];
  private group: Entry | null = null;
  private static readonly LIMIT = 200;

  constructor(private readonly sync: SyncClient) {}

  get canUndo(): boolean {
    return this.undoStack.length > 0 || (this.group?.forward.length ?? 0) > 0;
  }
  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  begin(): void {
    this.end();
    this.group = { forward: [], inverse: [] };
  }

  end(): void {
    const g = this.group;
    this.group = null;
    if (g && g.forward.length) this.push(g);
  }

  /** Throw away the open group and revert what it did (e.g. a stroke cancelled by a pinch). */
  cancel(): void {
    const g = this.group;
    this.group = null;
    if (g) for (const op of g.inverse) this.sync.dispatch(op);
  }

  private push(entry: Entry): void {
    this.undoStack.push(entry);
    if (this.undoStack.length > History.LIMIT) this.undoStack.shift();
    this.redoStack = [];
  }

  /** Apply an op and remember how to undo it. Returns false if it was rejected locally. */
  do(...ops: Op[]): boolean {
    const doc = this.sync.doc;
    if (!doc) return false;
    const entry = this.group ?? { forward: [], inverse: [] };
    for (const op of ops) {
      let inverse: Op[];
      try {
        inverse = invertOp(doc, op);
      } catch (err) {
        this.sync.reportError((err as Error).message);
        return false;
      }
      if (!this.sync.dispatch(op)) return false;
      entry.forward.push(op);
      entry.inverse.unshift(...inverse);
    }
    if (!this.group && entry.forward.length) this.push(entry);
    return true;
  }

  undo(): void {
    this.end();
    const entry = this.undoStack.pop();
    if (!entry) return;
    for (const op of entry.inverse) this.sync.dispatch(op);
    this.redoStack.push(entry);
  }

  redo(): void {
    this.end();
    const entry = this.redoStack.pop();
    if (!entry) return;
    for (const op of entry.forward) this.sync.dispatch(op);
    this.undoStack.push(entry);
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
    this.group = null;
  }
}
