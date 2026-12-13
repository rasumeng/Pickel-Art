# Pickel Art 🥒

Draw pixel art on your iPad, have it saved straight to your PC, and let Claude Code draw with you.

```
 iPad (home-screen web app) ──wss──┐
                                   ├── Studio server on your PC ── saves to Documents\PickelArt
 Claude Code ── MCP (Step 3) ──────┘        (Node, port 4321)
```

- **apps/web**: the iPad app (Vite + React + canvas). Installable to the home screen, works with Apple Pencil.
- **apps/server**: the studio server. Stores projects as JSON files, syncs every change live over WebSocket, and exposes a REST API (the MCP server will use it so Claude's strokes show up on the iPad in real time).
- **packages/shared**: the document model and ops shared by both (frames and layers built in).

## Run it on your PC (Windows)

Needs Node 22+.

```powershell
npm install
npm run build   # build the iPad app
npm start       # studio server on http://127.0.0.1:4321
```

Projects are saved to `%USERPROFILE%\Documents\PickelArt\projects`. Change that with the `PICKEL_DATA_DIR` environment variable.

For development with hot reload, use `npm run dev` instead (Vite on port 5173, proxying to the server).

## Open it on your iPad

The server only listens on localhost by default. The easy, secure way in from the iPad is [Tailscale](https://tailscale.com/download), which also gives you HTTPS (needed for a proper home-screen app):

1. Install Tailscale on the PC and the iPad and sign in to the same account.
2. In the Tailscale admin console, turn on **MagicDNS** and **HTTPS certificates** (DNS page).
3. On the PC, run:
   ```powershell
   tailscale serve --bg 4321      # or 5173 while using `npm run dev`
   ```
   It prints a URL like `https://your-pc.tailXXXX.ts.net`.
4. Open that URL in Safari on the iPad, tap **Share → Add to Home Screen**.

Quick LAN-only alternative (no HTTPS, fine for testing): `$env:HOST="0.0.0.0"; npm start`, then open `http://<pc-ip>:4321` on the iPad.

## Drawing on the iPad

| Gesture | Action |
| --- | --- |
| Apple Pencil | Draw with the current tool |
| One finger | Draws until you use the Pencil, then pans |
| Two-finger pinch / drag | Zoom and pan |
| Two-finger tap | Undo |
| Three-finger tap | Redo |

Keyboard (PC or iPad keyboard): **B** pencil, **E** eraser, **G** fill, **I** picker, **L** line, **U** rectangle, **O** ellipse, **Ctrl/Cmd+Z** undo, **Ctrl/Cmd+Shift+Z** redo.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Server + Vite dev server with hot reload |
| `npm run build` | Build the iPad app into `apps/web/dist` |
| `npm start` | Run the studio server (serves the built app) |
| `npm test` | Unit and server integration tests |
| `npm run typecheck` | Type-check every package |

## Roadmap

1. ✅ Foundation: monorepo, studio server, live sync, iPad app shell
2. ✅ Drawing tools: fill, line, shapes, picker, undo/redo, zoom/pan, layers and frames UI
3. MCP server so Claude can open projects, draw, and save templates and palettes
4. Animation preview, onion skin, export to PNG, sprite sheets and GIF
