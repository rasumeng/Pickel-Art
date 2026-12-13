import type { AiJob } from "./ai.ts";
import type { DocSummary, SerializedDoc } from "./doc.ts";
import type { Op } from "./ops.ts";

/**
 * WebSocket protocol between the studio server and its clients
 * (the iPad app now, the MCP bridge in Step 3).
 */

export type ClientMessage =
  | { type: "hello"; clientName: string }
  | { type: "subscribe"; docId: string }
  | { type: "unsubscribe"; docId: string }
  /** `opId` is chosen by the client so it can match the ack. */
  | { type: "op"; docId: string; opId: string; op: Op };

export type ServerMessage =
  | { type: "welcome"; clientId: string; serverVersion: string }
  | { type: "snapshot"; doc: SerializedDoc }
  | { type: "ack"; docId: string; opId: string; version: number }
  | { type: "reject"; docId: string; opId: string; error: string }
  /** An op from someone else. */
  | { type: "op"; docId: string; op: Op; version: number; author: string }
  | { type: "docList"; docs: DocSummary[] }
  | { type: "templatesChanged" }
  /** Progress of an "Ask Pickel AI" request, sent to every client. */
  | { type: "aiJob"; job: AiJob }
  | { type: "error"; error: string };
