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

export const projectHref = (name: string) => `#/project/${encodeURIComponent(name)}`;
