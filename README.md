# Pickel Art 🥒

Draw pixel art on your iPad, have it saved straight to your PC, and let Claude Code draw with you.

```
 iPad (home-screen web app) ──wss──┐
                                   ├── Studio server on your PC ── saves to Documents\PickelArt
 Claude Code ── MCP (stdio) ───────┘        (Node, port 4321)
```

- **apps/web**: the iPad app (Vite + React + canvas). Installable to the home screen, works with Apple Pencil.
- **apps/server**: the studio server. Stores projects as JSON files, syncs every change live over WebSocket, and exposes a REST API (the MCP server will use it so Claude's strokes show up on the iPad in real time).
- **apps/mcp**: the MCP server Claude Code launches. It talks to the studio server, so everything Claude draws shows up on the iPad live.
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

## Projects and the marketplace

A project is a folder of canvases. The home screen shows your four most recent works, then your projects. Open a project to add canvases, tap its name to rename it, or use the **...** button on a canvas to rename it or move it to another project. Each project is a real folder on your PC, with one file per canvas: `Documents\PickelArt\projects\His Sheep\Lamb.json`. With the server stopped you can rename those folders or move files between them, and the app follows. Canvases saved before this are moved into folders the first time the server starts.

**Marketplace** has ready-made 16x16 art that ships with the app (`apps/server/src/market.ts`) and, under **My templates**, everything you or Claude saved. Pick one to start a canvas from it, or stamp it onto an open canvas from the editor's **Templates** tab.

## Drawing on the iPad

| Gesture | Action |
| --- | --- |
| Apple Pencil | Draw with the current tool |
| One finger | Draws until you use the Pencil, then pans |
| Two-finger pinch / drag | Zoom and pan |
| Two-finger tap | Undo |
| Three-finger tap | Redo |

The half-filled circle in the toolbar switches the transparency checkerboard between dark (default) and light, remembered per device. The zoom percentage in the corner of the canvas fits the art back to the screen.

Keyboard (PC or iPad keyboard): **B** pencil, **E** eraser, **G** fill, **I** picker, **L** line, **U** rectangle, **O** ellipse, **Ctrl/Cmd+Z** undo, **Ctrl/Cmd+Shift+Z** redo.

## Drawing with Claude (MCP)

The studio server must be running (`npm start`). Then:

- **Inside this repo:** the included `.mcp.json` registers the server automatically. Open Claude Code in the `pickel-art` folder and approve the `pickel-art` server when asked.
- **From anywhere:** register it once for your user (use your real path):
  ```powershell
  claude mcp add --scope user pickel-art -- node C:\path\to\pickel-art\apps\mcp\bin.mjs
  ```

Check it with `/mcp` in Claude Code. Then just ask things like *"look at the Idle canvas in my Hero project and add a sword on a new layer"* or *"save the top-left 16x16 of Level 1 as a template called grass tile"*.

Tools Claude gets: `list_projects`, `create_canvas`, `get_canvas`, `view_canvas` (image + exact pixel grid), `draw_pixels`, `draw_sprite` (ASCII art + color legend), `draw_shape`, `fill_area`, `clear_layer`, `add_layer`, `update_layer`, `add_frame`, `set_frame_duration`, `set_palette`, `export_art`, `save_template`, `list_templates`, `view_template`, `stamp_template`, `delete_template`.

Templates are saved as JSON in `Documents\PickelArt\templates`. On the iPad, open the **Templates** tab in the editor to stamp one onto the canvas or save the current frame as a template; the **Marketplace** page can start a new canvas from any template.

If the studio server runs on a different port, set `PICKEL_URL` (for example `http://127.0.0.1:5000`) in the MCP server's environment.

## Animation and export

- **Play** in the timeline plays the animation using each frame's duration (Space on a keyboard). **Onion skin** (the overlapping circles) shows the previous and next frames faintly while you draw.
- **Export** (top right of the editor) saves to `Documents\PickelArt\exports` on your PC, and gives you a link to download it to the iPad too:
  - **PNG** of the current frame
  - **GIF**, animated and looping, exact colors, transparent background
  - **Sprite sheet** PNG plus a JSON file with each frame's rectangle and duration (for game engines)
- Pick a scale (1x to 16x) so the pixels stay crisp when posted or imported. Re-exporting overwrites the same file names.
- Claude can export too, with the `export_art` tool.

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
3. ✅ MCP server so Claude can open projects, draw, and save templates and palettes
4. ✅ Animation preview, onion skin, export to PNG, sprite sheets and GIF
