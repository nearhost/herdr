// Nearhost in Herdr: what Nearhost serves, which servers it reaches, what waits for an answer
// and what happened lately, with the everyday actions. It reads Nearhost's control API.
//
// props.part: "top" draws the header row (title, the local/remote switch, a menu and a hide
// button, beside the window buttons on macOS); "menu" is the header's menu, opened as a popup;
// anything else draws the panel. Opened as an overlay (the palette's Nearhost), it draws both,
// with a close button.
//
// The header row is another copy of this mod, so it can't reach the panel's cores. The panel
// tells it what to show through shared("nearhost.cores"), and the header (and its menu) ask the
// panel to act through "nearhost.top-<command>" (the overlay's own menu: "nearhost.overlay-…").
//
// The panel follows Herdr's own sidebar (mods/sheet-side): an 8px list inset plus 8px inside
// each row, so text starts 16px from the edge; 30px rows with a 7px radius, marks in a 12px column; 11.5px medium
// headings with a dim count; 6px status dots; detail text right-aligned in dim.
import { View, div, image, svg } from "gpui-kit";
import { Input, InputState, h_flex, v_flex } from "gpui-base";
import {
  checking, closeOverlay, exec, layout, nextCommand, notify, openOverlay, playSound, props, run, setShared,
  settings, shared, theme, window,
} from "herdr";
import { findSocket, localCore, problemText } from "./api.js";
import { chooseCore, deviceName, machineLabel, onNetworkPage, pairRequest, parsePairInput } from "./remote.js";
import { forget, loadSaved, withNearhostProgram } from "./saved.js";
import { pairWith, remoteCore } from "./transport.js";
import { forgetNotice, forgetPath, remoteFailure } from "./wire.js";
import { LOG_KEEP, TAIL_LINES, counts, filterLines, logLine, restarted } from "./log.js";
import { fileRows } from "./files.js";
import { hostnameCommand, openCommand } from "./platform.js";
import { summaryText } from "./text.js";

