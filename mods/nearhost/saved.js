// The paired remote core: remote.json and, beside it, auth.header for curl. The token lives
// in both, so the folder is made 0700 before either file is written and both are 0600.
import { appHome, exec, readTextFile, window, writeTextFile } from "herdr";
import { readFile } from "fs/promises";
import { nativePath, nearhostCommand, privateDirCommands, privateFileCommands, removeCommand, withNearhost } from "./platform.js";

const platform = () => window()?.platform;
// Paths that reach exec (del, curl's -H @file) are native: cmd treats "/" as a switch.
export const dataDir = () => nativePath(platform(), `${appHome()}/data/nearhost`);
export const headerPath = () => nativePath(platform(), `${dataDir()}/auth.header`);
// The program to run for Nearhost, read fresh each time: the core rewrites nearhost-path.
// A missing or unreadable file means the bare name.
export async function nearhostProgram() {
  const recorded = await readTextFile(nativePath(platform(), `${dataDir()}/nearhost-path`)).catch(() => null);
  return nearhostCommand(recorded);
}

// Runs attempt with the program for Nearhost, and with the bare name if that one can't start.
export const withNearhostProgram = async (attempt) => withNearhost(await nearhostProgram(), attempt);
const savedPath = () => nativePath(platform(), `${dataDir()}/remote.json`);

const remove = (...paths) => exec(...removeCommand(platform(), paths));

// Runs a command and throws when it fails: exec resolves on a non-zero exit too.
async function must(cmd, args) {
  const r = await exec(cmd, args);
  if (r.code !== 0) throw new Error(`${cmd} ${args.join(" ")}: ${(r.stderr ?? "").trim() || `exit ${r.code}`}`);
}

async function writePrivate(path, text) {
  // Herdr writes only over the contents it's shown (null: a new file), so a pairing made again
  // passes what's there now. It rejects a mode option, and an atomic replace makes a new file
  // with the umask's mode, so the folder's 0700 covers the moment before chmod.
  await writeTextFile(path, text, await readTextFile(path));
  try {
    for (const [cmd, args] of privateFileCommands(platform(), path)) await must(cmd, args);
  } catch (e) {
    // A file that holds the token and isn't 0600 doesn't stay.
    await remove(path).catch(() => {});
    throw e;
  }
}

export async function loadSaved() {
  try {
    const s = JSON.parse(await readFile(savedPath(), "utf8"));
    if (s && typeof s.origin === "string" && typeof s.token === "string") return s;
  } catch { /* missing or unparsable */ }
  return null;
}

export async function save(saved) {
  const dir = dataDir();
  for (const [cmd, args] of privateDirCommands(platform(), dir)) await must(cmd, args);
  await writePrivate(headerPath(), `Authorization: Bearer ${saved.token}\n`);
  try {
    await writePrivate(savedPath(), JSON.stringify({
      origin: saved.origin, device: saved.device, machine: saved.machine, token: saved.token,
    }));
  } catch (e) {
    // Half a pairing is none: whatever was saved goes too.
    await remove(savedPath(), headerPath()).catch(() => {});
    throw e;
  }
}

export async function forget() {
  await remove(savedPath(), headerPath());
}
