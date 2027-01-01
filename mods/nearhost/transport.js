// The remote core: the same API as the local socket, over HTTPS with a paired bearer token.
// Like api.js it goes through curl (Herdr's fetch couldn't reach the core). The token is never
// an argument: curl reads it from auth.header.
import { exec, window } from "herdr";
import { classify, curlArgs, curlFailure, pairOutcome, parseEvents } from "./wire.js";
import { headerPath, save } from "./saved.js";
import { remoteLabel } from "./remote.js";
import { curlCommand } from "./platform.js";

async function run(args, timeout) {
  try {
    return await exec(curlCommand(window()?.platform), args, { timeout: (timeout + 2) * 1000 });
  } catch (e) {
    return { code: 7, stdout: "", stderr: String(e?.message ?? e) };
  }
}

// curl's output split into the status and the parsed body.
function split(stdout) {
  const cut = stdout.lastIndexOf("\n");
  const text = stdout.slice(0, cut);
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = text; }
  return { status: Number(stdout.slice(cut + 1)), body };
}

export function remoteCore(saved) {
  const cfg = { origin: saved.origin, headerFile: headerPath() };
  const label = remoteLabel(saved);
  const withMachine = (r) => (r.down || r.tls || r.revoked ? { ...r, machine: label } : r);

  async function call(method, path, { body, timeout = 5 } = {}) {
    const r = await run(curlArgs(cfg, method, path, { body, timeout }), timeout);
    if (r.code !== 0) {
      return withMachine(classify(0, null, curlFailure(r.code, r.stderr)));
    }
    const { status, body: parsed } = split(r.stdout);
    return withMachine(classify(status, parsed, null));
  }

  return {
    kind: "remote",
    label,
    origin: saved.origin,
    device: saved.device,
    call,
    // As the local one: curl stops after a moment and keeps what arrived. The moment is longer
    // than the local 0.5 s, since a slow link's TLS handshake would use that up.
    async eventsAfter(after) {
      const r = await run(["-sN", "--max-time", "1.5", "-H", `@${cfg.headerFile}`,
        `${cfg.origin}/api/v1/events?after=${after}`], 1.5);
      return parseEvents(r.stdout ?? "");
    },
    // The link rewritten to open signed in, or the link itself when that fails.
    async signIn(url) {
      const r = await call("POST", "/v1/sign-in", { body: { to: url } });
      return r.ok && typeof r.body?.url === "string" ? r.body.url : url;
    },
  };
}

// Trades a pairing code for a bearer token and saves it.
export async function pairWith(origin, code, name) {
  const timeout = 10;
  const args = ["-sS", "--max-time", String(timeout), "-X", "POST", "-w", "\n%{http_code}",
    "-H", "Content-Type: application/json", "--data", JSON.stringify({ code, name }),
    `${origin}/api/v1/devices/pair`];
  const r = await run(args, timeout);
  const ctx = { origin, platform: window().platform, name };
  if (r.code !== 0) return pairOutcome(0, null, curlFailure(r.code, r.stderr), ctx);
  const { status, body } = split(r.stdout);
  const out = pairOutcome(status, body, null, ctx);
  if (!out.ok) return out;
  try {
    await save(out.saved);
  } catch (e) {
    return { ok: false, message: `Couldn't save the pairing: ${String(e?.message ?? e)}` };
  }
  return out;
}