const ICON = (name) => `mods/nearhost/icons/${name}.svg`;
const SIDEBAR_ICON = "mods/workspace-chrome/sidebar.svg";
const SPINNER = "mods/workspace-chrome/spinner.svg";
const POLL_MS = 2000;
const LOG_FILTERS = [["all", "All"], ["problems", "Problems"], ["agents", "Agents"]];
const SHARED = "nearhost.cores";  // what the header shows: { local, remote, kind }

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
    this.part = p.part === "top" || p.part === "menu" ? p.part : "body";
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
    this.probing = false;   // the other core is being asked
    this.started = false;
    this.up = { local: null, remote: null };  // whether each core answered when last asked
    this.failure = null;    // the last failed GET /v1/state, for the remote core's views
    this.form = { open: false, busy: false, error: null, link: null };  // the connect form
    this.focusedField = null;
    this.hostname = "";
    this.told = null;       // what the header was last told, as JSON
    this.built = null;      // the rows of Files, and what they were built from
    if (this.part !== "body") return;
    this.addr = this.field("addr", "https://…/pair/…");
    this.code = this.field("code", "K7M2QX9P");
    this.name = this.field("name", deviceName(""));
    // A pasted pairing link fills the code; a bad address only says so on Pair.
    this.addr.on("change", () => {
      const parsed = parsePairInput(this.addr.value());
      if (parsed.code) this.code.set_value(parsed.code);
    });
    if (checking()) return;
    cx.spawn(async (cx) => {
      const [hostCmd, hostArgs] = hostnameCommand(window()?.platform);
      const r = await exec(hostCmd, hostArgs).catch(() => null);
      this.hostname = r?.code === 0 ? r.stdout.trim() : "";
      if (!this.name.value()) this.name.set_value(deviceName(this.hostname));
      cx.notify();
    });
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        this.onCommand(c, cx);
        cx.notify();
      }
    });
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
    if (!this.core) return;
    this.ticks += 1;
    // The other core is asked now and then too, so the header's switch shows once both answer.
    // It's asked on its own, so a core that doesn't answer never holds up this one.
    if (this.up[this.core.kind] === false || this.ticks % 3 === 0) this.probeOther(cx);
    if (this.polling) return;
    this.polling = true;
    const core = this.core;
    return cx.spawn(async (cx) => {
      try {
        await this.refresh();
      } finally {
        this.polling = false;
        this.publish();
        cx.notify();
      }
      // Gone down: ask the other core now rather than at the next tick. Switched while this
      // was asked: read the new core now.
      if (core === this.core && this.up[core.kind] === false) this.probeOther(cx);
      else if (core !== this.core) this.poll(cx);
    });
  }

  // Asks the core not shown whether it answers, and shows it when chooseCore says to.
  probeOther(cx) {
    const core = this.core;
    const other = core?.kind === "local" ? this.cores.remote : this.cores.local;
    if (this.probing || !other) return;
    this.probing = true;
    cx.spawn(async (cx) => {
      try {
        const r = await other.call("GET", "/v1/state", { timeout: 2 });
        // A pairing made or forgotten while this was asked: the answer is about a core that's gone.
        if (this.cores[other.kind] !== other) return;
        this.up[other.kind] = !r.down;
        // A pick() while this was asked wins, and the core shown isn't left before it answers.
        if (core !== this.core || this.up[core.kind] == null) return;
        const kind = chooseCore({
          localUp: Boolean(this.up.local), remote: Boolean(this.cores.remote),
          remoteUp: Boolean(this.up.remote), remembered: this.remembered(),
        });
        if (kind && kind !== core.kind) {
          this.setCore(other);
          this.poll(cx);
        }
      } finally {
        this.probing = false;
        this.publish();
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
    this.failure = null;
    this.started = false;
    // An action on the old core reports nothing through this one.
    this.busy = {};
  }

  // The user's choice of core, remembered across restarts. Without a cx the next tick polls.
  pick(kind, cx) {
    const core = this.cores[kind];
    if (!core) return;
    try { localStorage.setItem("nearhostCore", kind); } catch { /* not remembered */ }
    this.setCore(core);
    this.publish();
    if (cx) this.poll(cx);
  }

  // Tells the header row (another copy) what to show, when that changes. The overlay draws its
  // own header, so only the panel's copy tells.
  publish() {
    if (this.overlay || this.part !== "body" || checking()) return;
    const view = this.coresView();
    const json = JSON.stringify(view);
    if (json === this.told) return;
    this.told = json;
    setShared(SHARED, view);
  }

  coresView() {
    return { local: Boolean(this.up.local), remote: this.cores.remote?.label ?? null, kind: this.core?.kind ?? null };
  }

  // What the header shows: its own cores in the overlay, what the panel told it otherwise.
  headerView() {
    if (this.part === "body") return this.coresView();
    const v = shared(SHARED);
    return v && typeof v === "object" ? v : { local: false, remote: null, kind: null };
  }

  // The header's actions: done here in the overlay, asked of the panel's copy otherwise.
  headerCommand(name, cx) {
    if (this.part === "top") run(`nearhost.top-${name}`);
    else this.command(name, cx);
  }

  // Commands from the header row and the menus. Each copy takes only its own: the panel the
  // header row's ("top-…"), the overlay its menu's ("overlay-…"). "saved-from-…" says another
  // copy paired or forgot, so the saved pairing is read again.
  onCommand(c, cx) {
    if (typeof c !== "string") return;
    const mine = this.overlay ? "overlay" : "top";
    if (c.startsWith("saved-from-")) {
      if (c !== `saved-from-${mine}`) this.reloadSaved(cx);
    } else if (c.startsWith(`${mine}-`)) {
      this.command(c.slice(mine.length + 1), cx);
    }
  }

  command(name, cx) {
    if (name === "connect") this.openForm();
    else if (name === "forget") this.forgetRemote(cx);
    else if (name === "pick-local" || name === "pick-remote") this.pick(name.slice(5), cx);
    cx.notify();
  }

  savedChanged() {
    run(`nearhost.saved-from-${this.overlay ? "overlay" : "top"}`);
  }

  reloadSaved(cx) {
    cx.spawn(async (cx) => {
      const saved = await loadSaved();
      this.cores.remote = saved ? remoteCore(saved) : null;
      this.up.remote = null;
      if (this.core?.kind === "remote") this.setCore(this.cores.remote ?? this.cores.local);
      this.publish();
      this.poll(cx);
      cx.notify();
    });
  }

  async refresh() {
    const core = this.core;
    const state = await core.call("GET", "/v1/state");
    // A pick() while this was asked wins.
    if (core !== this.core) return;
    // A core that answers with a message (a revoked device, a certificate we don't trust) still
    // answers: only "down" counts as not up.
    this.up[core.kind] = !state.down;
    if (!state.ok) {
      this.down = Boolean(state.down);
      this.error = state.down ? null : problemText(state);
      this.failure = state;
      // The core that comes back is another one: its log starts again. A remote core we can't
      // read (revoked, or its certificate not trusted) shows its own view, so the same.
      const lost = state.down || (core.kind === "remote" && remoteFailure(state, window()?.platform, core.origin));
      if (lost) { this.status = this.state = this.page = null; this.seq = 0; this.log = []; }
      return;
    }
    this.failure = null;
    const wasDown = this.down || !this.state;
    this.down = false;
    this.error = null;
    const seq = state.body?.seq ?? 0;
    const again = restarted(this.state, state.body);
    const changed = wasDown || again || !this.state || seq !== this.state.seq;
    this.state = state.body;
    // A page that couldn't be read is asked for again, even when nothing else changed.
    if (!changed) {
      if (!this.page) await this.readPage(core);
      return;
    }

    const status = await core.call("GET", "/v1/status");
    if (core !== this.core) return;
    if (status.ok) this.status = status.body;

    // A core that restarted counts from 0 again, and its log starts again.
    if (again || seq < this.seq) { this.seq = 0; this.log = []; }
    const envs = await core.eventsAfter(this.seq);
    if (core !== this.core) return;
    // Envelopes without a time of their own are stamped when they arrive; the history read at
    // start has no such time, so it shows none.
    const now = this.started ? new Date().toISOString() : null;
    let stalePage = !this.page || again;
    for (const env of envs) {
      if (env.seq <= this.seq) continue;
      this.seq = env.seq;
      if (env.kind === "reset" || env.kind === "config") stalePage = true;
      if (env.kind === "approval" && this.started) this.announce(env);
      const line = logLine(env, now, core.label);
      if (line) this.log.unshift(line);
    }
    this.log.length = Math.min(this.log.length, LOG_KEEP);
    this.started = true;

    // Asked after the envelopes, as one of them can change it; the old address serves meanwhile.
    if (stalePage) await this.readPage(core);
  }

  // The page's address with its key. A remote core's page is its network address, in the status.
  async readPage(core) {
    if (core.kind === "remote") return;
    const page = await core.call("GET", "/v1/page");
    if (core === this.core) this.page = page.ok ? page.body?.url ?? null : null;
  }

  announce(env) {
    const a = (this.status?.approvals ?? []).find((x) => x.id === env.approval?.id);
    notify({ title: "Nearhost needs you", body: a?.summary ? summaryText(a.summary) : "A request is waiting for your answer.", level: "warning" });
    playSound("blocked");
  }

  // Runs one of Nearhost's actions and reads the state again once it answers.
  act(cx, key, method, path, body, timeout = 60) {
    if (this.busy[key]) return;
    this.busy[key] = true;
    cx.notify();
    const core = this.core;
    cx.spawn(async (cx) => {
      const r = await core.call(method, path, { body, timeout });
      if (core !== this.core) return;
      delete this.busy[key];
      if (!r.ok) notify({ title: "Nearhost", body: problemText(r), level: "error" });
      if (this.state) this.state.seq = -1;  // read everything again
      await this.refresh();
      cx.notify();
    });
  }

  // Opens one of the core's addresses, signed in when the core is on another machine.
  open(url) {
    const core = this.core;
    (async () => this.launch(await core.signIn(url), url))();
  }

  // Opens an address in the browser as it is. `shown` is what an error names: never a
  // signed-in link.
  launch(url, shown = url) {
    const [opener, args] = openCommand(window()?.platform, url);
    exec(opener, args).catch(() => notify({ title: "Nearhost", body: `Couldn't open ${shown}`, level: "error" }));
  }

  isRemote() {
    return this.core?.kind === "remote";
  }

  // The remote core's page, from its status: where the browser on this machine reaches it.
  networkUrl() {
    return this.status?.network?.url || null;
  }

  // ---------------------------------------------------------------- pairing

  field(id, placeholder) {
    const state = InputState.new({ placeholder });
    state.on("focus", (_e, cx) => { this.focusedField = id; cx.notify(); });
    state.on("blur", (_e, cx) => { if (this.focusedField === id) this.focusedField = null; cx.notify(); });
    state.on("submit", (_e, cx) => this.pair(cx));
    return state;
  }

  openForm(address) {
    this.form.open = true;
    this.form.error = this.form.link = null;
    if (address) {
      this.addr.set_value(address);
      this.code.set_value("");
    }
    this.addr.focus();
  }

  closeForm() {
    this.form.open = false;
    this.form.error = this.form.link = null;
  }

  pair(cx) {
    if (this.form.busy) return;
    const req = pairRequest({
      address: this.addr.value(), code: this.code.value(), name: this.name.value(), hostname: this.hostname,
    });
    this.form.error = req.error ?? null;
    this.form.link = null;
    if (req.error) { cx.notify(); return; }
    this.form.busy = true;
    cx.notify();
    cx.spawn(async (cx) => {
      const r = await pairWith(req.origin, req.code, req.name);
      this.form.busy = false;
      if (!r.ok) {
        this.form.error = r.message;
        this.form.link = r.link ?? null;
        cx.notify();
        return;
      }
      this.cores.remote = remoteCore(r.saved);
      this.up.remote = null;
      this.code.set_value("");
      this.closeForm();
      this.savedChanged();
      this.pick("remote", cx);
      cx.notify();
    });
  }

  // Removes this device from the remote core, then the pairing here, and shows the local core.
  // The pairing goes here even when the core can't be told; the notice says what's left to do.
  forgetRemote(cx) {
    const core = this.cores.remote;
    if (!core || this.busy.forget) return;
    this.busy.forget = true;
    cx.notify();
    cx.spawn(async (cx) => {
      const r = await core.call("DELETE", forgetPath(core.device ?? ""));
      try {
        await forget();
      } catch (e) {
        delete this.busy.forget;
        notify({ title: "Nearhost", body: `Couldn't remove the pairing: ${String(e?.message ?? e)}`, level: "error" });
        cx.notify();
        return;
      }
      const notice = forgetNotice(r, { device: core.device, machine: core.label });
      if (notice) notify({ title: "Nearhost", body: notice, level: "warning" });
      if (this.cores.remote === core) this.cores.remote = null;
      this.up.remote = null;
      this.savedChanged();
      this.pick("local", cx);
      cx.notify();
    });
  }

  startCore(cx) {
    if (this.busy.core) return;
    this.busy.core = true;
    cx.notify();
    cx.spawn(async (cx) => {
      const r = await withNearhostProgram((program) => exec(program, ["-d"], { timeout: 30000 }))
        .catch((e) => ({ code: -1, stderr: String(e) }));
      delete this.busy.core;
      if (r.code !== 0) notify({ title: "Nearhost didn't start", body: (r.stderr || r.stdout || "").trim().slice(0, 300), level: "error" });
      await this.refresh();
      cx.notify();
    });
  }

  // Runs nearhost with args in a new tab. tab.new can't say the program didn't start, so the
  // program is tried first (--version); when neither it nor the bare name starts here, the tab
  // gets the bare name, which the tab's shell may still find on its own PATH.
  // One at a time (busy.tab): a second click while the check runs would open a second tab.
  nearhostTab(cx, name, args) {
    if (this.busy.tab) return;
    this.busy.tab = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const program = await withNearhostProgram(async (program) => {
          await exec(program, ["--version"], { timeout: 10000 });
          return program;
        }).catch(() => "nearhost");
        await run("tab.new", { name, argv: [program, ...args] });
      } catch (e) {
        notify({ title: "Nearhost", body: `Couldn't open ${name}: ${String(e?.message ?? e)}`, level: "error" });
      } finally {
        delete this.busy.tab;
        cx.notify();
      }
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

  // A text button. Primary is Herdr's solid button; the other sits on `raised`. A busy one
  // shows a spinner.
  button(t, id, label, action, { primary = false, icon = null, busy = false } = {}) {
    return h_flex().id(id).h(26).px(10).gap(6).flex_none().items_center().justify_center().rounded(6)
      .text_size(12).font_medium()
      .bg(primary ? t.solid : t.raised).text_color(primary ? t.solid_foreground : t.foreground)
      .hover((s) => (primary ? s.opacity(0.9) : s.bg(t.selected)))
      .cursor_pointer().accessibility_label(label)
      .on_mouse_down("left", this.stop).on_click((_e, cx) => { cx.stop_propagation(); action(cx); })
      .when(busy, (el) => el.child(svg(SPINNER).size(12).spin(900)))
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
      .when(Boolean(onClick), (el) => el.cursor_pointer().on_click((_e, cx) => onClick(cx)))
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
    const view = this.headerView();
    const menu = this.iconButton(t, "nh-menu", ICON("ellipsis"), "More", () => this.openMenu(view), { size: 26 });
    // pt(11): the row's middle meets the tab labels', as in Herdr's sidebar.
    return h_flex().size_full().pt(this.overlay ? 0 : 11).pl(lights ? lightsX : 16).pr(8).gap(8).items_center()
      .child(image(ICON("logo")).size(16).rounded(4).flex_none())
      .child(div().flex_1().min_w(0).truncate().text_size(13).font_medium().text_color(t.foreground).child("Nearhost"))
      .when(Boolean(view.remote && view.local), (el) => el.child(this.coreSwitch(t, view)))
      .child(h_flex().flex_none().gap(2).child(menu).child(button));
  }

  // This computer or the paired one, when both are there to pick from.
  coreSwitch(t, view) {
    const options = [["local", machineLabel(window()?.platform)], ["remote", view.remote]];
    return h_flex().flex_none().h(24).p(2).gap(2).rounded(7).bg(t.raised)
      .children(options.map(([kind, label]) => {
        const on = view.kind === kind;
        return h_flex().id(`nh-sw-${kind}`).h_full().px(7).items_center().rounded(5)
          .text_size(11.5).font_medium()
          .when(on, (el) => el.bg(t.selected)).text_color(on ? t.foreground : t.dim)
          .hover((s) => s.text_color(t.foreground))
          .cursor_pointer().accessibility_label(`Show Nearhost on ${label}`)
          .on_mouse_down("left", this.stop)
          .on_click((_e, cx) => { cx.stop_propagation(); if (!on) this.headerCommand(`pick-${kind}`, cx); })
          .child(div().max_w(90).truncate().child(label));
      }));
  }

  // The header's menu: a popup copy of this mod (part "menu") that sends the choice back.
  openMenu(view) {
    const items = [["Connect to another machine…", "connect", "link"]];
    if (view.kind === "remote" && view.remote) items.push([`Forget ${view.remote}`, "forget", "unplug"]);
    openOverlay({
      mod: "nearhost", kind: "popup", width: 250, height: 10 + 31 * items.length,
      props: { part: "menu", from: this.part === "top" ? "top" : "overlay", items },
    });
  }

  menu(t) {
    const p = props() ?? {};
    const items = Array.isArray(p.items) ? p.items : [];
    return v_flex().id("nh-menu-list").w_full().p(5).bg(t.popover).text_size(12.8)
      .children(items.map(([label, command, icon], i) => h_flex().id(`nh-mi-${i}`).h(31).px(8).gap(9)
        .rounded(7).items_center().text_color(t.foreground).hover((s) => s.bg(t.hover)).cursor_pointer()
        .on_click(() => {
          closeOverlay(p.overlay);
          run(`nearhost.${p.from === "overlay" ? "overlay" : "top"}-${command}`);
        })
        .child(svg(ICON(icon)).size(14).flex_none().text_color(t.muted))
        .child(div().flex_1().min_w(0).truncate().child(label))));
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
        .child(div().text_size(12.5).line_height("18px").text_color(t.foreground).child(`${summaryText(a.summary)}.`))
        .when(Boolean(a.url), (el) => el.child(h_flex()
          .child(this.button(t, `nh-ap-go-${i}`, "Answer", () => this.open(this.answerUrl(a.url)), { primary: true, icon: "external-link" }))))));
  }

  // An approval's address on this machine: a remote core's network page, same path and query.
  answerUrl(url) {
    const net = this.isRemote() && this.networkUrl();
    if (!net) return url;
    try { return onNetworkPage(net, url); } catch { return url; }
  }

  notRunning(t) {
    return this.card(t).mt(4)
      .child(h_flex().gap(8).items_center().text_size(13).font_medium().text_color(t.foreground)
        .child(this.dot(t.dim)).child("Nearhost isn't running"))
      .child(div().text_size(12).line_height("18px").text_color(t.muted)
        .child("Start it in the background, or open its terminal interface in a new tab."))
      .child(h_flex().gap(8)
        .child(this.button(t, "nh-start", this.busy.core ? "Starting…" : "Start Nearhost", (cx) => this.startCore(cx), { primary: true }))
        .child(this.button(t, "nh-start-ui", "Open in a tab", (cx) => this.nearhostTab(cx, "nearhost", []), { busy: Boolean(this.busy.tab) })))
      .child(div().h(1).bg(t.border))
      .child(this.connectForm(t, { cancel: false }));
  }

  // Pairs this device with a networked core: the link `nearhost pair` prints (or the address
  // and the code), and the name the core lists it by.
  connectForm(t, { cancel = true } = {}) {
    const input = (label, id, state) => v_flex().gap(4)
      .child(div().text_size(11.5).text_color(t.dim).child(label))
      .child(Input.new(state).h(28).px(8).items_center().rounded(6).border_1()
        .border_color(this.focusedField === id ? t.accent : t.input).bg(t.background)
        .text_size(12.5).text_color(t.foreground));
    const busy = this.form.busy;
    return v_flex().gap(10)
      .child(div().text_size(13).font_medium().text_color(t.foreground).child("Connect to Nearhost on another machine"))
      .child(div().text_size(12).line_height("18px").text_color(t.muted)
        .child("Run nearhost pair on that machine and paste the link it prints."))
      .child(input("Pairing link or address", "addr", this.addr))
      .child(input("Code", "code", this.code))
      .child(input("Name for this device", "name", this.name))
      .child(h_flex().gap(8)
        .child(this.button(t, "nh-pair", busy ? "Pairing…" : "Pair", (cx) => this.pair(cx), { primary: true, busy }))
        .when(cancel, (el) => el.child(this.button(t, "nh-pair-cancel", "Cancel", (cx) => { this.closeForm(); cx.notify(); }))))
      .when(Boolean(this.form.error), (el) => el.child(div().text_size(12).line_height("18px")
        .text_color(t.blocked).child(this.form.error)))
      .when(Boolean(this.form.link), (el) => el.child(h_flex()
        .child(this.button(t, "nh-pair-tls-docs", "How to trust it", () => this.launch(this.form.link), { icon: "external-link" }))));
  }

  // A remote core that can't be read: can't be reached, not trusted, or this device removed.
  remoteProblem(t, f) {
    return this.card(t).mt(4)
      .child(h_flex().gap(8).items_center().text_size(13).font_medium().text_color(t.foreground)
        .child(this.dot(f.kind === "down" ? t.dim : t.blocked))
        .child(div().flex_1().min_w(0).line_height("18px").child(f.title)))
      .when(f.kind === "down", (el) => el.child(div().text_size(12).line_height("18px").text_color(t.muted)
        .child(bare(f.detail))))
      .when(f.kind === "tls", (el) => el.child(h_flex()
        .child(this.button(t, "nh-tls-docs", "How to trust it", () => this.launch(f.link), { icon: "external-link" }))))
      .when(f.kind === "revoked", (el) => el.child(h_flex()
        .child(this.button(t, "nh-pair-again", "Pair again", (cx) => { this.openForm(this.core.origin); cx.notify(); }, { primary: true }))));
  }

  overview(t) {
    const s = this.state, info = s.info ?? {};
    const remote = this.isRemote();
    const page = remote ? this.networkUrl() : this.page ?? this.status?.page;
    // `nearhost update` in a tab runs here, so it's offered for the local core only.
    const update = remote ? null : this.status?.update;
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
        tail: bare(remote ? page : this.status?.page || page), tailColor: t.accent,
        tooltip: "Open Nearhost's page", onClick: () => this.open(page),
      }));
    }
    rows.push(update
      ? this.row(t, "nh-update", {
        mark: svg(ICON("arrow-up-circle")).size(12).flex_none().text_color(t.accent),
        name: `Version ${info.version ?? "?"}`, tail: `${update} available`, tailColor: t.accent,
        tooltip: "Run nearhost update in a new tab",
        onClick: (cx) => this.nearhostTab(cx, "nearhost update", ["update"]),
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
        name: local ? this.core.label : name,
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
      const found = urls.find((c) => c.name === name);
      const url = this.isRemote() ? found?.network_url || "" : found?.url || (p.Alias ? `https://${p.Alias}` : "");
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

  // The rows of Files, built again when the state or the core's label is another one: a hover draws
  // the panel too.
  fileRows() {
    const state = this.state, label = this.core?.label;
    if (this.built?.state !== state || this.built.label !== label) this.built = { state, label, rows: fileRows(state, label) };
    return this.built.rows;
  }

  files(t) {
    const files = this.fileRows();
    if (files.length === 0) return null;
    // A remote core would open it on its own machine: open its page here instead.
    const net = this.isRemote() ? this.networkUrl() : null;
    const open = (f, cx) => {
      if (!this.isRemote()) this.act(cx, f.key, "POST", f.open.path);
      else if (net) this.open(net + f.page);
    };
    const rows = files.map((f) => h_flex().id(`nh-${f.key}`).px(8).py(7).gap(8).items_start().rounded(7).flex_none()
      .hover((s) => s.bg(t.hover)).cursor_pointer().tooltip("Open in the browser")
      .on_click((_e, cx) => open(f, cx))
      .child(div().pt(3).child(this.slot(svg(ICON(f.icon)).size(12).text_color(t.dim))))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(div().truncate().text_size(13).text_color(t.foreground).child(f.title))
        .child(div().truncate().text_size(11.5).text_color(t.dim).child(f.detail))));
    return v_flex().flex_none().child(this.heading(t, "Files", files.length)).child(this.list(rows));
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
    // The local "isn't running" card has the form already; anywhere else it opens from the menu.
    const localDown = this.down && !this.isRemote();
    const form = this.form.open && !localDown ? this.card(t).mt(4).child(this.connectForm(t)) : null;
    const withForm = (el) => el.when(Boolean(form), (e) => e.child(form));
    if (!this.core || (!this.state && !this.down && !this.error)) {
      return withForm(v_flex().size_full()).child(v_flex().flex_1().items_center().justify_center()
        .text_size(12).text_color(t.dim).child("Connecting to Nearhost…"));
    }
    if (localDown) return v_flex().size_full().child(this.notRunning(t));
    const failure = this.isRemote() && this.failure ? remoteFailure(this.failure, window()?.platform, this.core.origin) : null;
    if (failure) return v_flex().size_full().child(this.remoteProblem(t, failure)).when(Boolean(form), (e) => e.child(form));
    const error = this.error
      ? div().mx(8).mt(4).px(12).py(10).rounded(9).bg(t.surface).text_size(12).line_height("18px").text_color(t.blocked).child(this.error)
      : null;
    if (!this.state) return withForm(v_flex().size_full()).when(Boolean(error), (el) => el.child(error));
    const files = this.files(t);
    const lists = withForm(v_flex().id("nh-scroll").flex_1().min_h(0).pb(12).overflow_y_scrollbar().mode("hover"))
      .when(Boolean(error), (el) => el.child(error))
      .when(Boolean(this.waiting(t)), (el) => el.child(this.waiting(t)))
      .child(this.overview(t))
      .child(this.servers(t))
      .child(this.projects(t))
      .when(Boolean(files), (el) => el.child(files));
    return v_flex().size_full().min_h(0).child(lists).child(this.logDock(t));
  }

  render() {
    const t = theme();
    if (this.part === "top") return this.header(t);
    if (this.part === "menu") return this.menu(t);
    if (this.overlay) {
      return v_flex().size_full().bg(t.chrome)
        .child(div().h(44).flex_none().child(this.header(t)))
        .child(div().flex_1().min_h(0).child(this.body(t)));
    }
    return v_flex().size_full().min_h(0).child(this.body(t));
  }
}
