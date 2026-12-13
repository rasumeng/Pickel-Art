import type { AiLogEntry, AiRequest, PixelDoc } from "@pickel/shared";

/** What the user's request means for the canvas they have open. */
export function buildPrompt(req: AiRequest, doc: PixelDoc): string {
  const frameIndex = Math.max(0, doc.frames.findIndex((f) => f.id === req.frameId));
  const frame = doc.frames[frameIndex]!;
  const layer = doc.layers.find((l) => l.id === req.layerId) ?? doc.layers[doc.layers.length - 1]!;
  return [
    `The user pressed "Ask Pickel AI" in the Pickel Art app on their iPad.`,
    `They are looking at canvas "${doc.project}/${doc.name}" (id ${doc.id}, ${doc.width}x${doc.height}),` +
      ` frame ${frameIndex + 1} of ${doc.frames.length} (id ${frame.id}), layer "${layer.name}" (id ${layer.id}).`,
    `Unless they say otherwise, work on that canvas and frame. Use the pickel-art tools: look at the canvas first, then draw.`,
    `They watch your changes appear live and can't answer questions mid-task, so make your best attempt.`,
    `When you're done, reply in one to three short sentences saying what you did.`,
    ``,
    `Their request: ${req.prompt}`,
  ].join("\n");
}

const TOOL_LABELS: Record<string, string> = {
  list_projects: "Checking your projects",
  create_canvas: "Creating a canvas",
  get_canvas: "Reading the canvas",
  view_canvas: "Looking at the canvas",
  draw_pixels: "Drawing pixels",
  draw_sprite: "Drawing",
  draw_shape: "Drawing shapes",
  fill_area: "Filling",
  clear_layer: "Clearing a layer",
  add_layer: "Adding a layer",
  update_layer: "Updating a layer",
  add_frame: "Adding a frame",
  set_frame_duration: "Timing frames",
  set_palette: "Setting the palette",
  export_art: "Exporting",
  save_template: "Saving a template",
  list_templates: "Browsing templates",
  view_template: "Looking at a template",
  stamp_template: "Stamping a template",
  delete_template: "Deleting a template",
};

/** A friendly log line for a tool call. Claude Code names MCP tools mcp__<server>__<tool>. */
export function toolEntry(name: string): AiLogEntry {
  const short = name.replace(/^mcp__pickel-art__/, "");
  return { kind: "tool", text: TOOL_LABELS[short] ?? short.replace(/_/g, " ") };
}
