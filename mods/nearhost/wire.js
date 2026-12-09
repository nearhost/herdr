// The transports' pure parts, kept apart so Node can test them: this imports nothing from Herdr.
import { machineLabel } from "./remote.js";

// Maps an HTTP outcome to a call result. `failure` is the transport's error text when no
// HTTP answer arrived: a certificate complaint is tls, anything else is down.
export function classify(status, body, failure) {
  if (failure) {
    if (/certificate/i.test(failure)) return { ok: false, tls: true, error: failure };
    return { ok: false, down: true, error: failure };
  }
  if (status === 401) return { ok: false, status, body, revoked: true };
  return { ok: status >= 200 && status < 300, status, body };
}

// What a failed curl run says: "certificate: ..." when TLS trust failed (exit 60, 58, 59, 77, 82,
// 83, or a certificate complaint), otherwise "down: ..." since nothing usable answered (resolve,
// connect, timeout, or a reset or empty reply while the core restarts). Exit 35 alone is a
// handshake dropped mid-restart, so it is down unless stderr names the certificate.
export function curlFailure(code, stderr) {
  const err = String(stderr ?? "").trim();
  if ([60, 58, 59, 77, 82, 83].includes(code) || /certificate|self[- ]signed|unable to get local issuer/i.test(err)) {
    return `certificate: ${err}`;
  }
  return `down: ${err || `curl exited ${code}`}`;
}
// curl's arguments for a remote call. The token lives in the header file, never in an argument.
export function curlArgs({ origin, headerFile }, method, path, { body, timeout = 5 } = {}) {
  const args = ["-sS", "--connect-timeout", "3", "--max-time", String(timeout), "-H", `@${headerFile}`,
    "-X", method, "-w", "\n%{http_code}"];
  if (method !== "GET") args.push("-H", "Content-Type: application/json", "--data", JSON.stringify(body ?? {}));
  args.push(`${origin}/api${path}`);
  return args;
}

// The envelopes in an event stream's text.
export function parseEvents(text) {
  const out = [];
  for (const line of text.split("\n")) {
    if (!line.startsWith("data: ")) continue;
    try {
      const env = JSON.parse(line.slice(6));
      if (typeof env?.seq === "number") out.push(env);
    } catch { /* a heartbeat's {} or a line cut off at the timeout */ }
  }
  return out;
}

export const CERT_DOCS = "https://nearhost.dev/docs/other-devices/certificates/";

// What a certificate failure says. A toast can't hold a button, so tlsText names the docs; the
// views show trustText with a button that opens them.
export const trustText = (platform) => `${machineLabel(platform)} doesn't trust Nearhost's certificate yet.`;

export const tlsText = (platform) => `${trustText(platform)} See ${CERT_DOCS}`;

export const NEEDS_VERSION = (host) => `Nearhost on ${host} needs version 0.19 or later.`;

// What a pair attempt came to: { ok: true, saved } or { ok: false, message, link? }, where link
// is the certificate docs when TLS trust failed. `failure` is curlFailure's text when no HTTP
// answer arrived; `name` is the name the device asked for, kept when the core names none.
export function pairOutcome(status, body, failure, { origin, platform, name }) {
  const host = new URL(origin).host;
  if (failure) {
    if (classify(0, null, failure).tls) return { ok: false, message: trustText(platform), link: CERT_DOCS };
    return { ok: false, message: `Can't reach ${origin}.` };
  }
  if (status === 404 || status === 401) return { ok: false, message: NEEDS_VERSION(host) };
  if (status >= 200 && status < 300 && typeof body?.token === "string") {
    return { ok: true, saved: { origin, device: body.device ?? name, machine: body.machine ?? host, token: body.token } };
  }
  if (body?.code === "pair.code-invalid") {
    return { ok: false, message: "That code is wrong, used or expired. Run nearhost pair again." };
  }
  // Too many tries shows the problem's own title.
  if (status === 429 && body?.title) return { ok: false, message: body.title };
  const text = body && typeof body === "object" ? body.detail || body.title || body.error : body;
  return { ok: false, message: (typeof text === "string" && text) || `HTTP ${status}` };
}

// What the panel shows instead of a remote core's lists when a call fails, or null when the
// failure has no view of its own (it shows as an error line, as for the local core).
//   { kind: "down", title, detail } | { kind: "tls", title, link } | { kind: "revoked", title }
export function remoteFailure(r, platform, origin) {
  if (r.revoked) return { kind: "revoked", title: `${machineLabel(platform)} was removed from Nearhost on ${r.machine}.` };
  if (r.tls) return { kind: "tls", title: trustText(platform), link: CERT_DOCS };
  if (r.down) return { kind: "down", title: `Can't reach Nearhost on ${r.machine}`, detail: origin };
  return null;
}

export const forgetPath = (device) => `/v1/devices/${encodeURIComponent(device)}`;

// What Forget tells the user once the pairing is gone here: nothing when the core removed the
// device, or already had (404, or a 401 for a token it no longer takes); otherwise how to
// remove it there too.
export function forgetNotice(r, { device, machine }) {
  if (r.ok || r.status === 404 || r.revoked) return null;
  return `Removed here. Run nearhost devices revoke "${device}" on ${machine} too.`;
}
