import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

// The view itself, with Herdr's modules replaced by empty stand-ins: enough to read a core, not to
// draw.
const stub = (code) => ({ url: `data:text/javascript,${encodeURIComponent(code)}`, shortCircuit: true });
const names = (list) => list.map((n) => `export const ${n} = () => ({});`).join("\n");
const HERDR = {
  "gpui-kit": `export class View {}\n${names(["div", "image", "svg"])}`,
  "gpui-base": names(["Input", "InputState", "h_flex", "v_flex"]),
  herdr: names(["appHome", "checking", "closeOverlay", "exec", "home", "layout", "nextCommand", "notify", "openOverlay",
    "playSound", "props", "readTextFile", "run", "setShared", "settings", "shared", "theme", "window", "writeTextFile"]),
};
registerHooks({ resolve: (name, context, next) => (HERDR[name] ? stub(HERDR[name]) : next(name, context)) });
const { default: Nearhost } = await import("../mods/nearhost/main.js");

// A panel on a core that answers with `core`'s state, envelopes and page.
function panel(core) {
  const view = new Nearhost();
  const answers = {
    "/v1/state": () => ({ seq: core.seq, info: { pid: 1, started: "2027-01-01T09:00:00Z" } }),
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
});

test("the log names the core's own machine", async () => {
  const shown = { seq: 1, kind: "shown", shown: { origin: "local", requester: "codex", doc: "a.md" } };
  const { view } = panel({ seq: 1, page: "", events: [shown], label: "leto" });
  await view.refresh();
  assert.equal(view.log[0].who, "leto");
});
