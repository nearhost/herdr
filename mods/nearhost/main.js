// Nearhost in Herdr: what Nearhost serves, which servers it reaches, what waits for an answer
// and what happened lately, with the everyday actions. It reads Nearhost's control API.
//
// props.part: "top" draws the header row (title and a hide button, beside the window buttons on
// macOS); anything else draws the panel. Opened as an overlay (the palette's Nearhost), it draws
// both, with a close button.
//
// The panel follows Herdr's own sidebar (mods/sheet-side): an 8px list inset plus 8px inside
// each row, so text starts 16px from the edge; 30px rows with a 7px radius, marks in a 12px column; 11.5px medium
// headings with a dim count; 6px status dots; detail text right-aligned in dim.
import { View, div, image, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { checking, closeOverlay, exec, layout, notify, playSound, props, run, settings, theme, window } from "herdr";
import { findSocket, localCore, problemText } from "./api.js";
import { chooseCore } from "./remote.js";
import { loadSaved } from "./saved.js";
import { remoteCore } from "./transport.js";
import { LOG_KEEP, TAIL_LINES, counts, filterLines, logLine, restarted, who } from "./log.js";

const ICON = (name) => `mods/nearhost/icons/${name}.svg`;
const SIDEBAR_ICON = "mods/workspace-chrome/sidebar.svg";
const SPINNER = "mods/workspace-chrome/spinner.svg";
const POLL_MS = 2000;
const LOG_FILTERS = [["all", "All"], ["problems", "Problems"], ["agents", "Agents"]];

const hms = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toTimeString().slice(0, 5);
};
const ago = (iso) => {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
};
const basename = (p) => p.split("/").filter(Boolean).pop() ?? p;
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const bare = (url) => url.replace(/^https?:\/\//, "").replace(/\/$/, "");

// Whether a #rrggbb color is light (relative luminance over 0.5); anything else counts as dark.
function isLight(c) {
  if (!/^#[0-9a-f]{6}/i.test(c ?? "")) return false;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.5;
}

// Blends two #rrggbb colors, as Herdr's tab bar does; anything else falls back to `a`.
function mix(a, b, weight) {
  if (!/^#[0-9a-f]{6}/i.test(a ?? "") || !/^#[0-9a-f]{6}/i.test(b ?? "")) return a;
  return "#" + [1, 3, 5].map((i) => {
    const x = parseInt(a.slice(i, i + 2), 16), y = parseInt(b.slice(i, i + 2), 16);
    return Math.round(x + (y - x) * weight).toString(16).padStart(2, "0");
  }).join("");
}

export default class Nearhost extends View {
  init(_props, cx) {
    const p = props() ?? {};
    this.part = p.part === "top" ? "top" : "body";
    this.overlay = p.overlay ?? null;
    this.status = null;     // GET /v1/status
    this.state = null;      // GET /v1/state
    this.page = null;       // the page's address with its key
    this.core = null;      // the core in use: this.cores.local or this.cores.remote
    this.cores = { local: null, remote: null };
    this.ticks = 0;
    this.down = false;      // nothing answers on the core
    this.error = null;
    this.seq = 0;           // the last envelope read into the log
    this.log = [];
    this.logOpen = false;   // the log's drawer
    this.logFilter = "all";
    this.busy = {};         // actions under way, by key
    this.hover = null;
    this.polling = false;
    this.started = false;
    if (this.part === "top" || checking()) return;
    cx.spawn(async (cx) => {
      this.cores.local = localCore(await findSocket());
      const saved = await loadSaved();
      if (saved) this.cores.remote = remoteCore(saved);
      const kind = this.remembered();
      this.core = this.cores[kind] ?? this.cores.local;
      await this.poll(cx);
    });
    cx.timer.every(POLL_MS, (cx) => {
      // Nothing to show while the window can't be seen: look again once it can.
      if (window() && !window().visible) return;
      this.poll(cx);
    });
  }

  // ---------------------------------------------------------------- data

  poll(cx) {
    if (this.polling || !this.core) return;
    this.polling = true;
    return cx.spawn(async (cx) => {
      try {
        await this.refresh();
      } finally {
        this.polling = false;
        cx.notify();
      }
    });
  }

  // The core the user last chose, if any: "local", "remote" or null.
  remembered() {
    try {
      const v = localStorage.getItem("nearhostCore");
      return v === "local" || v === "remote" ? v : null;
    } catch { return null; }
  }

  // Shows another core, as a restart does: everything read from the old one goes.
  setCore(core) {
    this.core = core;
    this.status = this.state = this.page = null;
    this.seq = 0;
    this.log = [];
    this.down = false;
    this.error = null;
    this.started = false;
  }

  // The user's choice of core, remembered across restarts. Without a cx the next tick polls.
  pick(kind, cx) {
    const core = this.cores[kind];
    if (!core) return;
    try { localStorage.setItem("nearhostCore", kind); } catch { /* not remembered */ }
    this.setCore(core);
    if (cx) this.poll(cx);
  }

  async refresh() {
    let core = this.core;
    let state = await core.call("GET", "/v1/state");
    // A core that answers with a message (a revoked device, a certificate we don't trust) still
    // answers: only "down" counts as not up.
    const other = core.kind === "local" ? this.cores.remote : this.cores.local;
    const remembered = this.remembered();
    this.ticks += 1;
    if (other && (state.down || (remembered ?? "local") !== core.kind && this.ticks % 3 === 0)) {
      const otherState = await other.call("GET", "/v1/state");
      const up = (r) => !r.down;
      const local = core.kind === "local" ? state : otherState;
      const remote = core.kind === "remote" ? state : otherState;
      const kind = chooseCore({ localUp: up(local), remote: Boolean(this.cores.remote), remoteUp: up(remote), remembered });
      if (kind && kind !== core.kind) {
        this.setCore(other);
        core = other;
        state = otherState;
      }
    }
    if (core !== this.core) return;
    if (!state.ok) {
      this.down = Boolean(state.down);
      this.error = state.down ? null : problemText(state);
      // The core that comes back is another one: its log starts again.
      if (state.down) { this.status = this.state = this.page = null; this.seq = 0; this.log = []; }
      return;
    }
    const wasDown = this.down || !this.state;
    this.down = false;
    this.error = null;
    const seq = state.body?.seq ?? 0;
    const again = restarted(this.state, state.body);
    const changed = wasDown || again || !this.state || seq !== this.state.seq;
    this.state = state.body;
    if (!changed) return;

    const [status, page] = await Promise.all([
      core.call("GET", "/v1/status"),
      this.page ? null : core.call("GET", "/v1/page"),
    ]);
    if (core !== this.core) return;
    if (status.ok) this.status = status.body;
    if (page?.ok) this.page = page.body?.url ?? null;

    // A core that restarted counts from 0 again, and its log starts again.
    if (again || seq < this.seq) { this.seq = 0; this.log = []; }
    const envs = await core.eventsAfter(this.seq);
    if (core !== this.core) return;
    // Envelopes without a time of their own are stamped when they arrive; the history read at
    // start has no such time, so it shows none.
    const now = this.started ? new Date().toISOString() : null;
    for (const env of envs) {
      if (env.seq <= this.seq) continue;
      this.seq = env.seq;
      if (env.kind === "reset" || env.kind === "config") this.page = null;
      if (env.kind === "approval" && this.started) this.announce(env);
      const line = logLine(env, now);
      if (line) this.log.unshift(line);
    }
    this.log.length = Math.min(this.log.length, LOG_KEEP);
    this.started = true;
  }

  announce(env) {
    const a = (this.status?.approvals ?? []).find((x) => x.id === env.approval?.id);
    notify({ title: "Nearhost needs you", body: a?.summary ?? "A request is waiting for your answer.", level: "warning" });
    playSound("blocked");
  }

  // Runs one of Nearhost's actions and reads the state again once it answers.
  act(cx, key, method, path, body, timeout = 60) {
    if (this.busy[key]) return;
    this.busy[key] = true;
    cx.notify();
    cx.spawn(async (cx) => {
      const r = await this.core.call(method, path, { body, timeout });
      delete this.busy[key];
      if (!r.ok) notify({ title: "Nearhost", body: problemText(r), level: "error" });
      if (this.state) this.state.seq = -1;  // read everything again
      await this.refresh();
      cx.notify();
    });
  }

  open(url) {
    const opener = window()?.platform === "macos" ? "open" : "xdg-open";
    exec(opener, [url]).catch(() => notify({ title: "Nearhost", body: `Couldn't open ${url}`, level: "error" }));
  }

  startCore(cx) {
    if (this.busy.core) return;
    this.busy.core = true;
    cx.notify();
    cx.spawn(async (cx) => {
      const r = await exec("nearhost", ["-d"], { timeout: 30000 }).catch((e) => ({ code: -1, stderr: String(e) }));
      delete this.busy.core;
      if (r.code !== 0) notify({ title: "Nearhost didn't start", body: (r.stderr || r.stdout || "").trim().slice(0, 300), level: "error" });
      await this.refresh();
      cx.notify();
    });
  }

  // ---------------------------------------------------------------- building blocks

  stop = (_e, cx) => cx.stop_propagation();

  setHover(id, on, cx) {
    const next = on ? id : this.hover === id ? null : this.hover;
    if (next !== this.hover) { this.hover = next; cx.notify(); }
  }

  // Herdr's square icon button: 26px, 7px radius, dim until hovered.
  iconButton(t, id, icon, label, action, { busy = false, size = 24 } = {}) {
    return h_flex().id(id).size(size).flex_none().items_center().justify_center().rounded(size === 26 ? 7 : 6)
      .text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground))
      .cursor_pointer().tooltip(label).accessibility_label(label)
      .on_mouse_down("left", this.stop)
      .on_click((_e, cx) => { cx.stop_propagation(); action(cx); })
      .child(busy ? svg(SPINNER).size(13).spin(900) : svg(icon).size(size === 26 ? 15 : 14));
  }

  // A text button. Primary is Herdr's solid button; the other sits on `raised`.
  button(t, id, label, action, { primary = false, icon = null } = {}) {
    return h_flex().id(id).h(26).px(10).gap(6).flex_none().items_center().justify_center().rounded(6)
      .text_size(12).font_medium()
      .bg(primary ? t.solid : t.raised).text_color(primary ? t.solid_foreground : t.foreground)
      .hover((s) => (primary ? s.opacity(0.9) : s.bg(t.selected)))
      .cursor_pointer().accessibility_label(label)
      .on_mouse_down("left", this.stop).on_click((_e, cx) => { cx.stop_propagation(); action(cx); })
      .child(label)
      .when(Boolean(icon), (el) => el.child(svg(ICON(icon)).size(12).opacity(0.7)));
  }

  dot(color, pulse = false) {
    const d = div().size(6).flex_none().rounded(3).bg(color);
    return pulse ? d.loop("opacity", { from: 0.35, to: 1, period: 1200 }) : d;
  }

  // "Projects 5 · 1 failing", as Herdr heads its Agents list.
  heading(t, title, count, note, noteColor) {
    return h_flex().h(28).mt(10).flex_none().mx(8).px(8).gap(6).items_center()
      .text_size(11.5).font_medium().text_color(t.dim)
      .child(title)
      .when(count !== undefined, (el) => el.child(div().opacity(0.8).child(String(count))))
      .when(Boolean(note), (el) => el.child(div().text_color(noteColor ?? t.dim).child(note)));
  }

  stateColor(t, state) {
    switch (state) {
      case "running": case "connected": return t.ansi2;
      case "starting": case "connecting": case "reconnecting": return t.working;
      case "degraded": return t.ansi3;
      case "error": case "auth failed": return t.blocked;
      default: return t.dim;
    }
  }

  // One list row: a mark, a name, and detail on the right that gives way to actions on hover.
  row(t, id, { mark, name, tail, tailColor, tooltip, onClick, actions = [], below = null }) {
    const hovered = this.hover === id;
    const showActions = actions.length > 0 && hovered;
    const line = h_flex().h(30).gap(8).items_center()
      .child(this.slot(mark))
      .child(div().flex_shrink(1).min_w(0).truncate().text_size(13).text_color(t.foreground).child(name))
      .child(div().flex_1().min_w(4))
      .when(!showActions && Boolean(tail), (el) => el.child(div().flex_shrink(1).min_w(0).truncate()
        .text_size(11.5).text_color(tailColor ?? t.dim).child(tail)))
      .when(showActions, (el) => el.child(h_flex().flex_none().gap(2).children(actions)));
    return v_flex().id(id).px(8).rounded(7).flex_none()
      .hover((s) => s.bg(t.hover))
      .on_hover((h, cx) => this.setHover(id, h, cx))
      .when(Boolean(tooltip), (el) => el.tooltip(tooltip))
      .when(Boolean(onClick), (el) => el.cursor_pointer().on_click(() => onClick()))
      .child(line)
      .when(Boolean(below), (el) => el.child(below));
  }

  // Dots and icons share one 12px column, so every name starts at the same place.
  slot(mark) {
    return h_flex().w(12).flex_none().items_center().justify_center().child(mark);
  }

  list(rows) {
    return v_flex().px(8).flex_none().children(rows);
  }

  // A card in the list's inset: requests that wait, and the not-running notice.
  card(t, tone) {
    const urgent = tone === "urgent";
    return v_flex().mx(8).p(12).gap(10).rounded(9).flex_none()
      .bg(urgent ? mix(t.chrome, t.blocked, 0.08) : t.surface)
      .border(1).border_color(urgent ? mix(t.chrome, t.blocked, 0.4) : t.border);
  }

  // ---------------------------------------------------------------- sections

  header(t) {
    const w = window();
    const lights = w?.platform === "macos" && w?.titlebar === "none" && !w?.fullscreen && !this.overlay;
    const lightsX = (layout()?.traffic_lights?.[0] ?? 12) + 64;
    const button = this.overlay
      ? this.iconButton(t, "nh-close", ICON("x"), "Close", () => closeOverlay(this.overlay), { size: 26 })
      : this.iconButton(t, "nh-hide", SIDEBAR_ICON, "Hide Nearhost", () => run("layout.hide", { id: "sidebar" }), { size: 26 });
    // pt(11): the row's middle meets the tab labels', as in Herdr's sidebar.
    return h_flex().size_full().pt(this.overlay ? 0 : 11).pl(lights ? lightsX : 16).pr(8).gap(8).items_center()
      .child(image(ICON("logo")).size(16).rounded(4).flex_none())
      .child(div().flex_1().min_w(0).truncate().text_size(13).font_medium().text_color(t.foreground).child("Nearhost"))
      .child(button);
  }

  waiting(t) {
    const approvals = this.status?.approvals ?? [];
    if (approvals.length === 0) return null;
    const title = approvals.length === 1 ? "Waiting for you" : `${approvals.length} waiting for you`;
    return this.card(t, "urgent").mt(4)
      .child(h_flex().gap(7).items_center().text_size(11.5).font_medium().text_color(t.blocked)
        .child(svg(ICON("bell")).size(13)).child(title))
      .children(approvals.map((a, i) => v_flex().id(`nh-ap-${i}`).gap(10)
        .when(i > 0, (el) => el.pt(10).border_t(1).border_color(mix(t.chrome, t.blocked, 0.2)))
        .child(div().text_size(12.5).line_height("18px").text_color(t.foreground).child(`${a.summary}.`))
        .when(Boolean(a.url), (el) => el.child(h_flex()
          .child(this.button(t, `nh-ap-go-${i}`, "Answer", () => this.open(a.url), { primary: true, icon: "external-link" }))))));
  }

  notRunning(t) {
    return this.card(t).mt(4)
      .child(h_flex().gap(8).items_center().text_size(13).font_medium().text_color(t.foreground)
        .child(this.dot(t.dim)).child("Nearhost isn't running"))
      .child(div().text_size(12).line_height("18px").text_color(t.muted)
        .child("Start it in the background, or open its terminal interface in a new tab."))
      .child(h_flex().gap(8)
        .child(this.button(t, "nh-start", this.busy.core ? "Starting…" : "Start Nearhost", (cx) => this.startCore(cx), { primary: true }))
        .child(this.button(t, "nh-start-ui", "Open in a tab", () => run("tab.new", { name: "nearhost", argv: ["nearhost"] }))));
  }

  overview(t) {
    const s = this.state, info = s.info ?? {};
    const page = this.page ?? this.status?.page;
    const update = this.status?.update;
    const rows = [
      this.row(t, "nh-proxy", {
        mark: this.dot(t.ansi2), name: "Proxy", tail: `https :${s.httpsPort}  http :${s.httpPort}`,
      }),
      this.row(t, "nh-hosts", {
        mark: this.dot(s.noHosts ? t.dim : t.ansi2), name: "Hosts file",
        tail: s.noHosts ? "not managed" : "managed",
      }),
    ];
    if (page) {
      rows.push(this.row(t, "nh-page", {
        mark: svg(ICON("globe")).size(12).flex_none().text_color(t.dim), name: "Page",
        tail: bare(this.status?.page || page), tailColor: t.accent,
        tooltip: "Open Nearhost's page", onClick: () => this.open(page),
      }));
    }
    rows.push(update
      ? this.row(t, "nh-update", {
        mark: svg(ICON("arrow-up-circle")).size(12).flex_none().text_color(t.accent),
        name: `Version ${info.version ?? "?"}`, tail: `${update} available`, tailColor: t.accent,
        tooltip: "Run nearhost update in a new tab",
        onClick: () => run("tab.new", { name: "nearhost update", argv: ["nearhost", "update"] }),
      })
      : this.row(t, "nh-version", {
        mark: div(), name: `Version ${info.version ?? "?"}`,
        tail: info.started ? `up ${ago(info.started)}` : "",
      }));
    return v_flex().flex_none().child(this.heading(t, "Nearhost")).child(this.list(rows));
  }

  servers(t) {
    const servers = Object.entries(this.state.servers ?? {})
      .sort(([a], [b]) => (a === "local" ? -1 : b === "local" ? 1 : a.localeCompare(b)));
    const offline = servers.filter(([, sv]) => (sv.status ?? sv.health?.Status) !== "connected").length;
    const rows = servers.map(([name, sv]) => {
      const st = sv.status ?? sv.health?.Status ?? "disconnected";
      const ok = st === "connected";
      const local = name === "local";
      const busy = this.busy[`sv-${name}`];
      const path = (verb) => `/v1/servers/${encodeURIComponent(name)}/${verb}`;
      const actions = local ? [] : ok
        ? [this.iconButton(t, `nh-sv-re-${name}`, ICON("rotate-cw"), "Reconnect", (cx) => this.act(cx, `sv-${name}`, "POST", path("reconnect")), { busy }),
           this.iconButton(t, `nh-sv-off-${name}`, ICON("unplug"), "Disconnect", (cx) => this.act(cx, `sv-${name}`, "POST", path("disconnect")))]
        : [this.iconButton(t, `nh-sv-on-${name}`, ICON("plug"), "Connect", (cx) => this.act(cx, `sv-${name}`, "POST", path("connect")), { busy })];
      return this.row(t, `nh-sv-${name}`, {
        mark: this.dot(this.stateColor(t, st), st === "connecting" || st === "reconnecting"),
        name: local ? "This computer" : name,
        tail: ok ? "" : st, tailColor: st === "auth failed" ? t.blocked : t.dim,
        tooltip: ok ? null : sv.message || null,
        actions,
      });
    });
    return v_flex().flex_none()
      .child(this.heading(t, "Servers", servers.length, offline ? `${offline} offline` : null, t.working))
      .child(this.list(rows));
  }

  projects(t) {
    const projects = Object.entries(this.state.projects ?? {}).sort(([a], [b]) => a.localeCompare(b));
    const urls = this.status?.projects ?? [];
    const failing = projects.filter(([, p]) => p.State === "error").length;
    const rows = projects.map(([name, p]) => {
      const st = p.State ?? "stopped";
      const url = urls.find((c) => c.name === name)?.url || (p.Alias ? `https://${p.Alias}` : "");
      const running = st === "running";
      const up = running || st === "starting" || st === "degraded";
      const busy = this.busy[`pj-${name}`];
      const path = (verb) => `/v1/projects/${encodeURIComponent(name)}/${verb}`;
      const actions = [];
      if (url && running) actions.push(this.iconButton(t, `nh-pj-open-${name}`, ICON("external-link"), `Open ${bare(url)}`, () => this.open(url)));
      actions.push(up
        ? this.iconButton(t, `nh-pj-stop-${name}`, ICON("square"), "Stop", (cx) => this.act(cx, `pj-${name}`, "POST", path("stop")), { busy })
        : this.iconButton(t, `nh-pj-start-${name}`, ICON("play"), "Start", (cx) => this.act(cx, `pj-${name}`, "POST", path("start"), undefined, 120), { busy }));
      const message = !running && (p.Waiting || p.Notice || p.Message);
      return this.row(t, `nh-pj-${name}`, {
        mark: this.dot(this.stateColor(t, st), st === "starting"),
        name,
        tail: url ? bare(url) : st,
        tailColor: running ? t.muted : t.dim,
        tooltip: running && url ? `Open ${url}` : null,
        onClick: running && url ? () => this.open(url) : null,
        actions,
        // Lined up under the name: the 12px mark column and the 8px gap.
        below: message ? div().pl(20).pb(8).mt(-4).text_size(11.5).line_height("16px")
          .text_color(st === "error" ? t.blocked : t.dim).child(message) : null,
      });
    });
    const body = projects.length > 0 ? this.list(rows)
      : div().mx(8).px(8).py(4).text_size(12).line_height("18px").text_color(t.dim)
        .child("No projects yet. Run nearhost add . in a project's folder.");
    return v_flex().flex_none()
      .child(this.heading(t, "Projects", projects.length, failing ? `${failing} failing` : null, t.blocked))
      .child(body);
  }

  documents(t) {
    const trees = (this.state.documents ?? []).filter((d) => !d.Hidden);
    if (trees.length === 0) return null;
    const rows = trees.map((d) => {
      const docs = [...(d.Docs ?? [])].sort((a, b) => (a.Opened < b.Opened ? 1 : -1));
      const latest = docs[0];
      const id = `nh-doc-${d.ID}`;
      return h_flex().id(id).px(8).py(7).gap(8).items_start().rounded(7).flex_none()
        .hover((s) => s.bg(t.hover)).cursor_pointer().tooltip("Open in the browser")
        .on_click((_e, cx) => this.act(cx, `doc-${d.ID}`, "POST", `/v1/documents/${encodeURIComponent(d.ID)}/open`))
        .child(div().pt(3).child(this.slot(svg(ICON("file-text")).size(12).text_color(t.dim))))
        .child(v_flex().flex_1().min_w(0).gap(2)
          .child(div().truncate().text_size(13).text_color(t.foreground).child(latest ? basename(latest.Path) : basename(d.Root)))
          .child(div().truncate().text_size(11.5).text_color(t.dim)
            .child(`${who(d.Requester)} on ${d.Server}${docs.length > 1 ? `, ${docs.length} documents` : ""}`)));
    });
    return v_flex().flex_none().child(this.heading(t, "Documents", trees.length)).child(this.list(rows));
  }

  // The log, docked at the bottom like a terminal: the newest lines, one event each, cut at the
  // edge; its header opens a drawer where lines wrap and a filter picks problems or agents.
  logDock(t) {
    const open = this.logOpen;
    const { warnings, errors } = counts(this.log);
    const mono = (typeof settings()?.font === "string" && settings().font) || "JetBrains Mono";
    const shown = open ? filterLines(this.log, this.logFilter) : this.log.slice(0, TAIL_LINES);
    const toggle = (_e, cx) => { this.logOpen = !open; cx.notify(); };
    const header = h_flex().id("nh-log-head").h(30).flex_none().pl(16).pr(12).gap(8).items_center()
      .text_size(11.5).font_medium().text_color(t.dim).cursor_pointer()
      .tooltip(open ? "Close the log" : "Open the log").accessibility_label(open ? "Close the log" : "Open the log")
      .on_click(toggle)
      .child("Log")
      .when(warnings > 0, (el) => el.child(div().text_color(t.working).child(plural(warnings, "warning"))))
      .when(errors > 0, (el) => el.child(div().text_color(t.blocked).child(plural(errors, "error"))))
      .child(div().flex_1())
      .child(svg(ICON(open ? "chevron-down" : "chevron-up")).size(12).flex_none());
    const filters = h_flex().flex_none().pl(16).pr(12).pb(6).gap(4)
      .children(LOG_FILTERS.map(([id, label]) => {
        const on = this.logFilter === id;
        return div().id(`nh-log-f-${id}`).px(8).py(2).rounded(5).text_size(11).cursor_pointer()
          .when(on, (el) => el.bg(t.raised)).text_color(on ? t.foreground : t.dim)
          .hover((s) => s.text_color(t.foreground)).accessibility_label(`Show ${label.toLowerCase()}`)
          .on_click((_e, cx) => { this.logFilter = id; cx.notify(); })
          .child(label);
      }));
    const lines = shown.map((l, i) => {
      const color = l.level === "error" ? t.blocked : l.level === "warning" ? t.working : null;
      const time = l.time ? hms(l.time) : "";
      return h_flex().id(`nh-log-${i}`).gap(8).items_start().flex_none().font_family(mono)
        .tooltip([time, l.who, l.text].filter(Boolean).join("  "))
        .child(div().w(34).flex_none().text_color(t.dim).child(time))
        .child(div().w(62).flex_none().overflow_hidden().whitespace_nowrap().text_ellipsis().text_color(color ?? t.dim).child(l.who))
        .child(open
          ? div().flex_1().min_w(0).whitespace_normal().text_color(color ?? t.foreground).child(l.text)
          : div().flex_1().min_w(0).overflow_hidden().whitespace_nowrap().text_ellipsis().text_color(color ?? t.foreground).child(l.text));
    });
    const body = lines.length > 0
      ? v_flex().gap(0).children(lines)
      : div().text_size(12).text_color(t.dim).child(open && this.log.length > 0 ? "Nothing matches this filter." : "Nothing has happened yet.");
    const rows = v_flex().id("nh-log-lines").pl(16).pr(12).pb(10).text_size(11).line_height("17px")
      .when(open, (el) => el.flex_1().min_h(0).overflow_y_scrollbar())
      .when(!open, (el) => el.h(TAIL_LINES * 17 + 10).overflow_hidden())
      .child(body);
    // A shade darker than the lists, like a terminal: a deep one on dark themes, a faint one on
    // light themes, where a deep one reads as a grey slab.
    const dock = mix(t.chrome, "#000000", isLight(t.chrome) ? 0.035 : 0.25);
    return v_flex().flex_none().bg(dock).border_t(1).border_color(t.border)
      .when(open, (el) => el.h_1_2())
      .child(header)
      .when(open, (el) => el.child(filters))
      .child(rows);
  }

  body(t) {
    if (!this.core || (!this.state && !this.down && !this.error)) {
      return v_flex().size_full().items_center().justify_center().text_size(12).text_color(t.dim).child("Connecting to Nearhost…");
    }
    if (this.down) return v_flex().size_full().child(this.notRunning(t));
    const error = this.error
      ? div().mx(8).mt(4).px(12).py(10).rounded(9).bg(t.surface).text_size(12).line_height("18px").text_color(t.blocked).child(this.error)
      : null;
    if (!this.state) return v_flex().size_full().when(Boolean(error), (el) => el.child(error));
    const docs = this.documents(t);
    const lists = v_flex().id("nh-scroll").flex_1().min_h(0).pb(12).overflow_y_scrollbar().mode("hover")
      .when(Boolean(error), (el) => el.child(error))
      .when(Boolean(this.waiting(t)), (el) => el.child(this.waiting(t)))
      .child(this.overview(t))
      .child(this.servers(t))
      .child(this.projects(t))
      .when(Boolean(docs), (el) => el.child(docs));
    return v_flex().size_full().min_h(0).child(lists).child(this.logDock(t));
  }

  render() {
    const t = theme();
    if (this.part === "top") return this.header(t);
    if (this.overlay) {
      return v_flex().size_full().bg(t.chrome)
        .child(div().h(44).flex_none().child(this.header(t)))
        .child(div().flex_1().min_h(0).child(this.body(t)));
    }
    return v_flex().size_full().min_h(0).child(this.body(t));
  }
}
