// The paired remote core: remote.json and, beside it, auth.header for curl. The token lives
// in both, so the folder is made 0700 before either file is written and both are 0600.
import { exec, home, writeTextFile } from "herdr";
import { readFile } from "fs/promises";

export const dataDir = () => `${home()}/.config/herdr-app/data/nearhost`;
export const headerPath = () => `${dataDir()}/auth.header`;
const savedPath = () => `${dataDir()}/remote.json`;

async function writePrivate(path, text) {
  // Herdr's fs rejects a mode option, so the folder's 0700 covers the moment before chmod.
  await writeTextFile(path, text, null);
  await exec("chmod", ["600", path]);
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
  await exec("mkdir", ["-m", "700", "-p", dir]);
  await exec("chmod", ["700", dir]);
  await writePrivate(headerPath(), `Authorization: Bearer ${saved.token}\n`);
  await writePrivate(savedPath(), JSON.stringify({
    origin: saved.origin, device: saved.device, machine: saved.machine, token: saved.token,
  }));
}

export async function forget() {
  await exec("rm", ["-f", savedPath(), headerPath()]);
}
