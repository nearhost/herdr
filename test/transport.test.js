import { test } from "node:test";
import assert from "node:assert/strict";
import { classify, curlArgs, curlFailure, tlsText, parseEvents } from "../mods/nearhost/wire.js";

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
  assert.match(curlFailure(7, ""), /down/);
  assert.match(curlFailure(28, ""), /down/);
  assert.match(curlFailure(6, ""), /down/);
  assert.match(curlFailure(35, ""), /certificate/);
  assert.match(curlFailure(60, ""), /certificate/);
  assert.match(curlFailure(1, "SSL certificate problem"), /certificate/);
  assert.equal(curlFailure(1, "bad"), null);
});
test("tls text names the machine and links the docs", () => {
  assert.match(tlsText("macos"), /^This Mac doesn't trust Nearhost's certificate yet\./);
  assert.match(tlsText("linux"), /^This computer doesn't/);
  assert.match(tlsText("linux"), /https:\/\/nearhost\.dev\/docs\/other-devices\/certificates\//);
});
test("events parse from data lines and skip noise", () => {
  assert.deepEqual(parseEvents('data: {"seq":3}\ndata: {}\ndata: {"se\n'), [{ seq: 3 }]);
});
