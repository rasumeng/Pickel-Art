# Setup and user guide

- [Run it on your PC](#run-it-on-your-pc)
- [Open it on your iPad](#open-it-on-your-ipad)
- [Projects and the marketplace](#projects-and-the-marketplace)
- [Drawing](#drawing)
- [Drawing with Claude](#drawing-with-claude)
- [Use your art in another app](#use-your-art-in-another-app)
- [Animation and export](#animation-and-export)

## Run it on your PC

Needs Node 22 or newer. Double-click `start.cmd` in this folder. It installs what's missing, builds the iPad app, pops up a QR code for opening it on your iPad, and starts the studio server on http://127.0.0.1:4321. Keep the window open while you draw, and press Ctrl+C in it to stop.

**Start it automatically.** Double-click `autostart.cmd` once. It puts a shortcut to `start.cmd` in your Windows Startup folder, so Pickel Art starts, minimized, every time you sign in. Started that way it doesn't pop up the QR code, but it's still printed in its window. Run `node scripts/ipad-qr.mjs --popup` to show it any time. Run it again to turn that off, or switch it off in Task Manager > Startup apps.

To do the same by hand, run `npm install` once, then `npm start`.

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
   This is a one-time step: Tailscale remembers it after a restart.
4. Double-click `start.cmd` and scan the QR code it pops up with the iPad's Camera (or type the URL into Safari). Then tap **Share > Add to Home Screen**.
5. Open Pickel Art from the home screen. It connects to the PC by itself every time you open it.

The same steps are in the app under **Setup**, with a live check of the connection.

**When the PC can't be reached,** the home-screen app still opens, because a service worker keeps a copy of the app (never your art) on the iPad. It says whether the iPad is offline, the PC is off or asleep, or the PC is on but Pickel Art isn't running, and it connects as soon as it can.

**Updating:** run `git pull` on the PC and restart Pickel Art. The iPad loads the new version the next time you open it.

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

The half-filled circle in the toolbar switches the transparency checkerboard between dark and light, remembered per device. The zoom percentage in the corner of the canvas fits the art back to the screen. The two panel buttons next to it put away the layers panel and the timeline to give the canvas more room, also remembered per device. Tap a sheet in the layer stack, or its name in the list, to draw on that layer.

Keyboard (PC or iPad keyboard): **B** pencil, **E** eraser, **G** fill, **I** picker, **L** line, **U** rectangle, **O** ellipse, **Ctrl/Cmd+Z** undo, **Ctrl/Cmd+Shift+Z** redo, **Space** play, **F** hide or show both panels.

## Drawing with Claude

The studio server must be running (`start.cmd`). Then:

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
| `add_layer`, `update_layer`, `add_frame`, `set_frame_duration`, `set_palette`, `resize_canvas` | Change the canvas's structure |
| `save_template`, `list_templates`, `view_template`, `stamp_template`, `delete_template` | Reuse art |
| `export_art` | Export to files, or into the app you're working on |

If the studio server runs on a different port, set `PICKEL_URL` (for example `http://127.0.0.1:5000`) in the MCP server's environment.

## Use your art in another app

With Pickel Art registered for your user (see above), Claude Code can reach your art from any repo:

1. Start Pickel Art and draw.
2. Open a new Claude Code session in the app that needs the art.
3. Ask for it by name and say where it goes: *"Get the Lamb canvas from my His Sheep project as a sprite sheet and save it in public/sprites, then use it on the home screen."*
4. Review the new files with `git diff` or `git status`, and commit them with that app.

To set a default folder for an app, add a line to the `CLAUDE.md` in its repo:

```md
Pixel art comes from the pickel-art MCP server. Save it in public/sprites at scale 1.
```

What happens underneath: Claude calls `export_art` with `save_to: "public/sprites"`. The studio server renders the canvas as it is right now, and the MCP server writes the files into the repo Claude Code was opened in.

- **It stays in that repo.** A folder outside it is refused, including through a link.
- **It doesn't replace work silently.** If a file with the same name has different contents, nothing is saved and Claude asks you first. This also happens when you've changed the drawing, so say "replace the old one" when you want an update.
- **The art is a copy.** Your canvas stays in `Documents\PickelArt`, and the app keeps working when Pickel Art is off.

Use scale 1 and let the app enlarge it. In CSS, `image-rendering: pixelated` keeps the pixels crisp.

## Animation and export

- **Play** in the timeline plays the animation using each frame's duration. **Onion skin** (the overlapping circles) shows the previous and next frames faintly while you draw.
- **Export** saves to `Documents\PickelArt\exports` on your PC, and gives you a link to download it to the iPad too:
  - **PNG** of the current frame
  - **GIF**, animated and looping, with a transparent background
  - **Sprite sheet** PNG plus a JSON file with each frame's rectangle and duration, for game engines
- Pick a scale (1x to 16x) so the pixels stay crisp when posted or imported. Re-exporting overwrites the same file names.
