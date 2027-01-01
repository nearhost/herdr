import { test } from "node:test";
import assert from "node:assert/strict";
import { collectionName, fileRows, hasFiles } from "../mods/nearhost/files.js";

const files = (...names) => names.map((Name) => ({ Name, Caption: "", Kind: "image", Path: `/a/${Name}` }));
const six = files("hero-linen.jpg", "2.jpg", "3.jpg", "4.jpg", "5.jpg", "6.jpg");
const collection = (over = {}) => ({
  ID: "C 1", Server: "leto", Requester: "claude-code", Title: "Homepage hero options", Files: six,
  Opened: "2026-12-31T10:00:00Z", ...over,
});
const tree = (over = {}) => ({
  ID: "T 1", Server: "devbox", Root: "/home/dev/shop/docs", Requester: "codex", RootHandle: "", Hidden: false,
  Opened: "2026-12-31T09:00:00Z", Docs: [{ Path: "plans/a b.md", Opened: "2026-12-31T09:00:00Z" }], ...over,
});
const row = (c) => fileRows({ media: [c], documents: null })[0];

test("a collection's row has its title, who showed it, where and how many files", () =>
  assert.deepEqual(fileRows({ media: [collection()], documents: null }), [{
    key: "media-C 1", icon: "image", title: "Homepage hero options", detail: "Claude Code on leto, 6 files",
    open: { path: "/v1/media/C%201/open" }, page: "/files/m/C%201",
  }]));

test("the core's own machine goes by its name, and a server by its own", () => {
  const state = (Server) => ({ media: [collection({ Server })], documents: [tree({ Server })] });
  const details = (server, machine) => fileRows(state(server), machine).map((r) => r.detail);
  assert.deepEqual(details("local", "leto"), ["Claude Code on leto, 6 files", "Codex on leto"]);
  assert.deepEqual(details("local", "This Mac"), ["Claude Code on this Mac, 6 files", "Codex on this Mac"]);
  assert.deepEqual(details("local", undefined), ["Claude Code on local, 6 files", "Codex on local"]);
  assert.deepEqual(details("devbox", "leto"), ["Claude Code on devbox, 6 files", "Codex on devbox"]);
});

test("one file says 1 file", () =>
  assert.equal(row(collection({ Files: files("a.png") })).detail, "Claude Code on leto, 1 file"));

test("a tool that can't tell what it is, is an agent", () =>
  assert.equal(row(collection({ Requester: "agent" })).detail, "An agent on leto, 6 files"));

// The cases of the core's TestCollectionName (internal/documents).
test("a collection is called what the core calls it", () => {
  const names = six.map((f) => f.Name);
  assert.equal(collectionName("Homepage hero options", names), "Homepage hero options");
  assert.equal(collectionName("", names.slice(0, 1)), "hero-linen.jpg");
  assert.equal(collectionName("", names.slice(0, 2)), "hero-linen.jpg and 1 more");
  assert.equal(collectionName("", names), "hero-linen.jpg and 5 more");
  assert.equal(collectionName("", []), "");
  assert.equal(row(collection({ Title: "" })).title, "hero-linen.jpg and 5 more");
});

test("a folder's row has its newest document, who opened it and where", () =>
  assert.deepEqual(fileRows({ media: [], documents: [tree()] }), [{
    key: "doc-T 1", icon: "file-text", title: "a b.md", detail: "Codex on devbox",
    open: { path: "/v1/documents/T%201/open" }, page: "/files/d/T%201/plans/a%20b.md",
  }]));

test("a folder with several documents counts them, and the newest is found by time, not by string", () => {
  const [r] = fileRows({ media: [], documents: [tree({ Docs: [
    { Path: "old.md", Opened: "2026-12-31T09:00:00Z" },
    { Path: "new.md", Opened: "2026-12-31T09:00:00.5Z" },
  ] })] });
  assert.equal(r.title, "new.md");
  assert.equal(r.detail, "Codex on devbox, 2 documents");
  assert.equal(r.page, "/files/d/T%201/new.md");
});

test("a folder with no documents goes by its own name", () => {
  const [r] = fileRows({ media: [], documents: [tree({ Docs: null })] });
  assert.equal(r.title, "docs");
  assert.equal(r.page, "/");
});

test("collections and folders are one list, newest first, with the folders that are in a hidden one", () => {
  const rows = fileRows({
    media: [collection({ ID: "C1", Opened: "2026-12-31T10:00:00.5Z" }), collection({ ID: "C2", Opened: "2026-12-31T08:00:00Z" })],
    documents: [
      tree({ ID: "T1", Docs: [{ Path: "a.md", Opened: "2026-12-31T10:00:00Z" }] }),
      // Under .worktrees or ~/.claude: Hidden limits the types the core serves, not who sees it.
      tree({ ID: "T2", Hidden: true }),
      tree({ ID: "T3", Docs: [{ Path: "a.md", Opened: "2026-12-31T10:30:00+01:00" }] }),
    ],
  });
  assert.deepEqual(rows.map((r) => r.key), ["media-C1", "doc-T1", "doc-T3", "doc-T2", "media-C2"]);
});

test("a core from before media has folders alone, and its app keeps them under /documents", () => {
  const state = { documents: [tree()] };
  assert.equal(hasFiles(state), false);
  const rows = fileRows(state);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].page, "/documents/T%201/plans/a%20b.md");
  assert.equal(hasFiles({ media: [] }), true);
  assert.equal(hasFiles({ media: null }), false);
  assert.equal(hasFiles(null), false);
  assert.deepEqual(fileRows({ documents: null }), []);
});

test("what an agent wrote hides nothing and stays on one line", () => {
  assert.equal(row(collection({ Title: "Hero\u202e\noptions" })).title, "Hero<U+202E><U+000A>options");
  assert.equal(row(collection({ Title: "", Files: files("a\u202egnp.png", "b.png") })).title, "a<U+202E>gnp.png and 1 more");
  assert.equal(row(collection({ Requester: "my\u200btool" })).detail, "my<U+200B>tool on leto, 6 files");
  const [r] = fileRows({ media: [], documents: [tree({ Docs: [{ Path: "x/a\u202edm.md", Opened: "2026-12-31T09:00:00Z" }] })] });
  assert.equal(r.title, "a<U+202E>dm.md");
  assert.equal(r.page, "/files/d/T%201/x/a%E2%80%AEdm.md");
});
