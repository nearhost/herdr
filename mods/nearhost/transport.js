// The remote core: the same API as the local socket, over HTTPS with a paired bearer token.
// Like api.js it goes through curl (Herdr's fetch couldn't reach the core). The token is never
// an argument: curl reads it from auth.header.
import { exec, window } from "herdr";
import { classify, curlArgs, curlFailure, parseEvents, tlsText, NEEDS_VERSION } from "./wire.js";
import { headerPath, save } from "./saved.js";
import { problemText } from "./api.js";

export { classify };

async function run(args, timeout) {
  try {
    return await exec("curl", args, { timeout: (timeout + 2) * 1000 });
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
  const withMachine = (r) => (r.down || r.tls || r.revoked ? { ...r, machine: saved.machine } : r);

  async function call(method, path, { body, timeout = 5 } = {}) {
    const r = await run(curlArgs(cfg, method, path, { body, timeout }), timeout);
    if (r.code !== 0) {
      const failure = curlFailure(r.code, r.stderr);
      if (!failure) return { ok: false, error: r.stderr.trim() || `curl exited ${r.code}` };
      return withMachine(classify(0, null, failure));
    }
    const { status, body: parsed } = split(r.stdout);
    return withMachine(classify(status, parsed, null));
  }

  return {
    kind: "remote",
    label: saved.machine,
    call,
    // As the local one: curl stops after a moment and keeps what arrived.
    async eventsAfter(after) {
      const r = await run(["-sN", "--max-time", "0.5", "-H", `@${cfg.headerFile}`,
        `${cfg.origin}/api/v1/events?after=${after}`], 0.5);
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
  const host = new URL(origin).host;
  const timeout = 10;
  const args = ["-sS", "--max-time", String(timeout), "-X", "POST", "-w", "\n%{http_code}",
    "-H", "Content-Type: application/json", "--data", JSON.stringify({ code, name }),
    `${origin}/api/v1/devices/pair`];
  const r = await run(args, timeout);
  if (r.code !== 0) {
    const failure = curlFailure(r.code, r.stderr);
    if (!failure) return { ok: false, message: r.stderr.trim() || `curl exited ${r.code}` };
    return { ok: false, message: classify(0, null, failure).tls ? tlsText(window().platform) : `Can't reach ${origin}.` };
  }
  const { status, body } = split(r.stdout);
  if (status === 404 || status === 401) return { ok: false, message: NEEDS_VERSION(host) };
  if (status >= 200 && status < 300 && typeof body?.token === "string") {
    const saved = { origin, device: body.device, machine: body.machine ?? host, token: body.token };
    try {
      await save(saved);
    } catch (e) {
      return { ok: false, message: `Couldn't save the pairing: ${String(e?.message ?? e)}` };
    }
    return { ok: true, saved };
  }
  if (body?.code === "pair.code-invalid") {
    return { ok: false, message: "That code is wrong, used or expired. Run nearhost pair again." };
  }
  return { ok: false, message: problemText({ status, body }) };
}
