// The log's logic, kept apart from the view so Node can test it: it imports nothing from Herdr.
import { serverName } from "./remote.js";
import { agentText, isolated } from "./text.js";

// The lines the panel keeps, and the lines the closed log shows.
export const LOG_KEEP = 60;
export const TAIL_LINES = 5;

const REQUESTERS = { "claude-code": "Claude Code", codex: "Codex", opencode: "opencode", cursor: "Cursor" };

// The tool that asked, as people name it: "agent" is one that can't tell what it is.
export function who(requester) {
  if (!requester || requester === "agent") return "An agent";
  return Object.hasOwn(REQUESTERS, requester) ? REQUESTERS[requester] : agentText(requester);
}

// One line of text: the log shows each event on a single line.
const oneLine = (s) => String(s ?? "").replace(/\s*[\r\n]+\s*/g, " ");

// What was shown without asking: a document's path, or a collection's name, with how many files it
// has unless the name says so itself, as it does without a title.
function shownText({ doc, media }) {
  const count = media?.titled ? ` (${media.files} file${media.files === 1 ? "" : "s"})` : "";
  return `${isolated(agentText(doc))}${count}`;
}

// A log line from one envelope, or null for those the log leaves out. `now` stamps envelopes
// that carry no time of their own; null leaves them without one. `machine` is the core's label,
// for what came from its own machine.
//   { time, who, text, level, kind }, kind: "event" | "approval" | "shown" | "opened"
export function logLine(env, now = null, machine = undefined) {
  switch (env.kind) {
    case "event": {
      const e = env.event;
      const name = e.Project || e.Server || "nearhost";
      // Server events often start with the server's name, which the log already shows.
      // Proxy lines carry the raw JSON in Message and a short line in Plain (cores since 0.19).
      const text = typeof e.Plain === "string" && e.Plain !== "" ? e.Plain
        : e.Message.startsWith(`${name}: `) ? e.Message.slice(name.length + 2) : e.Message;
      // Plain lines carry a level of their own; only warnings and errors matter to the log.
      const own = e.Level === "error" ? "error" : e.Level === "warn" || e.Level === "warning" ? "warning" : undefined;
      const from = e.Project || (e.Server ? serverName(e.Server, machine) : name);
      return { time: e.Time, who: from, text: oneLine(text), level: e.Report?.level ?? own, kind: "event" };
    }
    case "shown":
      return { time: now, who: serverName(env.shown.origin, machine), text: `${who(env.shown.requester)} opened ${shownText(env.shown)}`, kind: "shown" };
    case "opened": {
      const p = env.opened;
      return { time: p.Opened, who: serverName(p.Origin, machine), text: `${who(p.Requester)} opened ${isolated(agentText(p.Label)) || `port ${p.Remote}`} on :${p.Local}`, kind: "opened" };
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

// Whether the core behind `next` is not the one behind `prev`: it started again (a new pid or
// start time), or its seq went back. A core that restarts during a burst of events can be past
// the old seq by the next poll, so the seq alone can't tell.
export function restarted(prev, next) {
  if (!prev) return false;
  if ((next.seq ?? 0) < (prev.seq ?? 0)) return true;
  const a = prev.info ?? {}, b = next.info ?? {};
  return a.pid !== b.pid || a.started !== b.started;
}
