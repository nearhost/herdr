import { test } from "node:test";
import assert from "node:assert/strict";
import { classify, curlArgs, curlFailure, pairOutcome, tlsText, parseEvents, remoteFailure, forgetPath, forgetNotice, CERT_DOCS } from "../mods/nearhost/wire.js";

test("401 from a bearer call means revoked", () => assert.equal(classify(401, {}, null).revoked, true));
test("a connection failure is down", () => assert.equal(classify(0, null, "ECONNREFUSED").down, true));
test("a certificate failure is tls", () => assert.equal(classify(0, null, "certificate").tls, true));
test("2xx is ok with the body", () => assert.deepEqual(classify(200, { a: 1 }, null), { ok: true, status: 200, body: { a: 1 } }));
test("other statuses keep status and body", () => assert.deepEqual(classify(500, { title: "x" }, null), { ok: false, status: 500, body: { title: "x" } }));

const cfg = { origin: "https://h", headerFile: "/f" };
test("curl gets the header from a file", () => {
  for (const args of [curlArgs(cfg, "GET", "/v1/state"), curlArgs(cfg, "POST", "/v1/sign-in", { body: { to: "u" } })]) {
    assert.ok(!args.some((a) => /Bearer/i.test(a)), "no argument carries the token");
    assert.equal(args[args.indexOf("-H") + 1], "@/f");
  }
  const args = curlArgs(cfg, "GET", "/v1/state");
  assert.equal(args.at(-1), "https://h/api/v1/state");
});
test("curl gives up connecting after 3 s and on the whole call at its timeout", () => {
  const args = curlArgs(cfg, "GET", "/v1/state", { timeout: 2 });
  assert.equal(args[args.indexOf("--connect-timeout") + 1], "3");
  assert.equal(args[args.indexOf("--max-time") + 1], "2");
});
test("a body is sent as JSON with POST", () => {
  const args = curlArgs(cfg, "POST", "/v1/sign-in", { body: { to: "u" } });
  assert.ok(args.includes('{"to":"u"}'));
  assert.ok(args.includes("POST"));
});
test("curl exit codes map to failures", () => {
  for (const c of [6, 7, 28, 52, 56, 18, 16, 92, 55, 1]) assert.match(curlFailure(c, ""), /^down/, `exit ${c}`);
  assert.match(curlFailure(35, "SSL connect error"), /^down/);
  assert.match(curlFailure(35, "SSL certificate problem"), /^certificate/);
  for (const c of [60, 58, 59, 77, 82, 83]) assert.match(curlFailure(c, ""), /^certificate/, `exit ${c}`);
  assert.match(curlFailure(1, "self-signed certificate"), /^certificate/);
  assert.match(curlFailure(1, "unable to get local issuer certificate"), /^certificate/);
});
const ctx = { origin: "https://leto.dev:6327", platform: "macos" };
test("pair outcomes", () => {
  assert.match(pairOutcome(404, null, null, ctx).message, /leto\.dev:6327 needs version 0\.19 or later/);
  assert.match(pairOutcome(401, null, null, ctx).message, /needs version 0\.19/);
  assert.match(pairOutcome(400, { code: "pair.code-invalid" }, null, ctx).message, /wrong, used or expired/);
  assert.equal(pairOutcome(429, { code: "pair.too-many-tries", title: "Too many tries", detail: "Wait" }, null, ctx).message, "Too many tries");
  assert.deepEqual(pairOutcome(0, null, "certificate: x", ctx),
    { ok: false, message: "This Mac doesn't trust Nearhost's certificate yet.", link: CERT_DOCS });
  assert.equal(pairOutcome(0, null, "down: x", ctx).message, "Can't reach https://leto.dev:6327.");
  assert.deepEqual(pairOutcome(200, { token: "t", device: "d", machine: "leto" }, null, ctx),
    { ok: true, saved: { origin: ctx.origin, device: "d", machine: "leto", token: "t" } });
});
test("a paired device keeps the name it asked for when the core names none", () =>
  assert.equal(pairOutcome(200, { token: "t" }, null, { ...ctx, name: "Herdr on artemis" }).saved.device, "Herdr on artemis"));
test("tls text names the machine and links the docs", () => {
  assert.match(tlsText("macos"), /^This Mac doesn't trust Nearhost's certificate yet\./);
  assert.match(tlsText("linux"), /^This computer doesn't/);
  assert.match(tlsText("linux"), /https:\/\/nearhost\.dev\/docs\/other-devices\/certificates\//);
});
test("events parse from data lines and skip noise", () => {
  assert.deepEqual(parseEvents('data: {"seq":3}\ndata: {}\ndata: {"se\n'), [{ seq: 3 }]);
});

test("a remote core that can't be reached names the machine and its address", () =>
  assert.deepEqual(remoteFailure({ ok: false, down: true, machine: "leto" }, "macos", "https://n.lab.dev"),
    { kind: "down", title: "Can't reach Nearhost on leto", detail: "https://n.lab.dev" }));
test("a certificate failure links to the certificate docs", () =>
  assert.deepEqual(remoteFailure({ ok: false, tls: true, machine: "leto" }, "linux", "https://n.lab.dev"),
    { kind: "tls", title: "This computer doesn't trust Nearhost's certificate yet.", link: CERT_DOCS }));
test("a revoked device says so and offers to pair again", () =>
  assert.deepEqual(remoteFailure({ ok: false, revoked: true, machine: "leto" }, "macos", "https://n.lab.dev"),
    { kind: "revoked", title: "This Mac was removed from Nearhost on leto." }));
test("other failures and successes have no remote view", () => {
  assert.equal(remoteFailure({ ok: false, status: 500, body: {} }, "macos", "https://n"), null);
  assert.equal(remoteFailure({ ok: true, status: 200 }, "macos", "https://n"), null);
});
test("forgetting deletes the device by its escaped name", () =>
  assert.equal(forgetPath("Herdr on artemis/x"), "/v1/devices/Herdr%20on%20artemis%2Fx"));
test("forgetting tells the user to revoke only when the core didn't take it", () => {
  const who = { device: "Herdr on artemis", machine: "leto" };
  assert.equal(forgetNotice({ ok: true, status: 204 }, who), null);
  assert.equal(forgetNotice({ ok: false, status: 404 }, who), null);
  assert.equal(forgetNotice({ ok: false, status: 401, revoked: true }, who), null);
  const text = 'Removed here. Run nearhost devices revoke "Herdr on artemis" on leto too.';
  assert.equal(forgetNotice({ ok: false, down: true }, who), text);
  assert.equal(forgetNotice({ ok: false, tls: true }, who), text);
  assert.equal(forgetNotice({ ok: false, status: 500 }, who), text);
});
