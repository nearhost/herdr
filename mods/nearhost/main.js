// Nearhost in Herdr: what Nearhost serves, which servers it reaches, what waits for an answer
// and what happened lately, with the everyday actions. It reads Nearhost's control API.
//
// props.part: "top" draws the header row (title and a hide button, beside the window buttons on
// macOS); anything else draws the panel. Opened as an overlay (the palette's Nearhost), it draws
// both, with a close button.
import { View, div, image, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { checking, closeOverlay, exec, layout, notify, playSound, props, run, theme, window } from "herdr";
import { call, eventsAfter, findSocket, problemText } from "./api.js";

const ICON = (name) => `mods/nearhost/icons/${name}.svg`;
const POLL_MS = 2000;
const LOG_KEEP = 60;
const REQUESTERS = { "claude-code": "Claude Code", codex: "Codex", opencode: "opencode", cursor: "Cursor" };

const hms = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toTimeString().slice(0, 8);
};
const ago = (iso) => {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
};
const basename = (p) => p.split("/").filter(Boolean).pop() ?? p;
const who = (r) => REQUESTERS[r] ?? r;

// A log line from one envelope, or null for those the log leaves out.
function logLine(env) {
  switch (env.kind) {
    case "event": {
      const e = env.event;
      const name = e.Project || e.Server || "nearhost";
      // Server events often start with the server's name, which the log already shows.
      const text = e.Message.startsWith(`${name}: `) ? e.Message.slice(name.length + 2) : e.Message;
      return { seq: env.seq, time: e.Time, who: name, text, level: e.Report?.level };
    }
    case "shown":
      return { seq: env.seq, time: null, who: env.shown.origin, text: `${who(env.shown.requester)} opened ${env.shown.doc}` };
    case "opened": {
      const p = env.opened;
      return { seq: env.seq, time: p.Opened, who: p.Origin, text: `${who(p.Requester)} opened ${p.Label || `port ${p.Remote}`} on :${p.Local}` };
    }
    case "approval":
      return { seq: env.seq, time: null, who: "nearhost", text: "A request waits for your answer", level: "warning" };
    default:
      return null;
  }
}

export default class Nearhost extends View {
  init(_props, cx) {
    const p = props() ?? {};
    this.part = p.part === "top" ? "top" : "body";
    this.overlay = p.overlay ?? null;
    this.status = null;     // GET /v1/status
    this.state = null;      // GET /v1/state
    this.page = null;       // the page's address with its key
    this.down = false;      // nothing answers on the socket
    this.error = null;
    this.seq = 0;           // the last envelope read into the log
    this.log = [];
    this.busy = {};         // actions under way, by key
    this.hover = null;
    this.polling = false;
    this.started = false;
    if (this.part === "top" || checking()) return;
    cx.spawn(async (cx) => {
      this.socket = await findSocket();
      await this.poll(cx);
    });
    cx.timer.every(POLL_MS, (cx) => {
      // Nothing to show while the window can't be seen: look again once it can.
      if (window() && !window().visible) return;
      this.poll(cx);
    });
  }

