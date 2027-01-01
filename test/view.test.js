import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { SUMMARY_MAX } from "../mods/nearhost/text.js";

// The view itself, with Herdr's modules replaced by stand-ins. An element keeps what it was given, so
// a test can read its text and click it. `did` has what the view asked Herdr for.
const stub = (code) => ({ url: `data:text/javascript,${encodeURIComponent(code)}`, shortCircuit: true });
const names = (list) => list.map((n) => `export const ${n} = () => ({});`).join("\n");
const elements = (list) => `const element = () => {
  const given = [];
  const el = new Proxy({}, { get: (_, name) => name === "given" ? given : (...args) => {
    if (name === "when") { if (args[0]) args[1](el); } else given.push([name, args]);
    return el;
  } });
  return el;
};
${list.map((n) => `export const ${n} = element;`).join("\n")}`;
const did = globalThis.did = [];
const HERDR = {
  "gpui-kit": `export class View {}\n${elements(["div", "image", "svg"])}`,
  "gpui-base": `export const Input = {}, InputState = {};\n${elements(["h_flex", "v_flex"])}`,
  herdr: names(["appHome", "checking", "closeOverlay", "home", "layout", "nextCommand", "openOverlay",
    "playSound", "props", "readTextFile", "run", "setShared", "settings", "shared", "theme", "writeTextFile"]) + `
    export const window = () => ({ platform: "linux" });
    export const notify = (n) => globalThis.did.push(n);
    export const exec = async (...args) => { globalThis.did.push(args); return { code: 0, stdout: "" }; };`,
};
registerHooks({ resolve: (name, context, next) => (HERDR[name] ? stub(HERDR[name]) : next(name, context)) });
const { default: Nearhost } = await import("../mods/nearhost/main.js");
const { remoteCore } = await import("../mods/nearhost/transport.js");

// A panel on a core that answers with `core`'s state, envelopes and page.
function panel(core) {
  const view = new Nearhost();
  const answers = {
    "/v1/state": () => ({ seq: core.seq, info: { pid: core.pid ?? 1, started: "2027-01-01T09:00:00Z" } }),
    "/v1/status": () => ({ page: "https://nearhost.localhost:6327" }),
    "/v1/page": () => ({ url: core.page }),
  };
  const asked = [];
  const call = async (_method, path) => {
    asked.push(path);
    return core.fails === path ? { ok: false, status: 500 } : { ok: true, status: 200, body: answers[path]() };
  };
  Object.assign(view, {
    core: { kind: core.kind ?? "local", label: core.label ?? "This computer", call, eventsAfter: async (after) => core.events.filter((e) => e.seq > after) },
    up: {}, state: null, status: null, page: null, seq: 0, log: [], started: false,
  });
  return { view, asked };
}

test("a config keeps the page's address with its key, read again", async () => {
  const core = { seq: 1, page: "https://nearhost.localhost:6327/?k=one", events: [] };
  const { view } = panel(core);
  await view.refresh();
  assert.equal(view.page, "https://nearhost.localhost:6327/?k=one");
  Object.assign(core, { seq: 2, page: "https://nearhost.localhost:6327/?k=two", events: [{ seq: 2, kind: "config" }] });
  await view.refresh();
  assert.equal(view.page, "https://nearhost.localhost:6327/?k=two");
});

test("a config in the history read at the start keeps the key too", async () => {
  const { view } = panel({ seq: 1, page: "https://nearhost.localhost:6327/?k=one", events: [{ seq: 1, kind: "config" }] });
  await view.refresh();
  assert.equal(view.page, "https://nearhost.localhost:6327/?k=one");
});

test("the page is asked for once while nothing changes it, and never of a remote core", async () => {
  const core = { seq: 1, page: "https://nearhost.localhost:6327/?k=one", events: [] };
  const { view, asked } = panel(core);
  await view.refresh();
  core.seq = 2;
  await view.refresh();
  assert.equal(asked.filter((p) => p === "/v1/page").length, 1);
  const remote = panel({ ...core, kind: "remote", events: [{ seq: 2, kind: "config" }] });
  await remote.view.refresh();
  assert.ok(!remote.asked.includes("/v1/page"));
});

test("an old key isn't kept when the new one can't be read", async () => {
  const core = { seq: 1, page: "https://nearhost.localhost:6327/?k=one", events: [] };
  const { view } = panel(core);
  await view.refresh();
  Object.assign(core, { seq: 2, fails: "/v1/page", events: [{ seq: 2, kind: "config" }] });
  await view.refresh();
  assert.equal(view.page, null);
  // Nothing more changes, and the page is read at the next look all the same.
  core.fails = null;
  core.page = "https://nearhost.localhost:6327/?k=two";
  await view.refresh();
  assert.equal(view.page, "https://nearhost.localhost:6327/?k=two");
});

