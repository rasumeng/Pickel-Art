import { promises as fs } from "node:fs";
import path from "node:path";
import { StudioError } from "./api.ts";

const missing = (err: unknown) => (err as NodeJS.ErrnoException).code === "ENOENT";

/** Where `target` really lands on disk, following links in the part that already exists. */
async function realTarget(target: string): Promise<string> {
  try {
    return await fs.realpath(target);
  } catch (err) {
    const parent = path.dirname(target);
    if (!missing(err) || parent === target) throw err;
    return path.join(await realTarget(parent), path.basename(target));
  }
}

/**
 * Save exported files into a folder of the app Claude Code is working in.
 * Refuses to leave that project, and to replace a different file unless asked.
 */
export async function saveToProject(
  root: string,
  folder: string,
  files: { name: string; data: Buffer }[],
  overwrite = false,
): Promise<string[]> {
  const realRoot = await fs.realpath(root);
  const planned: { file: string; data: Buffer; exists: boolean }[] = [];
  const different: string[] = [];

  // Check every file before writing any, so a sheet and its JSON stay a pair.
  for (const { name, data } of files) {
    const file = path.resolve(realRoot, folder, name);
    const rel = path.relative(realRoot, await realTarget(file));
    if (rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
      throw new StudioError(`"${folder}" is outside the project (${realRoot}). Choose a folder inside it.`);
    }
    const current = await fs.readFile(file).catch((err) => {
      if (missing(err)) return null;
      throw err;
    });
    if (current && !current.equals(data)) different.push(file);
    planned.push({ file, data, exists: current !== null });
  }
  if (different.length && !overwrite) {
    throw new StudioError(
      `Nothing was saved. Already there with different contents: ${different.join(", ")}. Ask the user before replacing, then call again with overwrite: true.`,
    );
  }

  for (const { file, data, exists } of planned) {
    await fs.mkdir(path.dirname(file), { recursive: true });
    // "wx" fails instead of replacing a file that appeared since the check.
    await fs.writeFile(file, data, { flag: exists ? "w" : "wx" });
  }
  return planned.map((p) => p.file);
}
