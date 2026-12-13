import type { DocSummary } from "@pickel/shared";

export interface Project {
  name: string;
  /** Most recently changed first, like the list they come from. */
  docs: DocSummary[];
}

/** Group canvases into projects, most recently changed project first. */
export function groupProjects(docs: DocSummary[]): Project[] {
  const byName = new Map<string, Project>();
  for (const d of docs) {
    const p = byName.get(d.project);
    if (p) p.docs.push(d);
    else byName.set(d.project, { name: d.project, docs: [d] });
  }
  return [...byName.values()];
}

/** `base`, or `base 2`, `base 3`... if it is taken. Projects are keyed by name, so a duplicate would merge them. */
export function uniqueName(base: string, taken: string[]): string {
  let name = base;
  for (let n = 2; taken.includes(name); n++) name = `${base} ${n}`;
  return name;
}

/**
 * The color that stands out most in some RGBA pixels, as an OKLCH hue in
 * degrees (what CSS oklch() takes). Null when everything is near gray.
 */
export function dominantHue(rgba: ArrayLike<number>): number | null {
  const BIN = 15;
  const bins = Array.from({ length: 360 / BIN }, () => ({ a: 0, b: 0, weight: 0 }));
  const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3]! < 128) continue;
    const r = linear(rgba[i]! / 255);
    const g = linear(rgba[i + 1]! / 255);
    const bl = linear(rgba[i + 2]! / 255);
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * bl);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * bl);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * bl);
    const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
    const b = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
    const chroma = Math.hypot(a, b);
    if (chroma < 0.04) continue;
    const bin = bins[Math.floor((((Math.atan2(b, a) * 180) / Math.PI + 360) % 360) / BIN)]!;
    bin.a += a;
    bin.b += b;
    bin.weight += chroma;
  }
  const top = bins.reduce((best, bin) => (bin.weight > best.weight ? bin : best));
  return top.weight ? Math.round(((Math.atan2(top.b, top.a) * 180) / Math.PI + 360) % 360) : null;
}

export const projectHref = (name: string) => `#/project/${encodeURIComponent(name)}`;