test("a core that started again between two looks gives its page again", async () => {
  const core = { seq: 5, page: "https://nearhost.localhost:6327/?k=one", events: [] };
  const { view } = panel(core);
  await view.refresh();
  Object.assign(core, { pid: 2, page: "https://nearhost.localhost:7000/?k=one" });
  await view.refresh();
  assert.equal(view.page, "https://nearhost.localhost:7000/?k=one");
});

test("the log names the core's own machine", async () => {
  const shown = { seq: 1, kind: "shown", shown: { origin: "local", requester: "codex", doc: "a.md" } };
  const { view } = panel({ seq: 1, page: "", events: [shown], label: "leto" });
  await view.refresh();
  assert.equal(view.log[0].who, "leto");
});

const children = (el) => el.given.flatMap(([name, args]) => (name === "child" ? args : name === "children" ? args[0] : []));
const textOf = (el) => (typeof el === "string" ? [el] : children(el).flatMap(textOf));
const clicks = (el) => (typeof el === "string" ? []
  : [...el.given.filter(([name]) => name === "on_click").map(([, [click]]) => click), ...children(el).flatMap(clicks)]);
const theme = {};

const collection = { ID: "C1", Server: "local", Requester: "codex", Title: "Logo ideas", Files: [{ Name: "a.png" }], Opened: "2027-01-01T10:00:00Z" };
const tree = { ID: "T1", Server: "leto", Root: "/r", Requester: "codex", Docs: [{ Path: "a.md", Opened: "2027-01-01T09:00:00Z" }] };

// Clicks every row in Files: what the core was sent, and what was opened here.
async function clickFiles(kind, state) {
  did.length = 0;
  const { view } = panel({ seq: 1, events: [] });
  const sent = [];
  Object.assign(view, { state, status: { network: { url: "https://leto.example:6327" } }, busy: {}, refresh: async () => {} });
  Object.assign(view.core, {
    kind, signIn: async (url) => `${url}?signed-in`,
    call: async (method, path) => { sent.push(`${method} ${path}`); return { ok: true }; },
  });
  const cx = { notify() {}, spawn: (fn) => fn(cx) };
  for (const click of clicks(view.files(theme))) click({}, cx);
  await new Promise(setImmediate);
  return { sent, opened: did.map(([, [url]]) => url) };
}

test("a click in Files asks a core on this computer to open it", async () => {
  const { sent, opened } = await clickFiles("local", { media: [collection], documents: [tree] });
  assert.deepEqual(sent, ["POST /v1/media/C1/open", "POST /v1/documents/T1/open"]);
  assert.deepEqual(opened, []);
});

test("a click in Files opens a remote core's page here, signed in", async () => {
  const now = await clickFiles("remote", { media: [collection], documents: [tree] });
  assert.deepEqual(now.sent, []);
  assert.deepEqual(now.opened, ["https://leto.example:6327/files/m/C1?signed-in", "https://leto.example:6327/files/d/T1/a.md?signed-in"]);
  const before = await clickFiles("remote", { documents: [tree] });
  assert.deepEqual(before.opened, ["https://leto.example:6327/documents/T1/a.md?signed-in"]);
});

test("Files is built again only for another state or another core", () => {
  const { view } = panel({ seq: 1, events: [] });
  view.state = { media: [collection], documents: [tree] };
  const rows = view.fileRows();
  assert.equal(rows[0].detail, "Codex on this computer, 1 file");
  assert.equal(view.fileRows(), rows);
  view.state = { ...view.state };
  assert.notEqual(view.fileRows(), rows);
  view.core = { ...view.core, label: "leto" };
  assert.equal(view.fileRows()[0].detail, "Codex on leto, 1 file");
});

test("the card and the notification show a request's sentence made safe and short", () => {
  did.length = 0;
  const { view } = panel({ seq: 1, events: [] });
  const summary = `Codex on leto asks to show "\u3164" ${"deep/".repeat(200)}`;
  view.status = { approvals: [{ id: "a1", summary, url: "https://x" }] };
  view.announce({ approval: { id: "a1" } });
  const card = textOf(view.waiting(theme)).find((s) => s.startsWith("Codex"));
  for (const s of [did[0].body, card]) {
    assert.match(s, /^Codex on leto asks to show "<U\+3164>" deep.*…/);
    assert.ok([...s].length <= SUMMARY_MAX + 1, `${s.length}`);
  }
});

test("Servers calls the core's own machine what the header does", () => {
  const { view } = panel({ seq: 1, events: [], label: "This Mac" });
  Object.assign(view, { state: { servers: { local: { status: "connected" }, devbox: { status: "connected" } } }, busy: {} });
  assert.deepEqual(textOf(view.servers(theme)).filter((s) => /Mac|computer|devbox/.test(s)), ["This Mac", "devbox"]);
});

test("a paired core goes by its machine's name made safe, else by its host", () => {
  const label = (machine) => remoteCore({ origin: "https://leto.example:6327", machine }).label;
  assert.equal(label("leto"), "leto");
  assert.equal(label("le\u202eto"), "le<U+202E>to");
  for (const none of ["", "  ", undefined, null, 7, {}]) assert.equal(label(none), "leto.example:6327");
});
