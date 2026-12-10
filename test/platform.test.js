import { test } from "node:test";
import assert from "node:assert/strict";
import {
  curlCommand, configDirCommand, socketPath, hostnameCommand, openCommand, removeCommand,
  privateDirCommands, privateFileCommands, displayPath, displayName, nativePath, nearhostCommand,
  startFailed, withNearhost,
} from "../mods/nearhost/platform.js";

test("curl is curl.exe on Windows", () => {
  assert.equal(curlCommand("windows"), "curl.exe");
  assert.equal(curlCommand("macos"), "curl");
  assert.equal(curlCommand("linux"), "curl");
});
test("the config dir is asked of cmd on Windows and sh elsewhere", () => {
  assert.deepEqual(configDirCommand("windows"), ["cmd", ["/d", "/c", "echo %XDG_CONFIG_HOME%& echo %APPDATA%"]]);
  for (const p of ["macos", "linux"]) assert.deepEqual(configDirCommand(p), ["sh", ["-c", 'printf %s "$XDG_CONFIG_HOME"']]);
});
test("socketPath follows each platform's config dir", () => {
  assert.equal(socketPath("windows", "C:\\Users\\Ann Lee\\AppData\\Roaming\r\n", "C:\\Users\\Ann Lee"),
    "C:\\Users\\Ann Lee\\AppData\\Roaming\\nearhost\\run\\control.sock");
  assert.equal(socketPath("windows", "", "C:\\Users\\Ann"), "C:\\Users\\Ann\\AppData\\Roaming\\nearhost\\run\\control.sock");
});
test("on Windows an absolute XDG_CONFIG_HOME wins over %APPDATA%, as in the core", () => {
  const home = "C:\\Users\\Ann";
  const roaming = "C:\\Users\\Ann\\AppData\\Roaming\\nearhost\\run\\control.sock";
  // Unset: cmd echoes the name.
  assert.equal(socketPath("windows", "%XDG_CONFIG_HOME%\r\nC:\\Users\\Ann\\AppData\\Roaming\r\n", home), roaming);
  assert.equal(socketPath("windows", "C:\\Users\\Ann\\.config\r\nC:\\Users\\Ann\\AppData\\Roaming", home),
    "C:\\Users\\Ann\\.config\\nearhost\\run\\control.sock");
  // Forward slashes, as Git for Windows users write it, and a trailing separator.
  assert.equal(socketPath("windows", "C:/Users/Ann/.config/\r\nC:\\x", home), "C:\\Users\\Ann\\.config\\nearhost\\run\\control.sock");
  assert.equal(socketPath("windows", "D:\\\r\nC:\\x", home), "D:\\nearhost\\run\\control.sock");
  // A share.
  assert.equal(socketPath("windows", "\\\\srv\\cfg\r\nC:\\x", home), "\\\\srv\\cfg\\nearhost\\run\\control.sock");
  // Relative ones are ignored, as the core ignores them.
  for (const rel of ["cfg", ".config", "\\cfg", "C:cfg"]) {
    assert.equal(socketPath("windows", `${rel}\r\nC:\\Users\\Ann\\AppData\\Roaming`, home), roaming, rel);
  }
  // Neither set: the default folder.
  assert.equal(socketPath("windows", "%XDG_CONFIG_HOME%\r\n%APPDATA%", home), roaming);
  for (const p of ["macos", "linux"]) {
    assert.equal(socketPath(p, "/x/cfg", "/h"), "/x/cfg/nearhost/run/control.sock");
    assert.equal(socketPath(p, "rel", "/h"), "/h/.config/nearhost/run/control.sock");
    assert.equal(socketPath(p, "", "/h"), "/h/.config/nearhost/run/control.sock");
  }
});
test("hostname", () => {
  assert.deepEqual(hostnameCommand("windows"), ["hostname", []]);
  assert.deepEqual(hostnameCommand("macos"), ["hostname", ["-s"]]);
  assert.deepEqual(hostnameCommand("linux"), ["hostname", ["-s"]]);
});
test("opening a link", () => {
  assert.deepEqual(openCommand("macos", "u"), ["open", ["u"]]);
  assert.deepEqual(openCommand("linux", "u"), ["xdg-open", ["u"]]);
  assert.deepEqual(openCommand("windows", "https://x.test/auth?link=a&b=c"),
    ["rundll32", ["url.dll,FileProtocolHandler", "https://x.test/auth?link=a&b=c"]]);
});
test("removal", () => {
  const paths = ["C:\\a b\\remote.json", "C:\\a b\\auth.header"];
  assert.deepEqual(removeCommand("windows", paths), ["cmd", ["/d", "/c", "del", "/f", "/q", ...paths]]);
  assert.deepEqual(removeCommand("macos", ["/a", "/b"]), ["rm", ["-f", "/a", "/b"]]);
  assert.deepEqual(removeCommand("linux", ["/a"]), ["rm", ["-f", "/a"]]);
});
test("private folders and files", () => {
  assert.deepEqual(privateDirCommands("windows", "C:\\d"), []);
  for (const p of ["macos", "linux"]) {
    assert.deepEqual(privateDirCommands(p, "/d"), [["mkdir", ["-m", "700", "-p", "/d"]], ["chmod", ["700", "/d"]]]);
    assert.deepEqual(privateFileCommands(p, "/f"), [["chmod", ["600", "/f"]]]);
  }
  assert.deepEqual(privateFileCommands("windows", "C:\\f"), []);
});
test("displayPath turns the API's /C:/x into a Windows path", () => {
  assert.equal(displayPath("/C:/x/y"), "C:\\x\\y");
  assert.equal(displayPath("/C:"), "C:\\");
  assert.equal(displayPath("/C:/"), "C:\\");
  assert.equal(displayPath("/home/ann/x"), "/home/ann/x");
  assert.equal(displayPath("/"), "/");
});
test("displayName is the last folder of the shown path", () => {
  assert.equal(displayName("/C:/x/y"), "y");
  assert.equal(displayName("/C:"), "C:\\");
  assert.equal(displayName("/C:/"), "C:\\");
  assert.equal(displayName("/home/ann/x"), "x");
  assert.equal(displayName("/"), "/");
});
test("nativePath uses backslashes only on Windows", () => {
  assert.equal(nativePath("windows", "C:/Users/ecs/.config/x"), "C:\\Users\\ecs\\.config\\x");
  assert.equal(nativePath("macos", "/a/b"), "/a/b");
  assert.equal(nativePath("linux", "/a/b"), "/a/b");
});
test("nearhostCommand is the recorded path, trimmed, else nearhost", () => {
  assert.equal(nearhostCommand(null), "nearhost");
  assert.equal(nearhostCommand(""), "nearhost");
  assert.equal(nearhostCommand("  \r\n"), "nearhost");
  assert.equal(nearhostCommand("C:\\Users\\Ann Lee\\nearhost.exe\r\n"), "C:\\Users\\Ann Lee\\nearhost.exe");
});

