import type { DocSummary } from "@pickel/shared";
import type { CSSProperties } from "react";

export const canvasPng = (doc: DocSummary, scale: number) =>
  `/api/docs/${doc.id}/frames/first.png?scale=${scale}&v=${encodeURIComponent(doc.updatedAt)}`;

/** A canvas's first frame on a bordered sheet. */
export function CanvasSheet({ doc, className = "", style }: { doc: DocSummary; className?: string; style?: CSSProperties }) {
  return (
    <span className={`sheet ${className}`} style={style}>
      <img src={canvasPng(doc, 4)} loading="lazy" alt="" />
    </span>
  );
}
