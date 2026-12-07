// The log's logic, kept apart from the view so Node can test it: it imports nothing from Herdr.

// The lines the panel keeps, and the lines the closed log shows.
export const LOG_KEEP = 60;
export const TAIL_LINES = 5;

const REQUESTERS = { "claude-code": "Claude Code", codex: "Codex", opencode: "opencode", cursor: "Cursor" };

// The tool that asked, as people name it.
export const who = (r) => REQUESTERS[r] ?? r;

// One line of text: the log shows each event on a single line.
const oneLine = (s) => String(s ?? "").replace(/\s*[\r\n]+\s*/g, " ");

// A log line from one envelope, or null for those the log leaves out. `now` stamps envelopes
// that carry no time of their own; null leaves them without one.
//   { time, who, text, level, kind }, kind: "event" | "approval" | "shown" | "opened"
export function logLine(env, now = null) {
  switch (env.kind) {
    case "event": {
      const e = env.event;
      const name = e.Project || e.Server || "nearhost";
      // Server events often start with the server's name, which the log already shows.
      const text = e.Message.startsWith(`${name}: `) ? e.Message.slice(name.length + 2) : e.Message;
      return { time: e.Time, who: name, text: oneLine(text), level: e.Report?.level, kind: "event" };
    }
    case "shown":
      return { time: now, who: env.shown.origin, text: oneLine(`${who(env.shown.requester)} opened ${env.shown.doc}`), kind: "shown" };
    case "opened": {
      const p = env.opened;
      return { time: p.Opened, who: p.Origin, text: oneLine(`${who(p.Requester)} opened ${p.Label || `port ${p.Remote}`} on :${p.Local}`), kind: "opened" };
    }
    case "approval":
      return { time: now, who: "nearhost", text: "A request is waiting for your answer", level: "warning", kind: "approval" };
    default:
      return null;
  }
}

// The warnings and errors among lines.
export function counts(lines) {
  let warnings = 0, errors = 0;
  for (const l of lines) {
    if (l.level === "warning") warnings++;
    else if (l.level === "error") errors++;
  }
  return { warnings, errors };
}

const AGENT_KINDS = new Set(["approval", "shown", "opened"]);

// The lines a filter keeps: "all", "problems" (warnings and errors) or "agents" (what agents
// asked for or opened).
export function filterLines(lines, filter) {
  if (filter === "problems") return lines.filter((l) => l.level === "warning" || l.level === "error");
  if (filter === "agents") return lines.filter((l) => AGENT_KINDS.has(l.kind));
  return lines;
}
