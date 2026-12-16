<img src="apps/web/public/icon-192.png" width="96" align="right" alt="Pickel Art's logo, a pixel art pickle">

# Pickel Art

[![CI](https://github.com/rasumeng/Pickel-Art/actions/workflows/ci.yml/badge.svg)](https://github.com/rasumeng/Pickel-Art/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)

A pixel art studio for the iPad that saves to your own PC and lets Claude draw on the same canvas with you, live.

**Built with** TypeScript, React 19, Vite, Node, WebSockets, the Model Context Protocol and Vitest, as a four-package monorepo.

![Opening a project, then Claude's tools adding a halo and flowers to a pixel sheep while the canvas is open](docs/demo.gif)

<sub>The halo and flowers are drawn through the app's own MCP server. For this recording a script made the tool calls.</sub>

## Why

My drawing app had no pixel brush. Instead of downloading another app, I wanted one where the art lands on my computer as I draw, and where I can ask Claude to add a sword, save a template or export a sprite sheet without leaving the canvas.

## What it does

- **Draws like a native app.** Apple Pencil draws while fingers pan, zoom, and tap to undo. It installs to the home screen, opens even when the PC is off, and connects by itself when it's back. A Setup tab walks through installing it and checks the connection live.
- **Keeps projects as folders.** Each project is a real folder on the PC, and in the app it takes its color from the art inside.
- **Animates.** Layers, frames, onion skin and playback, with export to PNG, GIF or a sprite sheet with JSON for game engines.
- **Puts art into your other apps.** While working in another repo, Claude can save a sprite straight into that app's asset folder. It can't write outside that project, and it won't replace a different file unless told to.
- **Shares the canvas with Claude.** 20 MCP tools let Claude look at a canvas, draw on its own layer, and save and reuse templates. Every change shows up on the iPad as it happens.
- **Comes with a marketplace.** 22 ready-made sprites and tiles, next to your own saved templates.

| | |
| --- | --- |
| ![Home screen with project folders and recent works](docs/home.png) | ![Editor with tools, canvas, layer stack and timeline](docs/editor.png) |
| ![Inside a project folder](docs/project.png) | ![Marketplace of ready-made pixel art](docs/marketplace.png) |

## How it works

```mermaid
flowchart LR
  ipad["iPad app<br>React + canvas"] <-- "WebSocket: ops" --> server["Studio server<br>Node"]
  claude["Claude Code"] <-- "MCP over stdio" --> mcp["MCP server"]
  mcp <-- "REST: ops" --> server
  server <--> disk[("Files on your PC")]
  mcp -- "export_art: save_to" --> app["The app you're building"]
```

Every edit, from a pencil stroke to moving a layer, is a small **op** defined once in `packages/shared`. The iPad, the server and Claude's tools all use the same ops, and that decision carries most of the design:

- **Live sync.** The iPad applies an op right away and sends it to the server, which applies it, saves it and passes it on to everyone else viewing the canvas. If the server rejects an op, the iPad reloads the server's copy.
- **Undo that respects collaborators.** Before an op is applied, its inverse is worked out and stored. Undo sends that inverse, so it takes back your change and keeps what Claude drew elsewhere in the meantime.
- **Nothing half-saved.** Canvases are written to a temporary file and renamed into place. Saves of one canvas never overlap, and retries cover Windows briefly locking a file.
- **PNG and GIF encoders written for this project.** The GIF encoder uses the art's exact colors whenever there are 255 or fewer, so exported pixels keep their color.
- **Tools built for a model.** `view_canvas` returns an image and a character grid, so Claude can read exact pixels. A canvas name that matches more than one canvas is refused with a list, because guessing could draw over the wrong art.
- **An app that opens without its server.** The iPad loads the app from the PC, so a service worker keeps a copy of the app shell (never the art) on the iPad. Opened while the PC is away, it works out why (iPad offline, PC unreachable, or server down behind Tailscale) and reconnects when it can.
- **Only Claude's side writes to other repos.** The studio server, which the iPad can reach, only saves art, templates and exports in its own folder. The MCP server on the PC copies exports into the project Claude Code has open, after resolving links and checking every file first.

| Package | What's in it |
| --- | --- |
| [`packages/shared`](packages/shared) | Document model, ops and their inverses, drawing algorithms |
| [`apps/server`](apps/server) | WebSocket sync, REST API, storage, exporters |
| [`apps/web`](apps/web) | The iPad app: React 19, Vite, one `<canvas>`, plain CSS |
| [`apps/mcp`](apps/mcp) | The MCP server Claude Code launches |

TypeScript throughout. 34 Vitest tests cover the ops and their inverses, the server over real HTTP and WebSocket connections, file storage, the GIF encoder, and the MCP tools end to end. GitHub Actions type-checks, tests and builds every push and pull request.

## Try it

Needs Node 22 or newer.

```sh
npm install
npm start        # builds the app, then open http://127.0.0.1:4321
```

On Windows, double-clicking `start.cmd` does both and shows a QR code for opening the app on an iPad, and `autostart.cmd` makes it start at sign-in. It runs in a desktop browser too. To put it on an iPad, connect Claude or learn the gestures, see the [setup and user guide](docs/guide.md).

| Command | What it does |
| --- | --- |
| `npm start` | Build the app and run the server |
| `npm run dev` | Server and app with hot reload |
| `npm test` | Run the tests |
| `npm run typecheck` | Type-check every package |

## Status

A personal tool I use to make art for my own apps. It isn't hosted anywhere or published to an app store. I use it on Windows with an iPad. The server and app also run on macOS and Linux (CI runs on Linux), but `start.cmd` and `autostart.cmd` are Windows-only.

## Credits

Made by [Robert Asumeng](https://github.com/rasumeng), built with [Claude Code](https://claude.com/claude-code). Icons are [Lucide](https://lucide.dev). Type is [Jersey 10](https://fonts.google.com/specimen/Jersey+10) and [Familjen Grotesk](https://fonts.google.com/specimen/Familjen+Grotesk).

## License

[MIT](LICENSE)
