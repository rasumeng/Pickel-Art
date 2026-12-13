/**
 * "Ask Pickel AI": the iPad sends a prompt to the studio server, which runs
 * Claude with the same drawing tools the MCP server gives Claude Code.
 * Progress is broadcast to every app over the WebSocket as `aiJob` messages.
 */

/** How the studio server reaches Claude. */
export type AiEngine = "claude-code" | "api";

export interface AiStatus {
  /** Engines this PC can use right now, best first. Empty means AI is off. */
  engines: AiEngine[];
  /** The engine a request uses when it doesn't name one. */
  defaultEngine: AiEngine | null;
  /** Model used by the API engine. */
  model: string;
  /** Why an engine is missing, for the setup hint in the panel. */
  hints: string[];
  /** The job that is running, or the last one. */
  job: AiJob | null;
}

export interface AiRequest {
  prompt: string;
  /** The canvas the user is looking at. */
  docId: string;
  frameId?: string;
  layerId?: string;
  engine?: AiEngine;
}

export type AiJobState = "running" | "done" | "error" | "cancelled";

export interface AiLogEntry {
  /** text: Claude talking; tool: a drawing tool call; info: status from the server. */
  kind: "text" | "tool" | "info" | "error";
  text: string;
}

export interface AiJob {
  id: string;
  docId: string;
  prompt: string;
  engine: AiEngine;
  state: AiJobState;
  log: AiLogEntry[];
  startedAt: string;
  finishedAt?: string;
  /** Claude's final message. */
  reply?: string;
  error?: string;
}

/** One-tap prompts shown in the panel. */
export const AI_QUICK_ACTIONS: { label: string; prompt: string }[] = [
  {
    label: "Finish this sprite",
    prompt:
      "Look at my canvas and finish the sprite I started. Keep my style, outline and palette. Draw on a new layer so I can compare.",
  },
  {
    label: "4-frame walk cycle",
    prompt:
      "Turn the character on this canvas into a 4-frame walk cycle. Add frames as needed, keep the character the same size and colors, and set about 150 ms per frame.",
  },
  {
    label: "Suggest a palette",
    prompt:
      "Suggest a cohesive 8-color palette that fits what's on this canvas. Add the colors to the canvas palette and tell me briefly why you picked them.",
  },
  {
    label: "Add shading",
    prompt: "Add simple shading and highlights to the art on this canvas with a consistent light source from the top left. Use a new layer.",
  },
  {
    label: "Clean up outline",
    prompt: "Clean up the outline of the art on this canvas: remove jaggies, doubles and stray pixels without changing the shape.",
  },
];
