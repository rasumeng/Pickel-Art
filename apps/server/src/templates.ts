import { promises as fs } from "node:fs";
import path from "node:path";
import {
  base64ToBytes,
  bytesToBase64,
  celKey,
  compositeRgba,
  cropRgba,
  newId,
  slugify,
  TEMPLATE_FORMAT,
  type PixelDoc,
  type Template,
  type TemplateSummary,
} from "@pickel/shared";
import { MARKET } from "./market.ts";
import { NotFoundError } from "./store.ts";

const SLUG = /^[a-z0-9-]+$/;

export class BadRequestError extends Error {}

export interface SaveTemplateInput {
  name: string;
  description?: string;
  /** Which frames to capture. Default: just the first frame. */
  frameIds?: string[];
  x?: number;
  y?: number;
  width?: number;
  height?: number;
}

const summary = ({ frames, format: _f, ...rest }: Template): TemplateSummary => ({ ...rest, frameCount: frames.length });

/**
 * The user's templates live as JSON files in `<dataDir>/templates`. The
 * marketplace art that ships with the app is listed after them, read-only.
 */
export class TemplateStore {
  constructor(readonly dir: string) {}

  private file(slug: string): string {
    if (!SLUG.test(slug)) throw new NotFoundError(`Invalid template name ${slug}`);
    return path.join(this.dir, `${slug}.json`);
  }

  async list(): Promise<TemplateSummary[]> {
    await fs.mkdir(this.dir, { recursive: true });
    const out: TemplateSummary[] = [];
    for (const name of await fs.readdir(this.dir)) {
      if (!name.endsWith(".json")) continue;
      try {
        out.push(summary(await this.get(name.slice(0, -5))));
      } catch {
        // ignore unreadable files
      }
    }
    out.sort((a, b) => a.name.localeCompare(b.name));
    const mine = new Set(out.map((t) => t.slug));
    return [...out, ...MARKET.filter((t) => !mine.has(t.slug)).map(summary)];
  }

  async get(slug: string): Promise<Template> {
    try {
      return JSON.parse(await fs.readFile(this.file(slug), "utf8")) as Template;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
      const market = MARKET.find((t) => t.slug === slug);
      if (!market) throw new NotFoundError(`No template named ${slug}`);
      return market;
    }
  }

  async delete(slug: string): Promise<void> {
    await fs.rm(this.file(slug)).catch((err: NodeJS.ErrnoException) => {
      if (err.code === "ENOENT") throw new NotFoundError(`No template named ${slug}`);
      throw err;
    });
  }

  /** Capture (part of) a document as a template. Overwrites a template with the same name. */
  async saveFromDoc(doc: PixelDoc, input: SaveTemplateInput): Promise<Template> {
    const name = input.name?.trim();
    if (!name) throw new BadRequestError("Template needs a name");
    const x = input.x ?? 0;
    const y = input.y ?? 0;
    const width = input.width ?? doc.width - x;
    const height = input.height ?? doc.height - y;
    if (x < 0 || y < 0 || width < 1 || height < 1 || x + width > doc.width || y + height > doc.height) {
      throw new BadRequestError(`Region ${x},${y} ${width}x${height} is outside the ${doc.width}x${doc.height} canvas`);
    }
    const frameIds = input.frameIds?.length ? input.frameIds : [doc.frames[0]!.id];
    const frames = frameIds.map((id) => {
      const frame = doc.frames.find((f) => f.id === id);
      if (!frame) throw new BadRequestError(`No frame with id ${id}`);
      return frame;
    });
    const template: Template = {
      format: TEMPLATE_FORMAT,
      slug: slugify(name),
      name,
      description: input.description?.trim() ?? "",
      width,
      height,
      frames: frames.map((f) => {
        const rgba = cropRgba(compositeRgba(doc, f.id), doc.width, x, y, width, height);
        return bytesToBase64(new Uint8Array(rgba.buffer));
      }),
      frameDurationsMs: frames.map((f) => f.durationMs),
      palette: [...doc.palette],
      createdAt: new Date().toISOString(),
    };
    await fs.mkdir(this.dir, { recursive: true });
    await fs.writeFile(this.file(template.slug), JSON.stringify(template, null, 1), "utf8");
    return template;
  }
}

/** Fill a freshly created doc's frames from a template. */
export function initDocFromTemplate(doc: PixelDoc, template: Template): void {
  const layerId = doc.layers[0]!.id;
  doc.frames = template.frames.map((_, i) => ({ id: newId("frame"), durationMs: template.frameDurationsMs[i] ?? 100 }));
  template.frames.forEach((b64, i) => {
    doc.cels.set(celKey(doc.frames[i]!.id, layerId), new Uint8ClampedArray(base64ToBytes(b64).buffer));
  });
  doc.palette = [...template.palette];
}
