import type { DocSummary } from "@pickel/shared";
import type { ReactNode } from "react";

export function CanvasThumb({ doc }: { doc: DocSummary }) {
  return <img src={`/api/docs/${doc.id}/frames/first.png?scale=4&v=${encodeURIComponent(doc.updatedAt)}`} loading="lazy" alt="" />;
}

export function CanvasCard({ doc, children }: { doc: DocSummary; children?: ReactNode }) {
  return (
    <a className="project" href={`#/doc/${doc.id}`}>
      <CanvasThumb doc={doc} />
      <strong>{doc.name}</strong>
      <span className="muted small">{children}</span>
    </a>
  );
}
