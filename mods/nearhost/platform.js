// The commands that differ by OS, as pure functions of window().platform ("macos", "linux" or
// "windows"), so node --test can load them without Herdr.

export const curlCommand = (platform) => (platform === "windows" ? "curl.exe" : "curl");

// The command that prints the config dir's base: $XDG_CONFIG_HOME, and on Windows %APPDATA% on
// the next line, as the core picks between them.
export function configDirCommand(platform) {
  return platform === "windows"
    ? ["cmd", ["/d", "/c", "echo %XDG_CONFIG_HOME%& echo %APPDATA%"]]
    : ["sh", ["-c", 'printf %s "$XDG_CONFIG_HOME"']];
}

// An absolute Windows path: a drive letter's (C:\x) or a share's (\\server\x). cmd echoes an
// unset variable's name, %XDG_CONFIG_HOME%, which isn't one.
const windowsAbsolute = (p) => /^[A-Za-z]:[\\/]/.test(p) || /^[\\/]{2}[^\\/]/.test(p);

// Where Nearhost keeps its control socket, given what configDirCommand printed. Like the core:
// an absolute XDG_CONFIG_HOME wins, then %APPDATA% on Windows, ~/.config elsewhere.
export function socketPath(platform, printed, home) {
  if (platform === "windows") {
    const base = printed.split(/\r?\n/).map((l) => l.trim()).find(windowsAbsolute)
      ?? `${home}\\AppData\\Roaming`;
    return `${base.replaceAll("/", "\\").replace(/\\+$/, "")}\\nearhost\\run\\control.sock`;
  }
  const dir = printed.startsWith("/") ? `${printed}/nearhost` : `${home}/.config/nearhost`;
  return `${dir}/run/control.sock`;
}

export const hostnameCommand = (platform) => ["hostname", platform === "windows" ? [] : ["-s"]];

export function openCommand(platform, url) {
  if (platform === "macos") return ["open", [url]];
  // rundll32, not `cmd /c start`: cmd would cut the URL at an &.
  if (platform === "windows") return ["rundll32", ["url.dll,FileProtocolHandler", url]];
  return ["xdg-open", [url]];
}

export function removeCommand(platform, paths) {
  return platform === "windows"
    ? ["cmd", ["/d", "/c", "del", "/f", "/q", ...paths]]
    : ["rm", ["-f", ...paths]];
}

// The folder is made by writeTextFile on Windows, and its ACL already keeps others out.
export function privateDirCommands(platform, dir) {
  return platform === "windows" ? [] : [["mkdir", ["-m", "700", "-p", dir]], ["chmod", ["700", dir]]];
}

export function privateFileCommands(platform, path) {
  return platform === "windows" ? [] : [["chmod", ["600", path]]];
}

// A path as it goes to exec: cmd treats "/" as a switch, so Windows gets backslashes.
export const nativePath = (platform, p) => (platform === "windows" ? p.replaceAll("/", "\\") : p);

// The API sends a Windows server's paths as /C:/x/y.
export function displayPath(p) {
  const m = /^\/([A-Za-z]:)(\/.*)?$/.exec(p);
  if (!m) return p;
  const rest = (m[2] ?? "").replaceAll("/", "\\");
  return rest === "\\" || rest === "" ? `${m[1]}\\` : `${m[1]}${rest}`;
}

// The last folder of a path as shown: "y" for /C:/x/y, "C:\" for a drive root.
export function displayName(p) {
  const shown = displayPath(p);
  const last = shown.split(/[\\/]/).filter(Boolean).pop() ?? shown;
  return /^[A-Za-z]:$/.test(last) ? `${last}\\` : last;
}

// What to run for Nearhost: the path the core recorded (npm under fnm on Windows isn't on
// Herdr's PATH), else the bare name.
export const nearhostCommand = (recorded) => (recorded ?? "").trim() || "nearhost";

// Whether exec's rejection says the program never started. exec also rejects on a timeout, when
// the program did start, and Herdr doesn't document either message, so this names the start
// failures it can recognise and nothing else: Herdr's own "cannot start <program>: program not
// found" (its Files mod matches that text), and the OS's "not found" errors (ENOENT; Windows'
// file and path not found, 2 and 3, and "not a valid Win32 application", 193). Anything that
// mentions a timeout counts as started, whatever else it says.
export function startFailed(e) {
  const text = String(e?.message ?? e ?? "");
  if (/timed? ?out|timeout|elapsed/i.test(text)) return false;
  return /cannot start|program not found|no such file|cannot find|not found|ENOENT|os error (2|3|193)\b|not a valid win32/i
    .test(text);
}

// Runs attempt(program), and once more with the bare name when the recorded program can't start
// (attempt rejects, as exec does for a program an upgrade moved or removed), so a stale record
// is never worse than none. Only a start failure startFailed recognises is retried: after a
// timeout, or any rejection it can't place, the recorded program may be running, and a second
// `nearhost -d` mustn't race it.
export async function withNearhost(program, attempt) {
  try {
    return await attempt(program);
  } catch (e) {
    if (program === "nearhost" || !startFailed(e)) throw e;
    return attempt("nearhost");
  }
}
