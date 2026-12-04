<a href="https://nearhost.dev"><img src="https://raw.githubusercontent.com/nearhost/.github/main/assets/header.png" alt="Nearhost. Run it anywhere. Open it here."></a>

# Nearhost for Herdr

A panel for the [Herdr](https://herdr.dev) desktop app that shows what [Nearhost](https://nearhost.dev)
is doing, beside your terminals and agents. You can see which projects are up at their `.test`
address, which servers are connected, what your coding agents are waiting for you to answer and
what happened lately, and you can start, stop, reconnect and open things from the panel.

<p align="center">
  <img src="screenshots/portrait-dark.png" width="760" alt="Herdr with the Nearhost panel on the left: a request waiting for an answer, the proxy, servers, projects, documents and recent activity">
</p>

<p align="center">
  <img alt="Herdr 0.1.19 or later" src="https://img.shields.io/badge/herdr-0.1.19%2B-3b82f6">
  <img alt="Nearhost API v1" src="https://img.shields.io/badge/nearhost%20api-v1-D6F26B">
  <img alt="macOS and Linux" src="https://img.shields.io/badge/platform-macOS%20%7C%20Linux-555">
  <img alt="MIT licence" src="https://img.shields.io/badge/licence-MIT-2ea44f">
</p>

## What it shows

| | |
| --- | --- |
| **Requests waiting for you** | When an agent asks Nearhost for a passthrough, a document or a new project, a card at the top says what it asks, and **Answer** opens Nearhost's page to reply. Herdr also shows a notification and plays its attention sound. |
| **The core** | The proxy's ports, the page's address (click to open it already signed in), whether Nearhost manages `/etc/hosts`, and which version runs and since when. When a newer release is out, the version row says so, and clicking it runs `nearhost update` in a new tab. |
| **Servers** | Each server with its connection state. Hover a row to reconnect, connect or disconnect it. A server that isn't connected says why. |
| **Projects** | Each project with its state and `.test` address. Click the address to open it, or hover the row to start or stop the project. A project in trouble shows Nearhost's message under it. |
| **Documents** | The documents agents have opened through Nearhost, newest first, with who opened them and on which server. Hover a row to open it in the browser. |
| **Recent** | The core's latest events, newest first: connections, state changes, warnings and errors. |

When Nearhost isn't running, the panel says so and offers **Start Nearhost** (`nearhost -d`)
or **Open in a tab** (the terminal interface).

<p align="center">
  <img src="screenshots/panel-dark.png" width="300" alt="The Nearhost panel in a dark theme">
  &nbsp;&nbsp;
  <img src="screenshots/panel-light.png" width="300" alt="The Nearhost panel in a light theme">
</p>

## Requirements

- **Herdr** 0.1.19 or later (the desktop app, `herdr-app`).
- **Nearhost** running on the same computer as Herdr, as `nearhost -d`, the login service or the
  terminal interface. The panel talks to the core you'd reach with `nearhost status`.
- **macOS or Linux** with `curl`. The panel reaches Nearhost's control API on its Unix socket
  through `curl`, because Herdr mods can't open sockets themselves. Windows isn't supported yet.

## Install

```sh
git clone https://github.com/nearhost/herdr.git ~/Code/nearhost/herdr
~/Code/nearhost/herdr/install.sh
```

`install.sh` links `mods/nearhost` into Herdr's mods folder (`~/.config/herdr-app/mods`, or
`$HERDR_APP_HOME/mods`), then runs `herdr-app check` on it. Because it's a link, `git pull`
updates the mod, and Herdr reloads it straight away.

To install without the script, copy `mods/nearhost` into Herdr's `mods` folder.

## Show it

The mod doesn't add itself to your layout, so the first time you have a choice:

- **As a window.** Open the command palette (<kbd>⌘</kbd><kbd>⇧</kbd><kbd>P</kbd>, or
  <kbd>Ctrl</kbd><kbd>Shift</kbd><kbd>P</kbd>) and run **Nearhost**. It floats over your terminals
  until you close it.
- **In a layout.** Add a column for it to a personal layout. The `top` part is a header that sits
  beside the window buttons and can drag the window. The panel itself is the block without props:

  ```json
  {
    "id": "sidebar", "type": "column", "size": { "px": 340 }, "min": 240, "max": 960, "resizable": false,
    "children": [
      { "id": "nearhost-top", "type": "block", "size": { "px": 46 }, "window_drag": true,
        "content": { "mod": "nearhost", "props": { "part": "top" } } },
      { "id": "nearhost", "type": "block", "content": { "mod": "nearhost" } }
    ]
  }
  ```

  Put it first in a `row` root to have it on the left. With the id `sidebar`, Herdr's own tab bar
  shows a **Show sidebar** button while you've hidden the panel with its header button.

  [herdr-portrait](https://github.com/edcs/herdr-portrait) has a complete layout,
  `Portrait-Nearhost`, built this way.

## How it works

The mod reads `GET /v1/state` from Nearhost's control socket every two seconds while Herdr's
window is visible, and does nothing while it's hidden. When the state's `seq` moves on, it also
reads `GET /v1/status` for the waiting requests and the envelopes after the last one it has from
`GET /v1/events`, for the Recent list. Actions are the API's own `POST` routes, so they behave as
they do in the terminal interface and the web app.

The socket is `$XDG_CONFIG_HOME/nearhost/run/control.sock` when `XDG_CONFIG_HOME` is an absolute
path, and `~/.config/nearhost/run/control.sock` otherwise. A core started with `--config`
elsewhere isn't found.

Requests waiting for an answer aren't answered in the panel. Each kind has its own choices (a
project's name, "Always allow" and the like), and Nearhost's page already asks them properly, so
**Answer** opens it there.

### What the mod can do

Herdr asks you to know this before you add a mod. This one:

- **runs programs:** `curl` (to reach Nearhost's socket), `sh` (once, to read `XDG_CONFIG_HOME`),
  `nearhost -d` when you press Start Nearhost, and `open` or `xdg-open` to open links;
- **reaches only Nearhost's local control socket**, never the network;
- **reads no files** outside its own folder.

## Develop

`scripts/demo-core.py` is a stand-in Nearhost core with made-up servers, projects, a waiting
request and some history. It's how the screenshots were taken, and it lets you work on the mod
without touching your real setup:

```sh
scripts/demo-core.py .tmp/demo &
XDG_CONFIG_HOME="$PWD/.tmp/demo" ~/Applications/Herdr.app/Contents/MacOS/Herdr
```

Run `herdr-app check mods/nearhost` after every change. Herdr's guide to mods is
`~/.config/herdr-app/AGENTS.md`, and the API is described in
[`api/openapi.yaml`](https://github.com/nearhost/nearhost/blob/main/api/openapi.yaml) in the
Nearhost repository.

`RECIPE.md` describes the mod for [herdr.dev/mods](https://herdr.dev/mods), which lists repos with
the `herdr-mod` topic.

## Licence

MIT. The icons are drawn in the style of [Lucide](https://lucide.dev) (ISC).
