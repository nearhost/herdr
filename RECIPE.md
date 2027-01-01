# Nearhost

A panel that shows what Nearhost is doing on this computer: the requests that wait for your
answer, the proxy, each server's connection, each project's state and `.test` address, the
documents, images, videos and sounds agents showed, and a log of the latest events docked at the bottom like a terminal. Hovering a row offers its actions: start or stop
a project, connect, reconnect or disconnect a server. Clicking what an agent showed opens it.

![Nearhost](preview.png)

## What you see

Top to bottom on the theme's `chrome` background: a scrolling column of lists, then the log,
docked under it. The list follows
Herdr's own sidebar: an 8px inset plus 8px inside each row, so text starts 16px from the edge;
30px rows with a 7px radius and a `hover` background; a 12px column for each row's dot or icon,
then the name 8px after it (13px `foreground`), and detail right-aligned in 11.5px `dim`.
Section headings are 28px, 11.5px medium `dim`, with the count after the title and a note in
colour ("1 offline" in `working`, "1 failing" in `blocked`), and 10px above them.

- **Header** (its own block, 46px, only when the layout gives it one with `props.part = "top"`):
  Nearhost's 16px logo (the magenta prompt mark), "Nearhost" in 13px medium `foreground`, and a 26px hide button on the
  right (Herdr's own `workspace-chrome/sidebar.svg`, `dim`). On macOS with `"titlebar": "none"`
  it starts after the window buttons (`traffic_lights[0] + 64` px).
- **Waiting for you** (only when there are requests): a card in the list's inset, 12px padding,
  9px radius, background `chrome` mixed 8% towards `blocked`, a 1px border mixed 40%. A bell
  and "Waiting for you" in 11.5px medium `blocked`; then each request's sentence in 12.5px
  `foreground` (18px lines; one over 200 characters is cut in the middle), and under it, left-aligned, a 26px **Answer** button (`solid`,
  external-link icon). Several requests are split by a faint rule.
- **Nearhost**: rows for Proxy (`https :443  http :80`), Hosts file (managed or not), Page (globe
  icon, the page's host in `accent`) and Version (`up 1h`), or, when a newer release exists, the
  version with "0.17.0 available" in `accent`.
- **Servers**: a row each: state dot, the name ("This Mac" or "This computer" for
  `local`, or a paired machine's name), and for a server
  that isn't connected, its state on the right (`blocked` for "auth failed").
- **Projects**: a row each: state dot, name, the `.test` address on the right (`muted` when
  running, else `dim`). A stopped or failing project shows Nearhost's message under the name
  in 11.5px.
- **Files** (only when agents showed some): one list, newest first. A row per served folder of
  documents: file icon, the newest document's file name, and under it "Claude Code on devbox,
  2 documents" in 11.5px `dim`. A row per collection of images, videos or sounds: image icon, its
  title (or the first file's name "and 5 more"), and under it "Claude Code on devbox, 6 files".
- **Log** (docked at the bottom, outside the scrolling column): a block on `chrome` mixed towards black (25% on
  dark themes, 3.5% on light ones), with a 1px `border` rule above it. A 30px header: "Log" in 11.5px medium `dim`,
  then "2 warnings" in `working` and "1 error" in `blocked` (each only when non-zero), and a
  chevron on the right. Closed, it shows the five newest lines: one event each in the terminal
  font (`settings().font`, else JetBrains Mono) at 11px on 17px lines: `HH:MM` in `dim`, the
  source (server, project or "nearhost") cut to 62px, and the message, cut at the edge with an
  ellipsis. Warnings colour the source and message `working`, errors `blocked`; otherwise the
  source is `dim` and the message `foreground`. Opened, it takes half the panel's height, three
  small filters sit under the header (All, Problems, Agents; the chosen one on `raised`), lines
  wrap and the list scrolls. With no events, "Nothing has happened yet." in 12px `dim`.

State dots are 6px circles: running or connected `ansi2`; starting, connecting or reconnecting
`working`, pulsing; degraded `ansi3`; error or auth failed `blocked`; stopped or disconnected
`dim`.

When Nearhost isn't running, the column shows one card instead (`surface`, 1px `border`, the
same padding): a grey dot and "Nearhost isn't running" in 13px medium, a line of help in
`muted`, and two left-aligned buttons, **Start Nearhost** (`solid`) and **Open in a tab**
(`raised`).

## How it behaves

- It reads Nearhost every 2 seconds while the window is visible, and not at all while it's
  hidden. Changes show within 2 seconds.
- A new waiting request posts a Herdr notification ("Nearhost needs you", the request's
  sentence, level warning) and plays the `blocked` sound. Requests already waiting when Herdr
  starts don't.
- Hovering a server or project row swaps its detail for its actions (24px icon buttons,
  `dim`, `hover` background). While an action runs, its icon is a spinner.
  Servers: connected ones get reconnect and disconnect, others get connect; `local` gets none.
  Projects: running, starting or degraded ones get stop, others start; a running one also gets
  open. Clicking a row in Files opens it.
- A failed action posts an error notification with Nearhost's message.
- Clicking the log's header opens or closes it. Hovering a log line shows its whole text. The
  log keeps the newest 60 lines; a core that stops or restarts (a new pid or start time, or its
  `seq` going back) clears them.
- Clicking a running project's row or the Page row opens it in the default browser (the page with its
  sign-in key). **Answer** opens the request's page. The version row, when a release is available, opens a
  tab running `nearhost update`. **Open in a tab** opens one running `nearhost`.
- The header's hide button hides the layout node `sidebar`. Herdr's `sheet-tabs` then shows its
  own Show sidebar button, which brings it back.
- Opened from the palette (**Nearhost**, `mod.open`), it's a 380×640 overlay with the header
  built in and a close button in place of the hide button.

## Built from

- `mods/nearhost/main.js`: one `View`. `props.part === "top"` draws only the header; otherwise
  the panel. `props().overlay` set means it's an overlay: header plus panel, with close.
- `mods/nearhost/log.js`: the log's logic with no Herdr imports, so `node --test test/` can
  test it: `logLine(envelope, now, machine)` gives `{time, who, text, level, kind}` or null; `counts`;
  `filterLines(lines, "all" | "problems" | "agents")`. Problems are warnings and errors; agents
  are the kinds `approval`, `shown` and `opened`.
- `mods/nearhost/files.js`, as free of Herdr: `fileRows(state, machine)` gives the Files list, where
  `machine` is the core's label, said for its own machine instead of `local`. A state
  without `media` is an older core's: no collections, and its app's pages are under `/documents`
  rather than `/files`.
- `mods/nearhost/text.js`, the same: `agentText(text)` shows an agent's words with every character
  that doesn't show as its code point, `<U+202E>`.
- `mods/nearhost/api.js`: every call is `exec("curl", ["-sS", "--max-time", "5",
  "--unix-socket", socket, "-X", method, "-w", "\n%{http_code}", …, "http://nearhost/<path>"])`.
  The socket is `$XDG_CONFIG_HOME/nearhost/run/control.sock` when that variable is absolute
  (read once with `exec("sh", ["-c", 'printf %s "$XDG_CONFIG_HOME"'])`), else
  `~/.config/nearhost/run/control.sock`. curl exit 7 means Nearhost isn't running.
- Nearhost API v1: `GET /v1/state` every tick; when its `seq` changed, `GET /v1/status`
  (`approvals`, `update`, project URLs), `GET /v1/page` (once, and again after a `reset` or `config`; the keyed page URL) and
  `GET /v1/events?after=<last seq>` with `curl -N --max-time 0.5`, parsing each `data:` line as
  an envelope (`event`, `shown`, `opened`, `approval` become log lines). Actions:
  `POST /v1/projects/{name}/start|stop`, `POST /v1/servers/{name}/connect|reconnect|disconnect`,
  `POST /v1/documents/{id}/open`, `POST /v1/media/{id}/open`, each with `Content-Type: application/json` and `{}`.
- `herdr` functions: `exec`, `home`, `checking`, `window`, `layout`, `theme`, `settings`, `props`, `run`
  (`layout.hide`, `tab.new`), `notify`, `playSound`, `closeOverlay`. A `cx.timer.every(2000)`
  poll; `cx.spawn` for every call.
- `mod.json`: `"place": "none"`, a 380×640 `overlay`, and a palette entry "Nearhost" running
  `mod.open {name: "nearhost"}`.
- Art: `icons/*.svg`, 24×24 Lucide-style strokes at 1.5, tinted with `svg()`; `icons/logo.svg`,
  Nearhost's favicon, drawn with `image()`.
- Shipped art used: `mods/workspace-chrome/spinner.svg` for busy actions and
  `mods/workspace-chrome/sidebar.svg` for the hide button.

## Watch out

- Herdr mods can't open sockets or call `fetch` on a Unix socket, so curl it is. The event
  stream never ends by itself: read it with a short `--max-time` and keep what arrived (curl
  exits 28, which is fine).
- Layout files whose names contain a space don't load; name a layout `Portrait-Nearhost`, not
  `Portrait Nearhost`, and put the friendly name in its `title`.
- Answering requests needs per-kind choices (a project's name, "Always allow"), so the panel
  opens Nearhost's page for them instead of answering itself.
- `/v1/state` has no local CA status (the terminal interface computes it), so the panel doesn't
  show the CA.
- Server events often repeat the server's name ("leto: connected"); the log strips it, since the
  "who" column already shows it.
- With `"place": "none"`, installing the mod adds nothing to any layout; a layout or the palette
  shows it. Don't make it dock itself into a layout that's a symlink into a repo.
- Remote mode: with a core paired from another machine, the same calls go over HTTPS with a
  bearer token that curl reads from a private file (`-H @auth.header`), never from an argument. A
  header switch between **This Mac** (or **This computer**) and the remote machine picks the core.
- Not supported: cores started with `--config` somewhere else.

## Done when

- `herdr-app check mods/nearhost` passes.
- With Nearhost running, the panel lists the same servers and projects as `nearhost status`, and
  the Version row shows the version `nearhost status` prints.
- Stopping a project from its row changes its dot to grey within 2 seconds, and `nearhost status`
  agrees; starting it brings it back.
- With Nearhost stopped (or `XDG_CONFIG_HOME` pointing at an empty folder), the panel shows
  "Nearhost isn't running".
- Against `scripts/demo-core.py`, the panel shows one waiting request, four servers (gpu-box
  reconnecting), five projects (admin in error with its message), two rows in Files,
  and the log with its warning and error counts.
- The palette's **Nearhost** opens it as an overlay with a working close button.
