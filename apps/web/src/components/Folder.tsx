import type { DocSummary } from "@pickel/shared";
import { useEffect, useState, type CSSProperties } from "react";
import { dominantHue, projectHref, type Project } from "../projects.ts";
import { CanvasSheet, canvasPng } from "./CanvasSheet.tsx";

/** Plain folder color, for projects whose art has no color yet. */
const MANILA = 85;

async function artHue(doc: DocSummary): Promise<number | null> {
  const img = new Image();
  img.src = canvasPng(doc, 1);
  try {
    await img.decode();
  } catch {
    return null;
  }
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(img, 0, 0);
  return dominantHue(ctx.getImageData(0, 0, canvas.width, canvas.height).data);
}

/** Style that colors a folder after the art in it: its oldest colorful canvas, so the color stays put as you add more. */
export function useFolderStyle(docs: DocSummary[]): CSSProperties {
  const [hue, setHue] = useState(MANILA);
  const version = docs.map((d) => d.id + d.updatedAt).join();
  useEffect(() => {
    let live = true;
    void (async () => {
      for (const doc of [...docs].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
        const found = await artHue(doc);
        if (!live) return;
        if (found !== null) return setHue(found);
      }
      setHue(MANILA);
    })();
    return () => {
      live = false;
    };
  }, [version]);
  return { "--hue": hue } as CSSProperties;
}

/** A project as a folder, newest canvas in the middle and the others fanned out around it. */
export function Folder({ project, big = false }: { project: Project; big?: boolean }) {
  const style = useFolderStyle(project.docs);
  const shown = project.docs.slice(0, big ? 5 : 3);
  // 0 is the middle, then 1 right, -1 left, 2 right...
  const fanned = shown
    .map((doc, i) => ({ doc, at: i % 2 ? (i + 1) / 2 : -i / 2 }))
    .sort((a, b) => a.at - b.at);
  const count = project.docs.length;

  return (
    <a className={`folder hued ${big ? "big" : ""}`} style={style} href={projectHref(project.name)}>
      <span className="folder-tab stepped" />
      <span className="folder-back stepped" />
      <span className="folder-sheets">
        {fanned.map(({ doc, at }) => (
          <CanvasSheet key={doc.id} doc={doc} className={at === 0 ? "newest" : ""} style={{ "--at": at } as CSSProperties} />
        ))}
      </span>
      <span className="folder-front stepped">
        <h2>{project.name}</h2>
        <span>
          {count} canvas{count === 1 ? "" : "es"}
        </span>
      </span>
    </a>
  );
}
