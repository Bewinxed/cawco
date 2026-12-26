/**
 * A rich reference: something CawCo knows, named in written words as a
 * markdown link whose destination is a `cawco:` URL, `[label](cawco:<kind>/<id>)`.
 * The dashboard draws each kind it knows as that kind's element (a session
 * as its chip); any other renderer draws it as a link with its label, and an
 * unknown kind or id reads as the label alone. CommonMark takes any URI
 * scheme as a link's destination (spec 0.31.2, Links).
 *
 * Agents are told to name things only by it (the cawco MCP server's
 * instructions), and CawCo's own tool results and reports lead with it
 * wherever they name a thing, its id kept inside the destination, so the
 * form is the one they copy.
 */

import { CHANGED_HOWS, CHANGED_THINGS, type Changed } from "./changed-things";
import { isOneOf } from "./one-of";

/**
 * The kinds a reference can name. A new kind is added here and to the
 * dashboard's registry. A pin is named by its artifact and its number
 * (`<artifact>/<number>`: the number its pill shows, never reused), a
 * spot an update changed by its artifact and its anchor
 * (`<artifact>/<thing>.<how>/<anchor>`: the kind of thing and what happened
 * to it, changed-things.ts, then the selector or canvas element id the hub
 * marked it by, core doc-meta.ts `ChangedItem`; `<artifact>/<anchor>` in
 * messages from before the hub wrote them), a decision card by its artifact and its id (`<artifact>/<card>`), an
 * artifact by its id. A task by its project and its id
 * (`<project>/<task>`: a task's id is its project's own number, `tsk-12`),
 * a task's to-do by those and its id (`<project>/<task>/<td-3>`), a
 * session's plan by the session (`<session>`), one of its steps by the
 * session and the step's id (`<session>/<step>`); a routine, a project, a
 * machine and a workspace each by its own id. A commit and a file by the
 * place they are in and their own name (`<place>/<sha>`, `<place>/<path>`:
 * the place any handle a tool resolves to one, hub places.ts, as a work
 * item's id; the path the rest, slashes and all). A session's may end
 * `?at=<moment>`: the moment it opens at ({@link SESSION_LINK_PATTERN}),
 * no part of its id.
 */
export const REFERENCE_KINDS = [
  "session",
  "pin",
  "change",
  "decision",
  "artifact",
  "task",
  "todo",
  "plan",
  "step",
  "routine",
  "project",
  "machine",
  "workspace",
  "commit",
  "file",
] as const;
export type ReferenceKind = (typeof REFERENCE_KINDS)[number];

const SCHEME = "cawco:";
/** `cawco:<kind>/<id>`: the kind a word, the id the rest. */
const REFERENCE = /^cawco:([a-z][a-z-]*)\/(.+)$/u;
/** What would end a link's label early. */
const LABEL_SYNTAX = /[\\[\]]/gu;
/** What would end a link's destination early, past what `encodeURI` escapes. */
const DESTINATION_SYNTAX = /[()]/gu;

/** A reference's destination: `cawco:<kind>/<id>`, the id escaped as a link's destination takes it. */
export const referenceHref = (kind: ReferenceKind, id: string): string =>
  `${SCHEME}${kind}/${encodeURI(id).replace(DESTINATION_SYNTAX, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`;

/** The commit trailer that links a landed commit to the session that made it (hub landing.ts). */
export const SESSION_TRAILER = "Agent-Logs-Url";

/**
 * A session's link, in either form a commit's {@link SESSION_TRAILER} holds:
 * CawCo's own (`cawco:session/<id>?at=…`) and the dashboard address landings
 * wrote before it (`https://<hub>/session/<id>?at=…`). Group 2 is the id,
 * group 4 the moment. It reads alike as a JavaScript pattern and as
 * `sed -E`'s, which the merge driver runs (kept-both.ts): every reader of a
 * link goes by this one.
 */
