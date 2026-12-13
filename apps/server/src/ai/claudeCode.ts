import { spawn } from "node:child_process";
import { existsSync, promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { toolEntry } from "./prompt.ts";
import type { AiRunner } from "./service.ts";

const MCP_BIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../mcp/bin.mjs");

/** Find the `claude` CLI on PATH (or PICKEL_CLAUDE_BIN) without running anything. */
export function findClaude(env: NodeJS.ProcessEnv = process.env, platform = process.platform): string | null {
  if (env.PICKEL_CLAUDE_BIN) return existsSync(env.PICKEL_CLAUDE_BIN) ? env.PICKEL_CLAUDE_BIN : null;
  const win = platform === "win32";
  const dirs = (env.PATH ?? env.Path ?? "").split(win ? ";" : ":").filter(Boolean);
  const exts = win ? [".exe", ".cmd", ".bat"] : [""];
  for (const dir of dirs) {
    for (const ext of exts) {
      const file = path.join(dir, `claude${ext}`);
      if (existsSync(file)) return file;
    }
  }
  return null;
}

/** Quote an argument for cmd.exe, which is needed to start an npm-installed claude.cmd. */
const cmdQuote = (arg: string) => `"${arg.replace(/"/g, '""')}"`;

/** How long Claude Code gets to print anything before we call it stuck. */
const START_TIMEOUT_MS = 90_000;
/** Hard limit for one request. */
const RUN_TIMEOUT_MS = 15 * 60_000;

interface StreamLine {
  type?: string;
  subtype?: string;
  is_error?: boolean;
  result?: string;
  message?: { content?: { type: string; text?: string; name?: string }[] };
  mcp_servers?: { name: string; status: string }[];
  model?: string;
}

/**
 * Runs Claude Code headless (`claude -p`) with only the pickel-art MCP server
 * and its tools allowed. Uses whatever Claude login is set up on this PC.
 */
export function claudeCodeRunner(bin: string, opts: { model?: string } = {}): AiRunner {
  return async ({ prompt, studioUrl, signal, emit }) => {
    // Run in an empty folder so Claude Code has nothing else to look at.
    const cwd = await fs.mkdtemp(path.join(os.tmpdir(), "pickel-ai-"));
    try {
      const mcpConfig = path.join(cwd, "mcp.json");
      await fs.writeFile(
        mcpConfig,
        JSON.stringify({
          mcpServers: { "pickel-art": { command: process.execPath, args: [MCP_BIN], env: { PICKEL_URL: studioUrl } } },
        }),
      );
      const args = [
        "-p",
        "--output-format", "stream-json",
        "--verbose",
        "--mcp-config", mcpConfig,
        "--strict-mcp-config",
        "--allowedTools", "mcp__pickel-art",
        "--disallowedTools", "Bash,PowerShell,Edit,Write,NotebookEdit,WebFetch,WebSearch,Task",
        "--permission-mode", "dontAsk",
        "--no-session-persistence",
        ...(opts.model ? ["--model", opts.model] : []),
      ];
      const viaCmd = /\.(cmd|bat)$/i.test(bin);
      console.log(`[ask-ai] ${bin} ${args.join(" ")}`);
      const child = viaCmd
        ? spawn(cmdQuote(bin), args.map(cmdQuote), { cwd, shell: true, windowsHide: true })
        : spawn(bin, args, { cwd, windowsHide: true });
      let timedOut: string | null = null;
      const kill = () => {
        // On Windows, kill the whole tree: cmd.exe -> claude -> MCP server.
        if (process.platform === "win32" && child.pid) spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true });
        else child.kill();
      };
      const onAbort = kill;
      signal.addEventListener("abort", onAbort);
      let started = false;
      const startTimer = setTimeout(() => {
        if (started) return;
        timedOut = `Claude Code didn't respond within ${START_TIMEOUT_MS / 1000} seconds.`;
        kill();
      }, START_TIMEOUT_MS);
      const runTimer = setTimeout(() => {
        timedOut = `Claude Code was still going after ${RUN_TIMEOUT_MS / 60_000} minutes, so it was stopped.`;
        kill();
      }, RUN_TIMEOUT_MS);

      // The prompt goes in on stdin, so it never has to survive shell quoting.
      child.stdin.on("error", () => {});
      child.stdin.end(prompt);

      let reply = "";
      let failure: string | null = null;
      let stderr = "";
      let buffer = "";
      child.stderr.on("data", (d: Buffer) => {
        stderr = (stderr + d.toString()).slice(-4000);
        process.stderr.write(`[ask-ai] ${d.toString()}`);
      });
      child.stdout.on("data", (d: Buffer) => {
        started = true;
        buffer += d.toString();
        let nl: number;
        while ((nl = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, nl).trim();
          buffer = buffer.slice(nl + 1);
          if (!line) continue;
          let msg: StreamLine;
          try {
            msg = JSON.parse(line) as StreamLine;
          } catch {
            continue;
          }
          if (msg.type === "system" && msg.subtype === "init") {
            const mcp = msg.mcp_servers?.find((s) => s.name === "pickel-art");
            if (mcp && mcp.status !== "connected") emit({ kind: "error", text: `Drawing tools didn't start (${mcp.status}).` });
            else emit({ kind: "info", text: `Claude Code is running${msg.model ? ` (${msg.model})` : ""}. Thinking…` });
          } else if (msg.type === "assistant") {
            for (const block of msg.message?.content ?? []) {
              if (block.type === "text" && block.text?.trim()) emit({ kind: "text", text: block.text.trim() });
              else if (block.type === "tool_use" && block.name) emit(toolEntry(block.name));
            }
          } else if (msg.type === "result") {
            if (msg.is_error || msg.subtype !== "success") failure = msg.result || `Claude Code stopped (${msg.subtype ?? "error"}).`;
            else reply = msg.result ?? "";
          }
        }
      });

      const code = await new Promise<number | null>((resolve, reject) => {
        child.on("error", reject);
        child.on("close", resolve);
      });
      signal.removeEventListener("abort", onAbort);
      clearTimeout(startTimer);
      clearTimeout(runTimer);
      if (signal.aborted) throw new Error("Cancelled");
      const tail = stderr.trim().split("\n").slice(-3).join(" ");
      if (timedOut) throw new Error(tail ? `${timedOut} It said: ${tail}` : timedOut);
      if (failure) throw new Error(failure);
      if (code !== 0) throw new Error(tail || `Claude Code exited with code ${code}`);
      if (!reply && !started) throw new Error(tail || "Claude Code exited without saying anything.");
      return reply;
    } finally {
      await fs.rm(cwd, { recursive: true, force: true }).catch(() => {});
    }
  };
}
