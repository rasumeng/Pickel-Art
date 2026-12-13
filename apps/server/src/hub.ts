import type { IncomingMessage } from "node:http";
import { WebSocketServer, WebSocket } from "ws";
import { newId, OpError, serializeDoc, type ClientMessage, type ServerMessage } from "@pickel/shared";
import { NotFoundError, type DocStore } from "./store.ts";

export const SERVER_VERSION = "0.1.0";

interface Client {
  id: string;
  name: string;
  socket: WebSocket;
  subscriptions: Set<string>;
}

/**
 * Live sync over WebSocket. Every client subscribed to a document receives
 * every op applied to it, whether it came from another socket or from the
 * REST API (which is what the MCP server will use).
 */
export class Hub {
  readonly wss = new WebSocketServer({ noServer: true, maxPayload: 8 * 1024 * 1024 });
  private clients = new Set<Client>();

  constructor(private readonly store: DocStore) {
    this.wss.on("connection", (socket) => this.onConnection(socket));

    store.on("op", (docId, op, version, author) => {
      for (const c of this.clients) {
        if (c.subscriptions.has(docId) && c.id !== author) {
          this.send(c, { type: "op", docId, op, version, author });
        }
      }
    });
    store.on("listChanged", () => {
      const docs = store.list();
      for (const c of this.clients) this.send(c, { type: "docList", docs });
    });
  }

  handleUpgrade(req: IncomingMessage, socket: import("node:stream").Duplex, head: Buffer): void {
    this.wss.handleUpgrade(req, socket, head, (ws) => this.wss.emit("connection", ws, req));
  }

  private send(client: Client, msg: ServerMessage): void {
    if (client.socket.readyState === WebSocket.OPEN) client.socket.send(JSON.stringify(msg));
  }

  private onConnection(socket: WebSocket): void {
    const client: Client = { id: newId("client"), name: "unknown", socket, subscriptions: new Set() };
    this.clients.add(client);
    socket.on("close", () => this.clients.delete(client));
    socket.on("message", (data) => {
      let msg: ClientMessage;
      try {
        msg = JSON.parse(data.toString()) as ClientMessage;
      } catch {
        this.send(client, { type: "error", error: "Invalid JSON" });
        return;
      }
      this.onMessage(client, msg).catch((err) => {
        this.send(client, { type: "error", error: (err as Error).message });
      });
    });
    this.send(client, { type: "welcome", clientId: client.id, serverVersion: SERVER_VERSION });
    this.send(client, { type: "docList", docs: this.store.list() });
  }

  private async onMessage(client: Client, msg: ClientMessage): Promise<void> {
    switch (msg.type) {
      case "hello":
        client.name = String(msg.clientName).slice(0, 64);
        return;
      case "subscribe": {
        const doc = await this.store.get(msg.docId);
        client.subscriptions.add(msg.docId);
        this.send(client, { type: "snapshot", doc: serializeDoc(doc) });
        return;
      }
      case "unsubscribe":
        client.subscriptions.delete(msg.docId);
        return;
      case "op": {
        try {
          const version = await this.store.apply(msg.docId, msg.op, client.id);
          this.send(client, { type: "ack", docId: msg.docId, opId: msg.opId, version });
        } catch (err) {
          if (!(err instanceof OpError) && !(err instanceof NotFoundError)) throw err;
          this.send(client, { type: "reject", docId: msg.docId, opId: msg.opId, error: err.message });
        }
        return;
      }
      default:
        this.send(client, { type: "error", error: `Unknown message type` });
    }
  }

  broadcast(msg: ServerMessage): void {
    for (const c of this.clients) this.send(c, msg);
  }

  close(): void {
    for (const c of this.clients) c.socket.close(1001, "Server shutting down");
    this.wss.close();
  }
}