export const SESSION_LINK_PATTERN = String.raw`^(cawco:session/|https?://[^ ]*/session/)([^/?]+)(\?at=([^& ]*))?`;
/** {@link SESSION_LINK_PATTERN} with nothing after it. */
const SESSION_LINK = new RegExp(`${SESSION_LINK_PATTERN}$`, "u");

/** A reference's markdown: `[label](cawco:<kind>/<id>)`. */
const referenceLink = (
  kind: ReferenceKind,
  id: string,
  label: string
): string =>
  `[${label.replace(/\s+/gu, " ").trim().replace(LABEL_SYNTAX, "\\$&") || id}](${referenceHref(kind, id)})`;

/** A link in markdown to any destination, its label escaped as {@link referenceLink} escapes it. */
export const markdownLink = (label: string, href: string): string =>
  `[${label.replace(/\s+/gu, " ").trim().replace(LABEL_SYNTAX, "\\$&") || href}](${href})`;

/**
 * A session or delegate named by its full id (or, as the
 * dashboard writes a mention, its handle `<dir>#<id8>`): its chip in the
 * dashboard.
 */
export const sessionLink = (id: string, title: string): string =>
  referenceLink("session", id, title);

/** Pin `number` of artifact `artifact`, labelled by what it stands on: its chip opens the artifact at that pin's thread. */
export const pinLink = (
  artifact: string,
  number: number,
  label: string
): string => referenceLink("pin", `${artifact}/${number}`, label);

/** What an update changed on artifact `artifact` at `anchor` (`changed`: the kind of thing and what happened to it, its chip's mark and status), labelled by what it says: its chip opens the panel at that spot, marked, with its comment's thread. */
export const changeLink = (
  artifact: string,
  anchor: string,
  { how, thing }: Changed,
  label: string
): string =>
  referenceLink("change", `${artifact}/${thing}.${how}/${anchor}`, label);

/** Decision card `card` of artifact `artifact`, labelled by its question: its chip opens the page at that card. */
export const decisionLink = (
  artifact: string,
  card: string,
  label: string
): string => referenceLink("decision", `${artifact}/${card}`, label);

/** Artifact `id`, labelled by its name: its chip brings it to the front of the panel. */
export const artifactLink = (id: string, name: string): string =>
  referenceLink("artifact", id, name);

/** Task `task` of project `project`, labelled by its title: its chip opens the task. */
export const taskLink = (
  project: string,
  task: string,
  title: string
): string => referenceLink("task", `${project}/${task}`, title);

/** To-do `todo` of task `task` in project `project`, labelled by its words: its chip opens the task at it. */
export const todoLink = (
  project: string,
  task: string,
  todo: string,
  words: string
): string => referenceLink("todo", `${project}/${task}/${todo}`, words);

/** Session `session`'s plan, labelled by its name or its first step: its chip opens the plan. */
export const planLink = (session: string, label: string): string =>
  referenceLink("plan", session, label);

/** Step `step` of session `session`'s plan, labelled by its words: its chip opens the plan at it. */
export const stepLink = (
  session: string,
  step: string,
  words: string
): string => referenceLink("step", `${session}/${step}`, words);

/** Project `id`, labelled by its name: its chip opens the project. */
export const projectLink = (id: string, name: string): string =>
  referenceLink("project", id, name);

/** Machine `id`, labelled by its name: its chip opens the machines. */
export const machineLink = (id: string, name: string): string =>
  referenceLink("machine", id, name);

/** Routine `id`, labelled by its name: its chip opens it on its project's Routines. */
export const routineLink = (id: string, name: string): string =>
  referenceLink("routine", id, name);

/** Workspace `id`, labelled as the writer says it: its chip opens the session working there. */
export const workspaceLink = (id: string, label: string): string =>
  referenceLink("workspace", id, label);

