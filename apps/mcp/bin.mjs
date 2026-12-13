#!/usr/bin/env node
// Entry point for Claude Code. Registers tsx (resolved next to this file, so
// it works from any working directory) and starts the MCP server over stdio.
import { register } from "tsx/esm/api";

register();
await import("./src/index.ts");
