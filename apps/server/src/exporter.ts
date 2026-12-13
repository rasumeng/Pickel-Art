import { promises as fs } from "node:fs";
import path from "node:path";
import { compositeRgba, slugify, type PixelDoc } from "@pickel/shared";
import { encodeGif } from "./gif.ts";
import { encodePng } from "./png.ts";
import { BadRequestError } from "./templates.ts";

export type ExportFormat = "png" | "sheet" | "gif";

export interface ExportOptions {
  format: ExportFormat;
  /** Pixel scale, 1-32. Default 1 for sheets, 8 for png/gif previews is up to the caller. */
  scale?: number;
  /** For png: which frame (id). Default: first frame. */
  frameId?: string;
  /** For sheet: frames per row. Default: all frames in one row (max 8 per row). */
  columns?: number;
}

export interface ExportedFile {
  name: string;
  /** Absolute path on this computer. */
  path: string;
  /** Download URL relative to the studio server. */
  url: string;
  bytes: number;
}

/** Writes exports to `<dataDir>/exports/` on the PC. Re-exporting overwrites. */
export class Exporter {
  constructor(readonly dir: string) {}

  fileFor(name: string): string {
    if (!/^[a-z0-9._-]+$/.test(name)) throw new BadRequestError(`Invalid export name ${name}`);
    return path.join(this.dir, name);
  }

  private async write(name: string, data: Buffer | string): Promise<ExportedFile> {
    await fs.mkdir(this.dir, { recursive: true });
    const file = this.fileFor(name);
    await fs.writeFile(file, data);
    return { name, path: file, url: `/api/exports/${name}`, bytes: Buffer.byteLength(data) };
  }

  async export(doc: PixelDoc, opts: ExportOptions): Promise<ExportedFile[]> {
    const scale = Math.min(32, Math.max(1, Math.floor(opts.scale ?? 1)));
    const base = slugify(doc.project === doc.name ? doc.name : `${doc.project} ${doc.name}`);
    const suffix = scale > 1 ? `-${scale}x` : "";

    switch (opts.format) {
      case "png": {
        const index = opts.frameId ? doc.frames.findIndex((f) => f.id === opts.frameId) : 0;
        if (index < 0) throw new BadRequestError(`No frame with id ${opts.frameId}`);
        const frame = doc.frames[index]!;
        const name = doc.frames.length > 1 ? `${base}-frame${index + 1}${suffix}.png` : `${base}${suffix}.png`;
        return [await this.write(name, encodePng(compositeRgba(doc, frame.id), doc.width, doc.height, scale))];
      }
      case "gif": {
        const frames = doc.frames.map((f) => ({ rgba: compositeRgba(doc, f.id), delayMs: f.durationMs }));
        return [await this.write(`${base}${suffix}.gif`, encodeGif(frames, doc.width, doc.height, scale))];
      }
      case "sheet": {
        const n = doc.frames.length;
        const columns = Math.max(1, Math.min(n, Math.floor(opts.columns ?? Math.min(n, 8))));
        const rows = Math.ceil(n / columns);
        const sheetW = doc.width * columns;
        const sheetH = doc.height * rows;
        const sheet = new Uint8ClampedArray(sheetW * sheetH * 4);
        const meta: { frames: object[]; meta: object } = {
          frames: [],
          meta: {
            app: "Pickel Art",
            image: `${base}-sheet${suffix}.png`,
            size: { w: sheetW * scale, h: sheetH * scale },
            frameSize: { w: doc.width * scale, h: doc.height * scale },
            scale,
            columns,
            rows,
          },
        };
        doc.frames.forEach((f, i) => {
          const rgba = compositeRgba(doc, f.id);
          const ox = (i % columns) * doc.width;
          const oy = Math.floor(i / columns) * doc.height;
          for (let y = 0; y < doc.height; y++) {
            sheet.set(rgba.subarray(y * doc.width * 4, (y + 1) * doc.width * 4), ((oy + y) * sheetW + ox) * 4);
          }
          meta.frames.push({
            index: i,
            x: ox * scale,
            y: oy * scale,
            w: doc.width * scale,
            h: doc.height * scale,
            durationMs: f.durationMs,
          });
        });
        return [
          await this.write(`${base}-sheet${suffix}.png`, encodePng(sheet, sheetW, sheetH, scale)),
          await this.write(`${base}-sheet${suffix}.json`, JSON.stringify(meta, null, 2)),
        ];
      }
      default:
        throw new BadRequestError(`Unknown export format ${String(opts.format)}`);
    }
  }
}