/** Commit `sha` in place `place`, labelled by its subject: its chip opens the session that made it. */
export const commitLink = (
  place: string,
  sha: string,
  subject: string
): string => referenceLink("commit", `${place}/${sha}`, subject);

/** File `path` in place `place`, labelled by its path: its chip opens the file. */
export const fileLink = (place: string, path: string, label: string): string =>
  referenceLink("file", `${place}/${path}`, label);

/**
 * A reference's id read as its `count` parts, each up to the next slash and
 * the last the rest; null when it has fewer or any is empty.
 */
export function referenceParts(id: string, count: number): string[] | null {
  const parts: string[] = [];
  let rest = id;
  for (let i = 1; i < count; i += 1) {
    const slash = rest.indexOf("/");
    if (slash <= 0) {
      return null;
    }
    parts.push(rest.slice(0, slash));
    rest = rest.slice(slash + 1);
  }
  return rest ? [...parts, rest] : null;
}

/** A pin reference's id, `<artifact>/<number>`, read; null when it is not one. */
export function pinReference(
  id: string
): { artifact: string; number: number } | null {
  const slash = id.lastIndexOf("/");
  const number = Number(id.slice(slash + 1));
  return slash > 0 && Number.isInteger(number) && number > 0
    ? { artifact: id.slice(0, slash), number }
    : null;
}

/** The `<thing>.<how>/` a change reference's id says before its anchor: no selector starts so, a bare slash having no place in one. */
const CHANGED = /^([a-z]+)\.([a-z]+)\/(.+)$/u;

/**
 * A change reference's id, `<artifact>/<thing>.<how>/<anchor>`, read (the
 * anchor is the rest: a selector may hold a slash); `changed` null for one
 * written before the hub said what changed (`<artifact>/<anchor>`); null
 * when it is not one.
 */
export function changeReference(
  id: string
): { anchor: string; artifact: string; changed: Changed | null } | null {
  const slash = id.indexOf("/");
  if (slash <= 0 || slash === id.length - 1) {
    return null;
  }
  const artifact = id.slice(0, slash);
  const rest = id.slice(slash + 1);
  const [, thing, how, anchor] = CHANGED.exec(rest) ?? [];
  return anchor && isOneOf(CHANGED_THINGS, thing) && isOneOf(CHANGED_HOWS, how)
    ? { artifact, anchor, changed: { how, thing } }
    : { artifact, anchor: rest, changed: null };
}

/** A decision reference's id, `<artifact>/<card>`, read; null when it is not one. */
export function decisionReference(
  id: string
): { artifact: string; card: string } | null {
  const slash = id.indexOf("/");
  return slash > 0 && slash < id.length - 1
    ? { artifact: id.slice(0, slash), card: id.slice(slash + 1) }
    : null;
}

/** A commit reference's id, `<place>/<sha>`, read; null when it is not one. */
export function commitReference(
  id: string
): { place: string; sha: string } | null {
  const parts = referenceParts(id, 2);
  return parts ? { place: parts[0] ?? "", sha: parts[1] ?? "" } : null;
}

/** A file reference's id, `<place>/<path>`, read (the path is the rest); null when it is not one. */
export function fileReference(
  id: string
): { path: string; place: string } | null {
  const parts = referenceParts(id, 2);
  return parts ? { place: parts[0] ?? "", path: parts[1] ?? "" } : null;
}

/** A task reference's id, `<project>/<task>`, read; null when it is not one. */
export function taskReference(
  id: string
): { project: string; task: string } | null {
  const parts = referenceParts(id, 2);
  return parts ? { project: parts[0] ?? "", task: parts[1] ?? "" } : null;
}

/** The session a link names, and the moment it opens at when it says one. */
export interface SessionLinked {
  at?: string;
  id: string;
}

