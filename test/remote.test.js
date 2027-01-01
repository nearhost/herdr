import { test } from "node:test";
import assert from "node:assert/strict";
import { parsePairInput, defaultDeviceName, deviceName, pairRequest, chooseCore, onNetworkPage, documentPath, machineLabel } from "../mods/nearhost/remote.js";

test("a pair link gives the origin and the code", () =>
  assert.deepEqual(parsePairInput(" https://nearhost.lab.ecs.dev:6327/pair/k7m2qx9p/ "), { origin: "https://nearhost.lab.ecs.dev:6327", code: "K7M2QX9P" }));
test("a page address gives no code", () =>
  assert.deepEqual(parsePairInput("nearhost.lab.ecs.dev:6327"), { origin: "https://nearhost.lab.ecs.dev:6327", code: "" }));
test("the pair page without a code gives no code", () =>
  assert.deepEqual(parsePairInput("https://nearhost.lab.ecs.dev/pair"), { origin: "https://nearhost.lab.ecs.dev", code: "" }));
test("spaces inside a code are removed", () =>
  assert.deepEqual(parsePairInput("https://h.dev/pair/k7m2 qx9p"), { origin: "https://h.dev", code: "K7M2QX9P" }));
test("plain http and user info are refused", () => {
  assert.ok(parsePairInput("http://nearhost.lab.ecs.dev:6327").error);
  assert.ok(parsePairInput("https://me@nearhost.lab.ecs.dev").error);
  assert.ok(parsePairInput("   ").error);
});
test("a malformed escape gives an error and doesn't throw", () => {
  for (const t of ["https://h.dev/pair/K7%", "https://h.dev/pair/%E0%A4%A"]) assert.ok(parsePairInput(t).error);
});
test("the device name uses the short host name", () => assert.equal(defaultDeviceName("artemis.local"), "Herdr on artemis"));
test("the remembered core wins while it answers", () => {
  assert.equal(chooseCore({ localUp: true, remote: {}, remoteUp: true, remembered: "remote" }), "remote");
  assert.equal(chooseCore({ localUp: true, remote: {}, remoteUp: false, remembered: "remote" }), "local");
  assert.equal(chooseCore({ localUp: false, remote: {}, remoteUp: false, remembered: "local" }), "remote");
  assert.equal(chooseCore({ localUp: false, remote: null, remoteUp: false, remembered: null }), null);
  assert.equal(chooseCore({ localUp: true, remote: null, remoteUp: false, remembered: "remote" }), "local");
});
test("an approval on the local page moves to the network page", () =>
  assert.equal(onNetworkPage("https://nearhost.lab.ecs.dev:6327", "https://nearhost.localhost:6327/approve/a1?x=1#y"),
    "https://nearhost.lab.ecs.dev:6327/approve/a1?x=1#y"));
test("a tree opens its newest document in the reader, under /files where the core's app has it", () => {
  const tree = { ID: "t 1", Root: "/r", Docs: [{ Path: "a.md", Opened: "2026-12-01T00:00:00Z" }, { Path: "docs/b c.md", Opened: "2026-12-02T00:00:00Z" }] };
  assert.equal(documentPath(tree, true), "/files/d/t%201/docs/b%20c.md");
  assert.equal(documentPath(tree, false), "/documents/t%201/docs/b%20c.md");
});
test("a tree with no documents gives the home page", () => {
  assert.equal(documentPath({ ID: "t", Root: "/r", Docs: [] }, true), "/");
  assert.equal(documentPath({ ID: "t", Root: "/r", Docs: null }, false), "/");
});
test("labels", () => { assert.equal(machineLabel("macos"), "This Mac"); assert.equal(machineLabel("linux"), "This computer"); });

test("the device name falls back to Herdr without a host name", () => {
  assert.equal(deviceName("artemis"), "Herdr on artemis");
  assert.equal(deviceName(" \n"), "Herdr");
  assert.equal(deviceName(undefined), "Herdr");
});
test("a pair request takes the code from the link when the field is empty", () =>
  assert.deepEqual(pairRequest({ address: "https://h.dev/pair/k7m2qx9p", code: "", name: "", hostname: "artemis" }),
    { origin: "https://h.dev", code: "K7M2QX9P", name: "Herdr on artemis" }));
test("a typed code wins, cleaned up, and a typed name is kept", () =>
  assert.deepEqual(pairRequest({ address: "h.dev:6327", code: " k7m2 qx9p ", name: " Laptop ", hostname: "artemis" }),
    { origin: "https://h.dev:6327", code: "K7M2QX9P", name: "Laptop" }));
test("a pair request without a code or with a bad address says why", () => {
  assert.ok(pairRequest({ address: "https://h.dev", code: "", name: "x", hostname: "a" }).error);
  assert.equal(pairRequest({ address: "http://h.dev/pair/K7", code: "", name: "x", hostname: "a" }).error,
    "The address must start with https://.");
});
