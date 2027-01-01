// The remote core's logic, kept apart from the view so Node can test it: it imports nothing from Herdr.
import { agentText } from "./text.js";

// The origin and pairing code in what the user pasted: a pair link (…/pair/K7M2QX9P), a page
// address, or a bare host[:port]. The code is upper case with spaces removed, and empty when
// there is none. Plain http and user info are refused.
//   { origin: "https://host[:port]", code } | { error }
export function parsePairInput(text) {
  const s = String(text ?? "").trim();
  if (!s) return { error: "Paste the pairing link or the address of your Nearhost." };
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `https://${s}`;
  let u;
  try {
    u = new URL(withScheme);
  } catch {
    return { error: "That doesn't look like an address." };
  }
  if (u.protocol !== "https:") return { error: "The address must start with https://." };
  if (u.username || u.password) return { error: "The address can't contain a user name or password." };
  if (!u.hostname) return { error: "That doesn't look like an address." };
  let path;
  try {
    path = decodeURIComponent(u.pathname);
  } catch {
    return { error: "That doesn't look like an address." };
  }
  const m = path.match(/^\/pair(?:\/(.*))?$/i);
  const code = (m?.[1] ?? "").replace(/\s+/g, "").replace(/\/+$/, "").toUpperCase();
  return { origin: u.origin, code };
}

// The name a paired device starts with: "Herdr on " and the first label of the host name.
export const defaultDeviceName = (hostname) => `Herdr on ${String(hostname ?? "").split(".")[0]}`;

// The name the form starts with: "Herdr" alone when the host name is unknown.
export function deviceName(hostname) {
  const h = String(hostname ?? "").trim();
  return h ? defaultDeviceName(h) : "Herdr";
}

// What the connect form sends: the origin from the address, the typed code (cleaned up as a
// link's is) or else the link's, and the typed name or else the default one.
//   { origin, code, name } | { error }
export function pairRequest({ address, code, name, hostname }) {
  const p = parsePairInput(address);
  if (p.error) return { error: p.error };
  const c = String(code ?? "").replace(/\s+/g, "").toUpperCase() || p.code;
  if (!c) return { error: "Enter the code that nearhost pair printed." };
  return { origin: p.origin, code: c, name: String(name ?? "").trim() || deviceName(hostname) };
}

// Which core the panel shows: "local", "remote", or null for none. The remembered core wins
// while it answers; otherwise whichever answers, local first. If neither answers, the saved
// remote, so its "can't reach" view shows, else null.
export function chooseCore({ localUp, remote, remoteUp, remembered }) {
  const remoteUsable = Boolean(remote) && remoteUp;
  if (remembered === "remote" && remoteUsable) return "remote";
  if (remembered === "local" && localUp) return "local";
  if (localUp) return "local";
  if (remoteUsable) return "remote";
  return remote ? "remote" : null;
}

// The same address on the network page: the origin swapped, the path, query and hash kept.
export function onNetworkPage(pageOrigin, url) {
  const u = new URL(url);
  return pageOrigin + u.pathname + u.search + u.hash;
}

// Each path segment encoded, the slashes kept. This matches the pwa's escapePath.
const escapePath = (p) => p.split("/").map(encodeURIComponent).join("/");

// The tree's most recently opened document; undefined for a tree with none.
export const newestDocument = (tree) => (tree.Docs ?? [])
  .reduce((a, b) => (!a || Date.parse(b.Opened) > Date.parse(a.Opened) ? b : a), undefined);

// The reader path for the tree's newest document, as the pwa's readerHref builds it; "/" for a
// tree with no documents. `files` is whether the core's app has /files: an older one's reader is
// under /documents. `latest` is the newest document, for a caller that has it.
export function documentPath(tree, files, latest = newestDocument(tree)) {
  if (!latest) return "/";
  return `${files ? "/files/d" : "/documents"}/${encodeURIComponent(tree.ID)}/${escapePath(latest.Path)}`;
}

// What the panel calls this computer.
export const machineLabel = (platform) => (platform === "macos" ? "This Mac" : "This computer");

// What the panel calls a paired core's machine: the name it gave, made safe to show, else its host.
export const remoteLabel = ({ machine, origin }) =>
  (typeof machine === "string" && agentText(machine)) || new URL(origin).host;

// The name of the server an entry came from: `machine`, the core's label, for the core's own
// machine, which the API calls "local".
export const serverName = (server, machine) => (server && server !== "local" ? server : machine || "local");

// The same after "on": "on this Mac".
export const onServer = (server, machine) => `on ${serverName(server, machine).replace(/^This (?=Mac$|computer$)/, "this ")}`;
