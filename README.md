<a href="https://nearhost.dev"><img src="https://raw.githubusercontent.com/nearhost/.github/main/assets/header.png" alt="Nearhost. Run it anywhere. Open it here."></a>

# Nearhost for Herdr

A panel for the [Herdr](https://herdr.dev) desktop app that shows what [Nearhost](https://nearhost.dev)
is doing, beside your terminals and agents. You can see which projects are up at their `.test`
address, which servers are connected, what your coding agents are waiting for you to answer and
what just happened, and you can start, stop, reconnect and open things from the panel.

<p align="center">
  <img src="screenshots/portrait-dark.png" width="760" alt="Herdr with the Nearhost panel on the left: a request waiting for an answer, the proxy, servers, projects, files, and the log docked at the bottom">
</p>

<p align="center">
  <a href="https://github.com/nearhost/herdr/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/nearhost/herdr/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/nearhost/herdr/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/nearhost/herdr?color=FF70C8"></a>
  <img alt="Herdr 0.1.19 or later" src="https://img.shields.io/badge/herdr-0.1.19%2B-3b82f6">
  <img alt="macOS, Linux and Windows" src="https://img.shields.io/badge/platform-macOS%20%7C%20Linux%20%7C%20Windows-555">
  <img alt="MIT licence" src="https://img.shields.io/badge/licence-MIT-2ea44f">
</p>

## Install

With [Nearhost](https://nearhost.dev) 0.18.0 or later and Herdr installed:

```sh
nearhost herdr install
```

That puts the panel into Herdr's mods folder, and Herdr loads it straight away. The panel comes
inside Nearhost, so there's nothing to download, and it always matches the Nearhost it talks to.
When `nearhost update` brings a newer panel, Nearhost updates the installed one the next time it
starts.

`nearhost herdr status` says which version is installed, and `nearhost herdr uninstall` removes
it. If you've changed the panel's files yourself, Nearhost leaves them alone and says so; add
`--force` to replace them.

The panel is also listed at [herdr.dev/mods](https://herdr.dev/mods), where Herdr's agent can copy
it in for you, but a copy made that way doesn't update.

## Show it

The panel doesn't add itself to your layout, so the first time you have a choice:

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

## What it shows

| | |
| --- | --- |
| **Requests waiting for you** | When an agent asks Nearhost for a passthrough, to show a document or media, or for a new project, a card at the top says what it asks, and **Answer** opens Nearhost's page to reply. Herdr also shows a notification and plays its attention sound. |
| **The core** | The proxy's ports, the page's address (click to open it already signed in), whether Nearhost manages `/etc/hosts`, and which version runs and since when. When a newer release is out, the version row says so, and clicking it runs `nearhost update` in a new tab. |
| **Servers** | Each server with its connection state. Hover a row to reconnect, connect or disconnect it. A server that isn't connected says why. |
| **Projects** | Each project with its state and `.test` address. Click the address to open it, or hover the row to start or stop the project. A project in trouble shows Nearhost's message under it. |
| **Files** | What agents have shown you through Nearhost, newest first: folders of documents, and collections of images, videos and sounds with how many files each has. Each row says which agent showed it and on which server. Click a row to open it in the browser. |
| **Log** | Docked at the bottom like a terminal: the five newest events, one per line, with warnings and errors in colour and counted in its header. Click the header to open it to half the panel, where lines wrap and you can show only problems or only what agents did. |

When Nearhost isn't running, the panel says so and offers **Start Nearhost** (`nearhost -d`)
or **Open in a tab** (the terminal interface).

<p align="center">
  <img src="screenshots/panel-dark.png" width="300" alt="The Nearhost panel in a dark theme">
  &nbsp;&nbsp;
  <img src="screenshots/panel-light.png" width="300" alt="The Nearhost panel in a light theme">
</p>

## A core on another machine

The panel can show a Nearhost core on a different machine, such as a server you reach over your
network. Nearhost 0.19 or later has to run there (an older core gives "Nearhost on <host> needs
version 0.19 or later.").

1. On the other machine,
   [turn on networked mode](https://nearhost.dev/docs/other-devices/turn-it-on/).
2. Run `nearhost pair` there. It prints a link.
3. In the panel, open the **⋯** menu and choose **Connect to another machine…**. If Nearhost isn't
   running here, the same form sits under "Nearhost isn't running". Paste the link and the code
   fills in. Keep the suggested name ("Herdr on <short host name>") or change it, then press
   **Pair**.

With a local core and a paired one, the header shows **This Mac** (**This computer** on Linux and
Windows) and the other machine's name, and the panel remembers your choice. If the core you chose
doesn't answer, the panel uses the other. Opening a project, the page or something in Files from the remote
view signs your browser in as the same device with a one-time link, so you don't pair twice.

**What the panel keeps.** `~/.config/herdr-app/data/nearhost/remote.json` (under
`$HERDR_APP_HOME` when that's set) holds the core's address,
this device's name, the machine's name and the token. `auth.header`, beside it, holds the same token
for curl. On macOS and Linux both files are readable only by you (0600), in a folder only you can
open (0700). On Windows the panel sets no permissions: the files inherit your user folder's access
list, which only you, administrators and SYSTEM can read. Up to 0.2.0 the panel kept them in
`~/.config/herdr-app` even with `HERDR_APP_HOME` set, so if you paired under it then, pair again.
The token goes to curl from that file, never as
an argument, and the panel never shows or logs it.

**Certificates.** The panel trusts what the system trusts. A core that makes its own certificates
(`certificates: ca`, the default) needs its CA trusted on this machine first. Until then the panel
says "This Mac doesn't trust Nearhost's certificate yet." (**This computer** on Linux and Windows)
and links to
[how to trust it](https://nearhost.dev/docs/other-devices/certificates/).

**Removed or forgotten.** If you remove the device on the other machine, the panel says "This Mac
was removed from Nearhost on <machine>." (**This computer** on Linux and Windows) with **Pair
again**. To leave on purpose, choose
**Forget <machine>** in the **⋯** menu, which offers it while that machine's view is shown. It
removes the device on that core and the saved files here, and the panel switches to this computer's
core. If the core can't be reached, the panel tells you to run `nearhost devices revoke "<name>"`
on it.

## Requirements

- **Nearhost** 0.18.0 or later, running on the same computer as Herdr, as `nearhost -d`, the login
  service or the terminal interface. The panel talks to the core you'd reach with
  `nearhost status`. To show a core on another machine, that one needs 0.19 or later.
- **Herdr** 0.1.19 or later (the desktop app, `herdr-app`).
- **macOS, Linux or Windows 11** with `curl`. The panel reaches Nearhost's control API on its Unix
  socket through `curl`, because Herdr mods can't open sockets themselves. For a paired core it
  uses `curl` over HTTPS. Windows ships `curl.exe`, so there's nothing to install.
- **On Windows**, Herdr 0.1.21 or later (the version tested) and Nearhost 0.21.0 or later. That
  release records its path for the panel and lifts its Windows gate. If the recorded program is
  gone, the panel runs `nearhost` from `PATH` instead.

## How it works

The panel reads `GET /v1/state` from Nearhost's control socket every two seconds while Herdr's
window is visible, and does nothing while it's hidden. When the state's `seq` moves on, it also
reads `GET /v1/status` for the waiting requests, and the events after the last one it has from
`GET /v1/events` for the log. Actions are the API's own `POST` routes, so they behave as they do
in the terminal interface and the web app.

With a paired remote core, the same reads and actions go over HTTPS to its network API, with the
device's token as a bearer header.

The socket is `$XDG_CONFIG_HOME/nearhost/run/control.sock` when `XDG_CONFIG_HOME` is an absolute
path, and `~/.config/nearhost/run/control.sock` otherwise. On Windows the second is
`%APPDATA%\nearhost\run\control.sock`. A core started with `--config` elsewhere isn't found.

Requests waiting for an answer aren't answered in the panel yet. Each kind has its own choices (a
project's name, "Always allow" and the like), and Nearhost's page already asks them properly, so
**Answer** opens it there.

### What the panel can do

Herdr asks you to know this before you add a mod. This one:

- **runs programs:** `curl` (to reach Nearhost), `hostname` (for this machine's name), `sh` (once,
  to read `XDG_CONFIG_HOME`; on Windows `cmd`, once, to read it and `%APPDATA%`), `nearhost -d` when you
  press Start Nearhost, `nearhost update` when you click the version row (with `nearhost --version`
  first, to check it starts, for this and Open in a tab), and `open`, `xdg-open`
  or `rundll32` (on Windows) to open links, and on Windows `cmd /c del` to remove the saved files
  when you forget a machine;
- **reaches the network only for the Nearhost core you paired with**, over HTTPS, and otherwise
  only Nearhost's local control socket;
- **stores that core's token** in a file only you can read (on Windows, one that your profile's
  access list limits to you, administrators and SYSTEM), and reads no other
  files outside its own folder.

## Develop

The panel is the folder `mods/nearhost`: plain JavaScript for Herdr's mod runtime, with the parts
Node can test kept apart from the view: the log in `log.js`, the Files list in `files.js`, how an
agent's words are made safe to show in `text.js`, and the remote core's logic and wire format in
`remote.js` and `wire.js`. The repository is also the Go module
`github.com/nearhost/herdr`, which embeds that folder for `nearhost herdr install`.

```sh
node --test test/          # the parts kept apart from the view
go test -p 4 ./...         # the Go module: every tracked file of the panel is embedded
herdr-app check mods/nearhost
```

`scripts/demo-core.py` is a stand-in Nearhost core with made-up servers, projects, a waiting
request and some history. The screenshots were taken with it, and it lets you work on the panel
without touching your real setup:

```sh
./install.sh              # link this clone into Herdr's mods folder
scripts/demo-core.py .tmp/demo &
XDG_CONFIG_HOME="$PWD/.tmp/demo" ~/Applications/Herdr.app/Contents/MacOS/Herdr
```

`install.sh` links the clone, so Herdr reloads the panel as you save. `nearhost herdr install`
sees the link and leaves it alone; remove the link to go back to the panel Nearhost ships.
`install.sh` is a POSIX script, so it won't run on Windows; there, use `nearhost herdr install`.

Herdr's guide to mods is `~/.config/herdr-app/AGENTS.md`, and the API the panel reads is described
in [`api/openapi.yaml`](https://github.com/nearhost/nearhost/blob/main/api/openapi.yaml) in the
Nearhost repository. `RECIPE.md` describes the panel for [herdr.dev/mods](https://herdr.dev/mods),
which lists repos with the `herdr-mod` topic.

### Releases

Pull requests are squash-merged with [conventional commit](https://www.conventionalcommits.org)
titles. release-please keeps a release PR open on `main`; merging it tags `vX.Y.Z`, which is both
the GitHub release and the Go module version. A change reaches people in three steps: a release
here, then the Dependabot bump in `nearhost/nearhost` (retitled `feat:` or `fix:` when people will
notice), then a Nearhost release.

## Licence

MIT. The icons are drawn in the style of [Lucide](https://lucide.dev) (ISC).
