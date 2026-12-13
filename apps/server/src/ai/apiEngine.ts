import Anthropic from "@anthropic-ai/sdk";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { StudioApi } from "@pickel/mcp/api";
import { createServer } from "@pickel/mcp/server";
import { toolEntry } from "./prompt.ts";
import type { AiRunner } from "./service.ts";


type ToolResultContent = Exclude<Anthropic.Beta.BetaToolResultBlockParam["content"], string | undefined>;

export const DEFAULT_MODEL = "claude-opus-5-5";
const MAX_TURNS = 40;

/** MCP tool result content -> Messages API tool_result content. */
function toToolResult(content: unknown): ToolResultContent {
  const out: ToolResultContent = [];
  for (const c of (content ?? []) as { type: string; text?: string; data?: string; mimeType?: string }[]) {
    if (c.type === "text" && c.text) out.push({ type: "text", text: c.text });
    else if (c.type === "image" && c.data)
      out.push({ type: "image", source: { type: "base64", media_type: (c.mimeType ?? "image/png") as "image/png", data: c.data } });
  }
  return out.length ? out : [{ type: "text", text: "(no output)" }];
}

/**
 * Calls the Claude API directly. The tools are the pickel-art MCP server's own
 * tools, run in-process, so Claude Code and the API see exactly the same tools.
 * Credentials come from ANTHROPIC_API_KEY (or an `ant auth login` profile).
 */
export function apiRunner(opts: { model?: string; client?: Anthropic } = {}): AiRunner {
  const model = opts.model ?? DEFAULT_MODEL;
  return async ({ prompt, studioUrl, signal, emit }) => {
    const anthropic = opts.client ?? new Anthropic();
    const [a, b] = InMemoryTransport.createLinkedPair();
    await createServer(new StudioApi(studioUrl)).connect(a);
    const mcp = new Client({ name: "pickel-ai", version: "0.1.0" });
    await mcp.connect(b);
    try {
      const { tools } = await mcp.listTools();
      const apiTools: Anthropic.Beta.BetaTool[] = tools.map((t) => ({
        name: t.name,
        description: t.description ?? t.title ?? t.name,
        input_schema: t.inputSchema as Anthropic.Beta.BetaTool.InputSchema,
        // Sprite rows can be long; stream them instead of waiting for the whole input.
        eager_input_streaming: true,
      }));
      const system = mcp.getInstructions() ?? "";
      const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: prompt }];

      for (let turn = 0; turn < MAX_TURNS; turn++) {
        const response = await anthropic.beta.messages
          .stream(
            {
              model,
              max_tokens: 64000,
              betas: ["server-side-fallback-2026-07-01", "thinking-display-updates-2026-08-18"],
              fallbacks: "default",
              // "updates" returns short progress notes between tool calls, shown in the panel.
              thinking: { type: "adaptive", display: "updates" },
              output_config: { effort: "medium" },
              system,
              tools: apiTools,
              messages,
            },
            { signal },
          )
          .finalMessage();

        messages.push({ role: "assistant", content: response.content as Anthropic.Beta.BetaContentBlockParam[] });
        for (const block of response.content) {
          if (block.type === "thinking" && block.thinking.trim()) emit({ kind: "text", text: block.thinking.trim() });
        }

        if (response.stop_reason === "refusal") throw new Error("Claude declined this request.");
        const toolUses = response.content.filter((c): c is Anthropic.Beta.BetaToolUseBlock => c.type === "tool_use");
        if (response.stop_reason === "max_tokens" && toolUses.length) throw new Error("Claude's drawing was too large to finish in one go.");
        if (response.stop_reason === "pause_turn") continue;
        if (!toolUses.length) {
          return response.content
            .filter((c): c is Anthropic.Beta.BetaTextBlock => c.type === "text")
            .map((c) => c.text)
            .join("\n")
            .trim();
        }

        // Run every tool call of the turn, then answer them all in one message.
        const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
        for (const use of toolUses) {
          if (signal.aborted) throw new Error("Cancelled");
          emit(toolEntry(use.name));
          if (!use.input || typeof use.input !== "object" || Array.isArray(use.input)) {
            results.push({ type: "tool_result", tool_use_id: use.id, is_error: true, content: JSON.stringify({ INVALID_JSON: String(use.input) }) });
            continue;
          }
          // The MCP server validates arguments against its schemas and returns errors as results.
          const res = await mcp.callTool({ name: use.name, arguments: use.input as Record<string, unknown> });
          results.push({ type: "tool_result", tool_use_id: use.id, is_error: Boolean(res.isError), content: toToolResult(res.content) });
        }
        messages.push({ role: "user", content: results });
      }
      throw new Error(`Stopped after ${MAX_TURNS} rounds of tool calls.`);
    } finally {
      await mcp.close().catch(() => {});
    }
  };
}
