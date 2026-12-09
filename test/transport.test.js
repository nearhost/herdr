import { test } from "node:test";
import assert from "node:assert/strict";
import { classify, curlArgs, curlFailure, pairOutcome, tlsText, parseEvents } from "../mods/nearhost/wire.js";

test("401 from a bearer call means revoked", () => assert.equal(classify(401, {}, null).revoked, true));
test("a connection failure is down", () => assert.equal(classify(0, null, "ECONNREFUSED").down, true));
test("a certificate failure is tls", () => assert.equal(classify(0, null, "certificate").tls, true));
test("2xx is ok with the body", () => assert.deepEqual(classify(200, { a: 1 }, null), { ok: true, status: 200, body: { a: 1 } }));
test("other statuses keep status and body", () => assert.deepEqual(classify(500, { title: "x" }, null), { ok: false, status: 500, body: { title: "x" } }));

const cfg = { origin: "https://h", token: "SECRET", headerFile: "/f" };
test("curl gets the header from a file", () => {
  const args = curlArgs(cfg, "GET", "/v1/state");
  assert.ok(!args.join(" ").includes("SECRET"));
  assert.ok(args.includes("@/f"));
  assert.equal(args.at(-1), "https://h/api/v1/state");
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
  assert.match(pairOutcome(0, null, "certificate: x", ctx).message, /^This Mac doesn't trust/);
  assert.equal(pairOutcome(0, null, "down: x", ctx).message, "Can't reach https://leto.dev:6327.");
  assert.deepEqual(pairOutcome(200, { token: "t", device: "d", machine: "leto" }, null, ctx),
    { ok: true, saved: { origin: ctx.origin, device: "d", machine: "leto", token: "t" } });
});
test("tls text names the machine and links the docs", () => {
  assert.match(tlsText("macos"), /^This Mac doesn't trust Nearhost's certificate yet\./);
  assert.match(tlsText("linux"), /^This computer doesn't/);
  assert.match(tlsText("linux"), /https:\/\/nearhost\.dev\/docs\/other-devices\/certificates\//);
});
test("events parse from data lines and skip noise", () => {
  assert.deepEqual(parseEvents('data: {"seq":3}\ndata: {}\ndata: {"se\n'), [{ seq: 3 }]);
});