test("withNearhost uses the recorded program when it starts", async () => {
  const tried = [];
  const r = await withNearhost("/opt/nearhost", async (p) => { tried.push(p); return p; });
  assert.equal(r, "/opt/nearhost");
  assert.deepEqual(tried, ["/opt/nearhost"]);
});
test("withNearhost tries the bare name once when the recorded program can't start", async () => {
  const tried = [];
  const r = await withNearhost("/gone/nearhost", async (p) => {
    tried.push(p);
    if (p !== "nearhost") throw new Error("No such file or directory (os error 2)");
    return { code: 0 };
  });
  assert.deepEqual(r, { code: 0 });
  assert.deepEqual(tried, ["/gone/nearhost", "nearhost"]);
});
test("withNearhost reports the bare name's failure, and doesn't retry it", async () => {
  const tried = [];
  await assert.rejects(withNearhost("/gone/nearhost", async (p) => { tried.push(p); throw new Error(`cannot start ${p}: program not found`); }),
    /cannot start nearhost/);
  assert.deepEqual(tried, ["/gone/nearhost", "nearhost"]);
  tried.length = 0;
  await assert.rejects(withNearhost("nearhost", async (p) => { tried.push(p); throw new Error("no"); }));
  assert.deepEqual(tried, ["nearhost"]);
});
test("withNearhost doesn't start a second nearhost after a timeout", async () => {
  const tried = [];
  await assert.rejects(withNearhost("/opt/nearhost", async (p) => { tried.push(p); throw new Error("timed out after 30s"); }));
  assert.deepEqual(tried, ["/opt/nearhost"]);
});
test("withNearhost doesn't retry a rejection it can't place", async () => {
  const tried = [];
  await assert.rejects(withNearhost("/opt/nearhost", async (p) => { tried.push(p); throw new Error("the machine is unreachable"); }));
  assert.deepEqual(tried, ["/opt/nearhost"]);
});
test("startFailed recognises a program that never started", () => {
  for (const msg of [
    "cannot start /gone/nearhost: program not found",
    "cannot start sh: program not found",
    "No such file or directory (os error 2)",
    "The system cannot find the file specified. (os error 2)",
    "The system cannot find the path specified. (os error 3)",
    "%1 is not a valid Win32 application. (os error 193)",
    "spawn /gone/nearhost ENOENT",
  ]) {
    assert.equal(startFailed(new Error(msg)), true, msg);
    assert.equal(startFailed(msg), true, `${msg} (a string)`);
  }
});
test("startFailed never counts a timeout or an unknown rejection as a start failure", () => {
  for (const msg of [
    "timed out after 30000 ms",
    "exec timed out",
    "operation timed out",
    "deadline has elapsed",
    "timeout: nearhost not found after 30s",
    "the machine is unreachable",
    "Permission denied (os error 13)",
    "os error 23",
    "",
  ]) assert.equal(startFailed(new Error(msg)), false, msg);
  assert.equal(startFailed(undefined), false);
  assert.equal(startFailed(null), false);
});
