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

// What a failed curl run says, or null when it is some other failure. 6 resolve, 7 connect and
// 28 timeout mean nothing answers; 35 and 60 (or a certificate complaint) mean TLS isn't trusted.
export function curlFailure(code, stderr) {
  const err = String(stderr ?? "").trim();
  if (code === 35 || code === 60 || /certificate/i.test(err)) return `certificate: ${err}`;
  if (code === 6 || code === 7 || code === 28) return `down: ${err || `curl exited ${code}`}`;
  return null;
}

// curl's arguments for a remote call. The token lives in the header file, never in an argument.
export function curlArgs({ origin, headerFile }, method, path, { body, timeout = 5 } = {}) {
  const args = ["-sS", "--max-time", String(timeout), "-H", `@${headerFile}`, "-X", method, "-w", "\n%{http_code}"];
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

export const tlsText = (platform) =>
  `${machineLabel(platform)} doesn't trust Nearhost's certificate yet. See ${CERT_DOCS}`;

export const NEEDS_VERSION = (host) => `Nearhost on ${host} needs version 0.19 or later.`;
