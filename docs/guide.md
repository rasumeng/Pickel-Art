# Setup and user guide

- [Run it on your PC](#run-it-on-your-pc)
- [Open it on your iPad](#open-it-on-your-ipad)
- [Projects and the marketplace](#projects-and-the-marketplace)
- [Drawing](#drawing)
- [Drawing with Claude](#drawing-with-claude)
- [Ask Pickel AI from the iPad](#ask-pickel-ai-from-the-ipad)
- [Animation and export](#animation-and-export)

## Run it on your PC

Needs Node 22 or newer. The commands are for Windows PowerShell.

```powershell
npm install
npm run build   # build the iPad app
npm start       # studio server on http://127.0.0.1:4321
```

Everything is saved under `%USERPROFILE%\Documents\PickelArt`. Change that with the `PICKEL_DATA_DIR` environment variable.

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
4. Open that URL in Safari on the iPad, tap **Share > Add to Home Screen**.

Quick LAN-only alternative (no HTTPS, fine for testing): `$env:HOST="0.0.0.0"; npm start`, then open `http://<pc-ip>:4321` on the iPad. Anyone on that network can then open and edit your art.

## Projects and the marketplace

A project is a folder of canvases. The home screen shows the project you touched last, your three most recent works, and your other projects. A folder takes its color from the art inside it. Open one to add canvases or rename it, or use the **...** button on a canvas to rename it or move it to another project.

Each project is a real folder on your PC, with one file per canvas: `Documents\PickelArt\projects\His Sheep\Lamb.json`. With the server stopped you can rename those folders or move files between them, and the app follows. Canvases saved before this are moved into folders the first time the server starts.

**Marketplace** has ready-made 16x16 art that ships with the app and, under **My templates**, everything you or Claude saved. Pick one to start a canvas from it, or stamp it onto an open canvas from the editor's **Templates** tab.

## Drawing

| Gesture | Action |
| --- | --- |
| Apple Pencil | Draw with the current tool |
| One finger | Draws until you use the Pencil, then pans |
| Two-finger pinch or drag | Zoom and pan |
| Two-finger tap | Undo |
| Three-finger tap | Redo |

The half-filled circle in the toolbar switches the transparency checkerboard between dark and light, remembered per device. The zoom percentage in the corner of the canvas fits the art back to the screen. Tap a sheet in the layer stack, or its name in the list, to draw on that layer.

Keyboard (PC or iPad keyboard): **B** pencil, **E** eraser, **G** fill, **I** picker, **L** line, **U** rectangle, **O** ellipse, **Ctrl/Cmd+Z** undo, **Ctrl/Cmd+Shift+Z** redo, **Space** play.

## Drawing with Claude

The studio server must be running (`npm start`). Then:

- **Inside this repo:** the included `.mcp.json` registers the server automatically. Open Claude Code in this folder and approve the `pickel-art` server when asked.
- **From anywhere:** register it once for your user (use your real path):
  ```powershell
  claude mcp add --scope user pickel-art -- node C:\path\to\Pickel-Art\apps\mcp\bin.mjs
  ```

Check it with `/mcp` in Claude Code. Then ask things like *"look at the Idle canvas in my Hero project and add a sword on a new layer"* or *"save the top-left 16x16 of Level 1 as a template called grass tile"*.

| Tools | What they do |
| --- | --- |
| `list_projects`, `create_canvas`, `get_canvas` | Find and start canvases |
| `view_canvas` | See a frame as an image plus an exact pixel grid |
| `draw_pixels`, `draw_sprite`, `draw_shape`, `fill_area`, `clear_layer` | Draw |
| `add_layer`, `update_layer`, `add_frame`, `set_frame_duration`, `set_palette` | Change the canvas's structure |
| `save_template`, `list_templates`, `view_template`, `stamp_template`, `delete_template` | Reuse art |
| `export_art` | Export to files |

If the studio server runs on a different port, set `PICKEL_URL` (for example `http://127.0.0.1:5000`) in the MCP server's environment.

## Ask Pickel AI from the iPad

The **Ask Pickel AI** button in the top corner of the canvas sends a request to Claude without leaving the iPad. Type what you want, or tap a quick action like *Finish this sprite*, *4-frame walk cycle* or *Suggest a palette*. Claude gets the canvas, frame and layer you have open, uses the same tools as above, and you watch it draw. The panel shows each step; **Stop** cancels. You can close the panel while it works: the button keeps spinning until Claude is done.

![The Ask Pickel AI panel over the canvas after Claude drew a mushroom](ask-ai.png)

The studio server runs Claude for you, in one of two ways. It picks the first one that works, and shows a switch in the panel when both do.

1. **Claude Code (uses your Claude plan).** If `claude` is installed on the PC and signed in, the server runs it headless (`claude -p`) with only the `pickel-art` tools allowed: it can't run commands or touch other files. Nothing to set up beyond installing Claude Code and signing in once. If `claude` isn't on the server's `PATH`, point `PICKEL_CLAUDE_BIN` at it.
2. **Claude API (pay per use, for anyone who clones the repo).** Set an API key from the [Claude Console](https://platform.claude.com/) before starting the server:
   ```powershell
   $env:ANTHROPIC_API_KEY="sk-ant-..."; npm start
   ```
   This calls the API directly with the MCP server's tools running inside the studio server, using Claude Opus 5.5 by default.

The server prints which one it is using when it starts.

| Variable | Default | What it does |
| --- | --- | --- |
| `PICKEL_AI` | `auto` | `auto`, `claude-code`, `api` or `off`. `api` also works with an `ant auth login` profile instead of a key |
| `PICKEL_CLAUDE_BIN` | found on `PATH` | Path to the `claude` executable |
| `PICKEL_CLAUDE_MODEL` | Claude Code's default | Model for the Claude Code engine, e.g. `opus` |
| `PICKEL_AI_MODEL` | `claude-opus-5-5` | Model for the API engine |

Anyone who can open the app can ask Claude to draw, so keep the server on localhost and Tailscale as described above.

## Animation and export

- **Play** in the timeline plays the animation using each frame's duration. **Onion skin** (the overlapping circles) shows the previous and next frames faintly while you draw.
- **Export** saves to `Documents\PickelArt\exports` on your PC, and gives you a link to download it to the iPad too:
  - **PNG** of the current frame
  - **GIF**, animated and looping, with a transparent background
  - **Sprite sheet** PNG plus a JSON file with each frame's rectangle and duration, for game engines
- Pick a scale (1x to 16x) so the pixels stay crisp when posted or imported. Re-exporting overwrites the same file names.
