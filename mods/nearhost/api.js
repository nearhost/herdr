// Nearhost's control API: JSON over HTTP on a Unix socket that only this user can reach.
// Herdr mods can't open sockets, so every call goes through curl.
import { exec, home, window } from "herdr";
import { machineLabel } from "./remote.js";
import { tlsText } from "./wire.js";

const HOST = "http://nearhost";

// Where Nearhost keeps its control socket: <config dir>/run/control.sock, with the config dir
// at $XDG_CONFIG_HOME/nearhost when that is absolute and ~/.config/nearhost otherwise.
export async function findSocket() {
  const r = await exec("sh", ["-c", 'printf %s "$XDG_CONFIG_HOME"']).catch(() => null);
  const xdg = r?.stdout?.trim() ?? "";
  const dir = xdg.startsWith("/") ? `${xdg}/nearhost` : `${home()}/.config/nearhost`;
  return `${dir}/run/control.sock`;
}

// One request. Resolves with { ok, status, body } (body parsed as JSON when it is JSON), or
// { ok: false, down: true } when nothing answers on the socket.
export async function call(socket, method, path, { body, timeout = 5 } = {}) {
  const args = ["-sS", "--max-time", String(timeout), "--unix-socket", socket,
    "-X", method, "-w", "\n%{http_code}"];
  if (method !== "GET") args.push("-H", "Content-Type: application/json", "--data", JSON.stringify(body ?? {}));
  args.push(`${HOST}${path}`);
  let r;
  try {
    r = await exec("curl", args, { timeout: (timeout + 2) * 1000 });
  } catch (e) {
    return { ok: false, down: true, error: String(e?.message ?? e) };
  }
  // 7: couldn't connect (no socket, or nothing listening on it).
  if (r.code === 7) return { ok: false, down: true, error: r.stderr.trim() };
  if (r.code !== 0) return { ok: false, error: r.stderr.trim() || `curl exited ${r.code}` };
  const cut = r.stdout.lastIndexOf("\n");
  const status = Number(r.stdout.slice(cut + 1));
  const text = r.stdout.slice(0, cut);
  let parsed = null;
  try { parsed = text ? JSON.parse(text) : null; } catch { parsed = text; }
  return { ok: status >= 200 && status < 300, status, body: parsed };
}

// The envelopes numbered after `after`, as far as the core has them now. The event stream
// never ends by itself, so curl stops after a moment and keeps what arrived.
export async function eventsAfter(socket, after) {
  let r;
  try {
    r = await exec("curl", ["-sN", "--max-time", "0.5", "--unix-socket", socket,
      `${HOST}/v1/events?after=${after}`], { timeout: 3000 });
  } catch {
    return [];
  }
  const out = [];
  for (const line of r.stdout.split("\n")) {
    if (!line.startsWith("data: ")) continue;
    try {
      const env = JSON.parse(line.slice(6));
      if (typeof env?.seq === "number") out.push(env);
    } catch { /* a heartbeat's {} or a line cut off at the timeout */ }
  }
  return out;
}

// What a failed action says, for a toast.
export function problemText(r) {
  if (r.tls) return tlsText(window().platform);
  if (r.revoked) return `${machineLabel(window().platform)} was removed from Nearhost on ${r.machine}.`;
  if (r.down) return r.machine ? `Can't reach Nearhost on ${r.machine}.` : "Nearhost isn't running.";
  const b = r.body;
  if (b && typeof b === "object") return b.detail || b.title || b.error || `HTTP ${r.status}`;
  return r.error || (typeof b === "string" && b) || `HTTP ${r.status}`;
}

// The local core as the panel's core object: the same shape remoteCore gives.
export function localCore(socket) {
  return {
    kind: "local",
    label: machineLabel(window().platform),
    call: (method, path, opts) => call(socket, method, path, opts),
    eventsAfter: (after) => eventsAfter(socket, after),
    signIn: async (url) => url,
  };
}