/** What `destination` names by {@link SESSION_LINK_PATTERN}; null when it is no session's link. */
function sessionAt(destination: string): SessionLinked | null {
  const match = SESSION_LINK.exec(destination);
  if (!match?.[2]) {
    return null;
  }
  try {
    const at = match[4] ? decodeURIComponent(match[4]) : undefined;
    return { id: decodeURI(match[2]), ...(at ? { at } : {}) };
  } catch {
    return null;
  }
}

/**
 * The kind and id a destination names, when it is a `cawco:` URL;
 * null for any other destination. The kind is returned as written: whether
 * it is one the reader knows is the reader's to say. A session's moment
 * comes apart from its id, as `at`.
 */
export function parseReference(
  href: string
): { at?: string; id: string; kind: string } | null {
  const match = REFERENCE.exec(href);
  if (!match) {
    return null;
  }
  const kind = match[1] ?? "";
  if (kind === "session") {
    const linked = sessionAt(href);
    return linked && { kind, ...linked };
  }
  try {
    return { kind, id: decodeURI(match[2] ?? "") };
  } catch {
    return null;
  }
}

/** A whole text that is one reference: its markdown `[label](cawco:…)`, or its destination bare. */
const WHOLE_LINK = /^\[(?:\\.|[^\\\]\n])*\]\((cawco:[^()\s]+)\)$/u;

/** The destination `text` is when the whole of it is one link: a markdown `cawco:` link's, else the words. */
const destinationOf = (text: string): string => {
  const trimmed = text.trim();
  return WHOLE_LINK.exec(trimmed)?.[1] ?? trimmed;
};

/**
 * The kind and id `text` names when the whole of it is one reference
 * (pasted from a message or a tool result as a tool argument): its
 * markdown link or its destination bare. Null for any other text.
 */
export function referenceIn(
  text: string
): { at?: string; id: string; kind: string } | null {
  return parseReference(destinationOf(text));
}

/**
 * The session and moment `text` names when the whole of it is one link to a
 * session, in either form ({@link SESSION_LINK_PATTERN}); null for any other
 * text.
 */
export function sessionLinkIn(text: string): SessionLinked | null {
  return sessionAt(destinationOf(text));
}

/**
 * A session's CawCo link standing bare in written words, as a person pastes
 * it from a commit: at a line's start or after a space, its trailing
 * punctuation left out, and not inside another link's label.
 */
const BARE_SESSION =
  /(?<=^|\s)cawco:session\/[^\s<>()[\]`]*[^\s<>()[\]`.,;:!?'"*_~](?![^[\]\n]*\]\()/gmu;

/** `words` with each bare session link written as a link, so it draws as a session link does. */
export const linkBareSessions = (words: string): string =>
  words.replace(BARE_SESSION, (href) => markdownLink(href, href));

/**
 * The part of a reference's id a handle names a thing by (hub handles.ts):
 * the thing a part of something else stands on (a pin's, a change's and a
 * card's artifact, a step's session, a commit's and a file's place, a
 * to-do's task), else the id whole. A task's and a to-do's is the task's
 * own id (`tsk-12`), which task tools read in their project.
 */
export function referenceHandle(kind: string, id: string): string {
  switch (kind) {
    case "pin":
      return pinReference(id)?.artifact ?? id;
    case "change":
      return changeReference(id)?.artifact ?? id;
    case "decision":
      return decisionReference(id)?.artifact ?? id;
    case "step":
    case "commit":
    case "file":
      return referenceParts(id, 2)?.[0] ?? id;
    case "task":
    case "todo":
      return referenceParts(id, kind === "task" ? 2 : 3)?.[1] ?? id;
    default:
      return id;
  }
}

/**
 * The line every session's CawCo guidance carries: how to name anything
 * CawCo knows in what it writes, so the person sees the thing itself and
 * never its id.
 */
export const REFERENCE_GUIDANCE =
  "Name each session, task, card, pin or other CawCo thing by the link a tool result gave it, like `[Fix the tray](cawco:session/cockpit#5a167bde)`: the label is its title, the id stays in the destination.";
