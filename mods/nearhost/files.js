// The Files list: what agents have had Nearhost serve, kept apart from the view so Node can test
// it. It imports nothing from Herdr.
import { who } from "./log.js";
import { displayName } from "./platform.js";
import { documentPath, newestDocument, onServer } from "./remote.js";
import { agentText } from "./text.js";

// What files with these names are called together, as the core's MediaName says it: the title, or
// the first name with "and N more".
export function collectionName(title, names) {
  if (title || names.length === 0) return title;
  return names.length === 1 ? names[0] : `${names[0]} and ${names.length - 1} more`;
}

// Whether the core's app has its pages under /files: a core from before media has no list of it.
export const hasFiles = (state) => Array.isArray(state?.media);

// The core writes differing lengths of fractions of a second, so times are compared as times.
const time = (iso) => Date.parse(iso) || 0;

function collectionRow(c, machine) {
  const files = c.Files ?? [];
  const id = encodeURIComponent(c.ID);
  return {
    key: `media-${c.ID}`,
    icon: "image",
    title: agentText(collectionName(c.Title, files.map((f) => f.Name))),
    detail: `${who(c.Requester)} ${onServer(c.Server, machine)}, ${files.length} file${files.length === 1 ? "" : "s"}`,
    open: { path: `/v1/media/${id}/open` },
    page: `/files/m/${id}`,
  };
}

function treeRow(d, latest, files, machine) {
  const n = d.Docs?.length ?? 0;
  return {
    key: `doc-${d.ID}`,
    icon: "file-text",
    title: agentText(displayName(latest?.Path ?? d.Root)),
    detail: `${who(d.Requester)} ${onServer(d.Server, machine)}${n > 1 ? `, ${n} documents` : ""}`,
    open: { path: `/v1/documents/${encodeURIComponent(d.ID)}/open` },
    page: documentPath(d, files, latest),
  };
}

// A row for each collection of media and each folder of documents, newest first: a folder is as new
// as its newest document. `open.path` opens it through a core on this computer, and `page` is its
// path in a remote core's app. `machine` is the core's label, for what is on its own machine.
//   { key, icon, title, detail, open: { path }, page }[]
export function fileRows(state, machine) {
  const files = hasFiles(state);
  return [
    ...(files ? state.media : []).map((c) => [time(c.Opened), collectionRow(c, machine)]),
    ...(state?.documents ?? []).map((d) => {
      const latest = newestDocument(d);
      return [time(latest?.Opened ?? d.Opened), treeRow(d, latest, files, machine)];
    }),
  ].sort(([a], [b]) => b - a).map(([, row]) => row);
}