  poll(cx) {
    if (this.polling || !this.socket) return;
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

  async refresh() {
    const state = await call(this.socket, "GET", "/v1/state");
    if (!state.ok) {
      this.down = Boolean(state.down);
      this.error = state.down ? null : problemText(state);
      if (state.down) { this.status = this.state = this.page = null; }
      return;
    }
    const wasDown = this.down || !this.state;
    this.down = false;
    this.error = null;
    const seq = state.body?.seq ?? 0;
    const changed = wasDown || !this.state || seq !== this.state.seq;
    this.state = state.body;
    if (!changed) return;

    const [status, page] = await Promise.all([
      call(this.socket, "GET", "/v1/status"),
      this.page ? null : call(this.socket, "GET", "/v1/page"),
    ]);
    if (status.ok) this.status = status.body;
    if (page?.ok) this.page = page.body?.url ?? page.body?.URL ?? null;

    // A core that restarted counts from 0 again.
    if (seq < this.seq) { this.seq = 0; this.log = []; }
    const envs = await eventsAfter(this.socket, this.seq);
    for (const env of envs) {
      if (env.seq <= this.seq) continue;
      this.seq = env.seq;
      if (env.kind === "reset" || env.kind === "config") this.page = null;
      if (env.kind === "approval" && this.started) this.announce(env);
      const line = logLine(env);
      if (line) this.log.unshift(line);
    }
    this.log.length = Math.min(this.log.length, LOG_KEEP);
    this.started = true;
  }

  announce(env) {
    const a = (this.status?.approvals ?? []).find((x) => x.id === env.approval?.id);
    notify({ title: "Nearhost needs you", body: a?.summary ?? "A request waits for your answer.", level: "warning" });
    playSound("blocked");
  }

  // Runs one of Nearhost's actions and reads the state again once it answers.
  act(cx, key, method, path, body, timeout = 60) {
    if (this.busy[key]) return;
    this.busy[key] = true;
    cx.notify();
    cx.spawn(async (cx) => {
      const r = await call(this.socket, method, path, { body, timeout });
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

  // ---------------------------------------------------------------- pieces

  stop = (_e, cx) => cx.stop_propagation();

  iconButton(t, id, icon, label, action, { busy = false, tint } = {}) {
    return h_flex().id(id).size(24).flex_none().items_center().justify_center().rounded(6)
      .text_color(tint ?? t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground))
      .cursor_pointer().tooltip(label).accessibility_label(label)
      .on_mouse_down("left", this.stop)
      .on_click((_e, cx) => { cx.stop_propagation(); action(cx); })
      .child(busy ? svg("mods/workspace-chrome/spinner.svg").size(13).spin(900) : svg(ICON(icon)).size(14));
  }

  dot(color, pulse = false) {
    const d = div().size(7).flex_none().rounded_full().bg(color);
    return pulse ? d.loop("opacity", { from: 0.35, to: 1, period: 1200 }) : d;
  }

  heading(t, title, extra) {
    return h_flex().h(28).mt(10).px(12).items_center().justify_between()
      .text_size(11.5).font_medium().text_color(t.dim)
      .child(title).when(Boolean(extra), (el) => el.child(extra));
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

  // A row with actions that show on hover.
  row(t, id, content, actions) {
    const shown = this.hover === id;
    return h_flex().id(id).min_h(30).px(8).mx(4).gap(8).items_center().rounded(7)
      .hover((s) => s.bg(t.hover))
      .on_hover((h, cx) => { const next = h ? id : this.hover === id ? null : this.hover; if (next !== this.hover) { this.hover = next; cx.notify(); } })
      .child(h_flex().flex_1().min_w(0).gap(8).items_center().children(content))
      .when(actions.length > 0, (el) => el.child(h_flex().flex_none().gap(2).opacity(shown ? 1 : 0).children(actions)));
  }

  // ---------------------------------------------------------------- sections

  header(t) {
    const w = window();
    const lights = w?.platform === "macos" && w?.titlebar === "none" && !w?.fullscreen && !this.overlay;
    const lightsX = (layout()?.traffic_lights?.[0] ?? 12) + 64;
    const hide = this.overlay
      ? this.iconButton(t, "nh-close", "x", "Close", () => closeOverlay(this.overlay))
      : this.iconButton(t, "nh-hide", "panel-left-close", "Hide Nearhost", () => run("layout.hide", { id: "sidebar" }));
    return h_flex().size_full().pt(this.overlay ? 0 : 11).pl(lights ? lightsX : 12).pr(8).gap(8).items_center()
      .child(image(ICON("logo")).size(16).rounded(4).flex_none())
      .child(div().flex_1().min_w(0).truncate().text_size(13).font_medium().text_color(t.foreground).child("Nearhost"))
      .child(hide);
  }

  notRunning(t) {
    return v_flex().m(12).p(14).gap(10).rounded(10).bg(t.surface).border(1).border_color(t.border)
      .child(h_flex().gap(8).items_center().text_size(13).font_medium().text_color(t.foreground)
        .child(this.dot(t.dim)).child("Nearhost isn't running"))
      .child(div().text_size(12).line_height("18px").text_color(t.muted)
        .child("Start it in the background, or run nearhost in a terminal to use its interface."))
      .child(h_flex().gap(8)
        .child(this.button(t, "nh-start", "power", this.busy.core ? "Starting…" : "Start Nearhost", (cx) => this.startCore(cx), true))
        .child(this.button(t, "nh-start-ui", "monitor", "Open in a tab", () => run("tab.new", { name: "nearhost", argv: ["nearhost"] }))));
  }

  button(t, id, icon, label, action, primary = false) {
    return h_flex().id(id).h(28).px(10).gap(6).items_center().rounded(7).text_size(12.5)
      .bg(primary ? t.solid : t.raised).text_color(primary ? t.solid_foreground : t.foreground)
      .hover((s) => s.opacity(0.88)).cursor_pointer()
      .on_mouse_down("left", this.stop).on_click((_e, cx) => { cx.stop_propagation(); action(cx); })
      .child(svg(ICON(icon)).size(13)).child(label);
  }

  banners(t) {
    const out = [];
    const approvals = this.status?.approvals ?? [];
    if (approvals.length > 0) {
      out.push(v_flex().mx(8).mt(8).p(10).gap(6).rounded(9).bg(t.surface).border(1).border_color(t.blocked)
        .child(h_flex().gap(7).items_center().text_size(12).font_medium().text_color(t.blocked)
          .child(svg(ICON("bell")).size(13)).child(approvals.length === 1 ? "1 request waits for you" : `${approvals.length} requests wait for you`))
        .children(approvals.map((a, i) => h_flex().id(`nh-ap-${i}`).gap(8).items_start()
          .child(div().flex_1().min_w(0).text_size(12.5).line_height("18px").text_color(t.foreground).child(`${a.summary}.`))
          .when(Boolean(a.url), (el) => el.child(this.button(t, `nh-ap-go-${i}`, "external-link", "Answer", () => this.open(a.url), true))))));
    }
    const update = this.status?.update;
    if (update) {
      out.push(h_flex().id("nh-update").mx(8).mt(8).px(10).h(30).gap(7).items_center().rounded(8).bg(t.surface)
        .text_size(12).text_color(t.muted).hover((s) => s.text_color(t.foreground)).cursor_pointer()
        .tooltip("Run nearhost update in a new tab")
        .on_click(() => run("tab.new", { name: "nearhost update", argv: ["nearhost", "update"] }))
        .child(svg(ICON("arrow-up-circle")).size(13).text_color(t.accent))
        .child(div().flex_1().min_w(0).truncate().child(`Nearhost ${update} is available`))
        .child(div().text_color(t.accent).child("Update")));
    }
    if (this.error) {
      out.push(div().mx(8).mt(8).p(10).rounded(8).bg(t.surface).text_size(12).text_color(t.blocked).child(this.error));
    }
    return out;
  }

  overview(t) {
    const s = this.state, info = s.info ?? {};
    const kv = (k, v) => h_flex().min_h(24).px(12).gap(10).items_center().text_size(12.5)
      .child(div().w(64).flex_none().text_color(t.dim).child(k))
      .child(h_flex().flex_1().min_w(0).gap(6).items_center().text_color(t.foreground).children(v));
    const page = this.page ?? this.status?.page;
    return v_flex().mt(6)
      .child(kv("proxy", [this.dot(t.ansi2), div().truncate().child(`https :${s.httpsPort} · http :${s.httpPort}`)]))
      .when(Boolean(page), (el) => el.child(kv("page", [
        div().id("nh-page").min_w(0).truncate().text_color(t.accent).cursor_pointer()
          .hover((h) => h.text_color(t.foreground)).tooltip("Open Nearhost's page")
          .on_click(() => this.open(page)).child((this.status?.page || page).replace(/^https?:\/\//, "")),
      ])))
      .child(kv("hosts", [this.dot(s.noHosts ? t.dim : t.ansi2), div().truncate().child(s.noHosts ? "not managed" : "managed")]))
      .child(kv("core", [div().truncate().text_color(t.muted).child(`${info.version ?? "?"} · ${info.startedBy ?? "?"} · ${ago(info.started)}`)]));
  }

  servers(t, cx) {
    const servers = Object.entries(this.state.servers ?? {}).sort(([a], [b]) => (a === "local" ? -1 : b === "local" ? 1 : a.localeCompare(b)));
    const rows = servers.map(([name, sv]) => {
      const st = sv.status ?? sv.health?.Status ?? "disconnected";
      const ok = st === "connected";
      const local = name === "local";
      const busy = this.busy[`sv-${name}`];
      const path = (verb) => `/v1/servers/${encodeURIComponent(name)}/${verb}`;
      const actions = local ? [] : ok
        ? [this.iconButton(t, `nh-sv-re-${name}`, "rotate-cw", "Reconnect", (cx) => this.act(cx, `sv-${name}`, "POST", path("reconnect")), { busy }),
           this.iconButton(t, `nh-sv-off-${name}`, "unplug", "Disconnect", (cx) => this.act(cx, `sv-${name}`, "POST", path("disconnect")))]
        : [this.iconButton(t, `nh-sv-on-${name}`, "plug", "Connect", (cx) => this.act(cx, `sv-${name}`, "POST", path("connect")), { busy })];
      const detail = ok ? "" : sv.message || st;
      return this.row(t, `nh-sv-${name}`, [
        this.dot(this.stateColor(t, st), st === "connecting" || st === "reconnecting"),
        svg(ICON(local ? "monitor" : "server")).size(13).flex_none().text_color(t.dim),
        div().flex_none().text_size(13).text_color(t.foreground).child(local ? "this computer" : name),
        div().flex_1().min_w(0).truncate().text_size(12).text_color(st === "auth failed" ? t.blocked : t.dim).child(detail),
      ], actions);
    });
    return v_flex().child(this.heading(t, "Servers")).children(rows);
  }

  projects(t) {
    const projects = Object.entries(this.state.projects ?? {}).sort(([a], [b]) => a.localeCompare(b));
    const config = this.status?.projects ?? [];
    const rows = projects.map(([name, p]) => {
      const st = p.State ?? "stopped";
      const url = config.find((c) => c.name === name)?.url || (p.Alias ? `https://${p.Alias}` : "");
      const up = st === "running" || st === "starting" || st === "degraded";
      const busy = this.busy[`pj-${name}`];
      const path = (verb) => `/v1/projects/${encodeURIComponent(name)}/${verb}`;
      const actions = [
        up ? this.iconButton(t, `nh-pj-stop-${name}`, "square", "Stop", (cx) => this.act(cx, `pj-${name}`, "POST", path("stop")), { busy })
           : this.iconButton(t, `nh-pj-start-${name}`, "play", "Start", (cx) => this.act(cx, `pj-${name}`, "POST", path("start"), undefined, 120), { busy }),
      ];
      if (url && st === "running") actions.unshift(this.iconButton(t, `nh-pj-open-${name}`, "external-link", `Open ${url}`, () => this.open(url)));
      const message = p.Waiting || p.Notice || p.Message;
      return v_flex()
        .child(this.row(t, `nh-pj-${name}`, [
          this.dot(this.stateColor(t, st), st === "starting"),
          div().flex_none().text_size(13).text_color(t.foreground).child(name),
          div().id(`nh-pj-url-${name}`).flex_1().min_w(0).truncate().text_size(12)
            .text_color(st === "running" ? t.accent : t.dim)
            .when(Boolean(url) && st === "running", (el) => el.cursor_pointer().hover((h) => h.text_color(t.foreground))
              .on_mouse_down("left", this.stop).on_click(() => this.open(url)))
            .child(url.replace(/^https?:\/\//, "") || st),
        ], actions))
        .when(Boolean(message) && st !== "running", (el) => el.child(div().pl(35).pr(12).pb(4).text_size(11.5)
          .line_height("16px").text_color(st === "error" ? t.blocked : t.dim).child(message)));
    });
    const empty = projects.length === 0
      ? [div().px(12).py(4).text_size(12).text_color(t.dim).child("No projects yet. Run nearhost add . in a project folder.")]
      : [];
    return v_flex().child(this.heading(t, "Projects")).children(rows).children(empty);
  }

  documents(t) {
    const trees = (this.state.documents ?? []).filter((d) => !d.Hidden);
    if (trees.length === 0) return null;
    const rows = trees.map((d) => {
      const latest = [...(d.Docs ?? [])].sort((a, b) => (a.Opened < b.Opened ? 1 : -1));
      const doc = latest[0];
      return this.row(t, `nh-doc-${d.ID}`, [
        svg(ICON("file-text")).size(13).flex_none().text_color(t.dim),
        v_flex().flex_1().min_w(0)
          .child(div().truncate().text_size(12.5).text_color(t.foreground).child(doc ? basename(doc.Path) : basename(d.Root)))
          .child(div().truncate().text_size(11.5).text_color(t.dim)
            .child(`${who(d.Requester)} · ${d.Server} · ${basename(d.Root)}${latest.length > 1 ? ` · ${latest.length} docs` : ""}`)),
      ], [this.iconButton(t, `nh-doc-open-${d.ID}`, "external-link", "Open in the browser",
        (cx) => this.act(cx, `doc-${d.ID}`, "POST", `/v1/documents/${encodeURIComponent(d.ID)}/open`))]);
    });
    return v_flex().child(this.heading(t, "Documents")).children(rows);
  }

  recent(t) {
    const rows = this.log.slice(0, 40).map((l) => h_flex().px(12).min_h(20).gap(8).items_start().text_size(11.5).line_height("17px")
      .child(div().w(52).flex_none().text_color(t.dim).child(l.time ? hms(l.time) : ""))
      .child(div().w(64).flex_none().truncate().text_color(t.muted).child(l.who))
      .child(div().flex_1().min_w(0).text_color(l.level === "error" ? t.blocked : l.level === "warning" ? t.working : t.foreground).child(l.text)));
    return v_flex().pb(10).child(this.heading(t, "Recent"))
      .children(rows.length ? rows : [div().px(12).text_size(12).text_color(t.dim).child("Nothing yet.")]);
  }

  body(t, cx) {
    if (!this.socket || (!this.state && !this.down && !this.error)) {
      return v_flex().size_full().items_center().justify_center().text_size(12).text_color(t.dim).child("Connecting to Nearhost…");
    }
    if (this.down) return v_flex().size_full().child(this.notRunning(t));
    if (!this.state) return v_flex().size_full().children(this.banners(t));
    return v_flex().id("nh-scroll").size_full().min_h(0).overflow_y_scrollbar().mode("hover")
      .children(this.banners(t))
      .child(this.overview(t))
      .child(this.servers(t, cx))
      .child(this.projects(t))
      .when(Boolean(this.documents(t)), (el) => el.child(this.documents(t)))
      .child(this.recent(t));
  }

  render(cx) {
    const t = theme();
    if (this.part === "top") return this.header(t);
    if (this.overlay) {
      return v_flex().size_full().bg(t.chrome)
        .child(div().h(40).flex_none().child(this.header(t)))
        .child(div().flex_1().min_h(0).child(this.body(t, cx)));
    }
    return v_flex().size_full().min_h(0).child(this.body(t, cx));
  }
}
