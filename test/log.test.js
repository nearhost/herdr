import { test } from "node:test";
import assert from "node:assert/strict";
import { logLine, counts, filterLines, restarted, LOG_KEEP, TAIL_LINES } from "../mods/nearhost/log.js";

const event = (e) => ({ seq: 1, kind: "event", event: { Time: "2026-12-07T17:47:00Z", Project: "", Server: "", State: "", Message: "", ...e } });

test("an event names its project, else its server, else nearhost", () => {
  assert.equal(logLine(event({ Project: "shop", Server: "devbox", Message: "running" })).who, "shop");
  assert.equal(logLine(event({ Server: "devbox", Message: "connected" })).who, "devbox");
  assert.equal(logLine(event({ Message: "core started" })).who, "nearhost");
});

test("a server event drops the server's name from the start of its message", () => {
  const l = logLine(event({ Server: "gpu-box", Message: "gpu-box: reconnecting" }));
  assert.equal(l.text, "reconnecting");
  assert.equal(l.kind, "event");
});

test("an event keeps its report's level", () => {
  assert.equal(logLine(event({ Message: "x", Report: { level: "error" } })).level, "error");
});

test("an approval is a warning from agent activity", () => {
  const l = logLine({ seq: 2, kind: "approval", approval: { id: "a1" } }, "2026-12-07T17:52:00Z");
  assert.equal(l.level, "warning");
  assert.equal(l.kind, "approval");
  assert.equal(l.time, "2026-12-07T17:52:00Z");
});

test("shown and opened are agent activity", () => {
  const shown = logLine({ seq: 3, kind: "shown", shown: { origin: "devbox", requester: "claude-code", doc: "plans/a.md" } }, null);
  assert.equal(shown.kind, "shown");
  assert.equal(shown.text, "Claude Code opened plans/a.md");
  const opened = logLine({ seq: 4, kind: "opened", opened: { Origin: "devbox", Requester: "codex", Label: "", Remote: 9229, Local: 9230, Opened: "2026-12-07T17:31:00Z" } }, null);
  assert.equal(opened.kind, "opened");
  assert.equal(opened.text, "Codex opened port 9229 on :9230");
});

test("reset, config and ended leave no line", () => {
  for (const kind of ["reset", "config", "ended"]) assert.equal(logLine({ seq: 5, kind }, null), null);
});

test("newlines in a message become spaces", () => {
  assert.equal(logLine(event({ Message: "a\nb\r\nc" })).text, "a b c");
});

const lines = [
  { level: "warning", kind: "approval" },
  { level: "warning", kind: "event" },
  { level: "error", kind: "event" },
  { level: undefined, kind: "shown" },
  { level: undefined, kind: "opened" },
  { level: "info", kind: "event" },
];

test("counts warnings and errors", () => {
  assert.deepEqual(counts(lines), { warnings: 2, errors: 1 });
  assert.deepEqual(counts([]), { warnings: 0, errors: 0 });
});

test("the agents filter keeps approvals, shown documents and opened passthroughs", () => {
  assert.deepEqual(filterLines(lines, "agents").map((l) => l.kind), ["approval", "shown", "opened"]);
});

test("the problems filter keeps warnings and errors", () => {
  assert.deepEqual(filterLines(lines, "problems").map((l) => l.level), ["warning", "warning", "error"]);
});

test("all keeps everything", () => {
  assert.equal(filterLines(lines, "all").length, lines.length);
});

test("the limits", () => {
  assert.equal(LOG_KEEP, 60);
  assert.equal(TAIL_LINES, 5);
});

test("a core that started again since the last state is a restart, whatever its seq", () => {
  const before = { seq: 40, info: { pid: 10, started: "2026-12-07T16:16:00Z" } };
  assert.equal(restarted(before, { seq: 41, info: { pid: 10, started: "2026-12-07T16:16:00Z" } }), false);
  assert.equal(restarted(before, { seq: 90, info: { pid: 22, started: "2026-12-07T18:00:00Z" } }), true);
  assert.equal(restarted(before, { seq: 3, info: { pid: 10, started: "2026-12-07T16:16:00Z" } }), true);
  assert.equal(restarted(null, { seq: 3, info: { pid: 10, started: "2026-12-07T16:16:00Z" } }), false);
});

const RAW = '{"level":"error","ts":1,"logger":"http.log.access.nearhost","msg":"handled request"}';

test("an event with a plain line shows it instead of the raw JSON message", () => {
  const l = logLine(event({ Message: RAW, Plain: "GET / 502 in 0s", Level: "error" }));
  assert.equal(l.text, "GET / 502 in 0s");
});

test("an event's level counts when it has no report", () => {
  const err = logLine(event({ Message: RAW, Plain: "x", Level: "error" }));
  const warn = logLine(event({ Message: RAW, Plain: "x", Level: "warn" }));
  assert.equal(err.level, "error");
  assert.equal(warn.level, "warning");
  assert.equal(logLine(event({ Message: RAW, Plain: "x", Level: "info" })).level, undefined);
  assert.deepEqual(counts([err, warn]), { warnings: 1, errors: 1 });
});

test("a report's level wins over the event's level", () => {
  assert.equal(logLine(event({ Message: "x", Level: "error", Report: { level: "warning" } })).level, "warning");
});

test("an event without a plain line is unchanged", () => {
  const l = logLine(event({ Server: "gpu-box", Message: "gpu-box: reconnecting", Plain: "" }));
  assert.equal(l.text, "reconnecting");
  assert.equal(l.level, undefined);
});
