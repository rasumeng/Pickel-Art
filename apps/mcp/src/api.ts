import {
  deserializeDoc,
  type DocSummary,
  type Op,
  type PixelDoc,
  type SerializedDoc,
  type Template,
  type TemplateSummary,
} from "@pickel/shared";

export class StudioError extends Error {}

/** Thin client for the studio server's REST API. */
export class StudioApi {
  constructor(readonly baseUrl = process.env.PICKEL_URL ?? "http://127.0.0.1:4321") {}

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}/api${path}`, {
        method,
        headers: body ? { "content-type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new StudioError(
        `Can't reach the Pickel Art studio server at ${this.baseUrl}. Start it with start.cmd or \`npm start\` in the Pickel-Art folder.`,
      );
    }
    const json = (await res.json().catch(() => ({}))) as T & { error?: string };
    if (!res.ok) throw new StudioError(json.error ?? `Studio server returned ${res.status}`);
    return json;
  }

  async listDocs(): Promise<DocSummary[]> {
    return (await this.request<{ docs: DocSummary[] }>("GET", "/docs")).docs;
  }

  async getDoc(id: string): Promise<PixelDoc> {
    return deserializeDoc((await this.request<{ doc: SerializedDoc }>("GET", `/docs/${id}`)).doc);
  }

  async createDoc(input: { name: string; project?: string; width?: number; height?: number; template?: string }): Promise<PixelDoc> {
    return deserializeDoc((await this.request<{ doc: SerializedDoc }>("POST", "/docs", input)).doc);
  }

  async applyOps(id: string, ops: Op[]): Promise<number> {
    return (await this.request<{ version: number }>("POST", `/docs/${id}/ops`, { ops, author: "claude" })).version;
  }

  async framePng(id: string, frameId: string, scale: number, layers?: string[]): Promise<Buffer> {
    const q = new URLSearchParams({ scale: String(scale) });
    if (layers?.length) q.set("layers", layers.join(","));
    return this.download(`/docs/${id}/frames/${frameId}.png?${q}`);
  }

  async templatePng(slug: string, frame: number, scale: number): Promise<Buffer> {
    return this.download(`/templates/${slug}.png?frame=${frame}&scale=${scale}`);
  }

  private async download(path: string): Promise<Buffer> {
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}/api${path}`);
    } catch {
      throw new StudioError(`Can't reach the Pickel Art studio server at ${this.baseUrl}.`);
    }
    if (!res.ok) {
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      throw new StudioError(json.error ?? `Studio server returned ${res.status}`);
    }
    return Buffer.from(await res.arrayBuffer());
  }

  async exportDoc(id: string, opts: { format: "png" | "sheet" | "gif"; scale?: number; frameId?: string; columns?: number }) {
    return (
      await this.request<{ files: { name: string; path: string; url: string; bytes: number }[] }>("POST", `/docs/${id}/export`, opts)
    ).files;
  }

  async exportedFile(name: string): Promise<Buffer> {
    return this.download(`/exports/${name}`);
  }

  async listTemplates(): Promise<TemplateSummary[]> {
    return (await this.request<{ templates: TemplateSummary[] }>("GET", "/templates")).templates;
  }

  async getTemplate(slug: string): Promise<Template> {
    return (await this.request<{ template: Template }>("GET", `/templates/${slug}`)).template;
  }

  async saveTemplate(input: {
    docId: string;
    name: string;
    description?: string;
    frameIds?: string[];
    x?: number;
    y?: number;
    width?: number;
    height?: number;
  }): Promise<TemplateSummary> {
    return (await this.request<{ template: TemplateSummary }>("POST", "/templates", input)).template;
  }

  async stamp(docId: string, input: { template: string; x: number; y: number; frameId?: string; layerId?: string }) {
    return this.request<{ version: number; opsApplied: number }>("POST", `/docs/${docId}/stamp`, {
      ...input,
      author: "claude",
    });
  }

  async deleteTemplate(slug: string): Promise<void> {
    await this.request("DELETE", `/templates/${slug}`);
  }
}
