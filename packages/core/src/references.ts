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

/**
 * The kinds a reference can name. A new kind is added here and to the
 * dashboard's registry. A pin is named by its artifact and its number
 * (`<artifact>/<number>`: the number its pill shows, never reused), a
 * spot an update changed by its artifact and its anchor
 * (`<artifact>/<anchor>`: the selector or canvas element id the hub marked
 * it by, core comments.ts `ChangedItem`), a decision card by its artifact and its id (`<artifact>/<card>`), an
 * artifact by its id. A task by its project and its id
 * (`<project>/<task>`: a task's id is its project's own number, `tsk-12`),
 * a task's to-do by those and its id (`<project>/<task>/<td-3>`), a
 * session's plan by the session (`<session>`), one of its steps by the
 * session and the step's id (`<session>/<step>`); a routine, a project, a
 * machine and a workspace each by its own id. A commit and a file by the
 * place they are in and their own name (`<place>/<sha>`, `<place>/<path>`:
 * the place any handle a tool resolves to one, hub places.ts, as a work
 * item's id; the path the rest, slashes and all). What finished work made
 * outside CawCo (core linked.ts) by the work item that made it and the
 * address where it lives (`<item>/<url>`): a pull or merge request, an
 * issue or ticket, a sent message or post, a release or deploy.
 */
const REFERENCE_KINDS = [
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
  "change-request",
  "issue",
  "message",
  "release",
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

/** What an update changed on artifact `artifact` at `anchor`, labelled by what it is and says: its chip opens the panel at that spot, marked, with its comment's thread. */
export const changeLink = (
  artifact: string,
  anchor: string,
  label: string
): string => referenceLink("change", `${artifact}/${anchor}`, label);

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

/**
 * What work item `item` made outside CawCo (core linked.ts `NamedKind`),
 * living at `url`, labelled by its title: its chip shows its live state,
 * opens it where it lives, and holds its kind's acts.
 */
export const linkedLink = (
  kind: "change-request" | "issue" | "message" | "release",
  item: string,
  url: string,
  title: string
): string => referenceLink(kind, `${item}/${url}`, title);

/** File `path` in place `place`, labelled by its path: its chip opens the session that changed it. */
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

/** A change reference's id, `<artifact>/<anchor>`, read (the anchor is the rest: a selector may hold a slash); null when it is not one. */
export function changeReference(
  id: string
): { anchor: string; artifact: string } | null {
  const slash = id.indexOf("/");
  return slash > 0 && slash < id.length - 1
    ? { artifact: id.slice(0, slash), anchor: id.slice(slash + 1) }
    : null;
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

/** A linked reference's id, `<item>/<url>`, read (the address is the rest); null when it is not one. */
export function linkedReference(
  id: string
): { item: string; url: string } | null {
  const parts = referenceParts(id, 2);
  return parts ? { item: parts[0] ?? "", url: parts[1] ?? "" } : null;
}

/** A task reference's id, `<project>/<task>`, read; null when it is not one. */
export function taskReference(
  id: string
): { project: string; task: string } | null {
  const parts = referenceParts(id, 2);
  return parts ? { project: parts[0] ?? "", task: parts[1] ?? "" } : null;
}

/**
 * The kind and id a destination names, when it is a `cawco:` URL;
 * null for any other destination. The kind is returned as written: whether
 * it is one the reader knows is the reader's to say.
 */
export function parseReference(
  href: string
): { id: string; kind: string } | null {
  const match = REFERENCE.exec(href);
  if (!match) {
    return null;
  }
  try {
    return { kind: match[1], id: decodeURI(match[2]) };
  } catch {
    return null;
  }
}

/** A whole text that is one reference: its markdown `[label](cawco:…)`, or its destination bare. */
const WHOLE_LINK = /^\[(?:\\.|[^\\\]\n])*\]\((cawco:[^()\s]+)\)$/u;

/**
 * The kind and id `text` names when the whole of it is one reference
 * (pasted from a message or a tool result as a tool argument): its
 * markdown link or its destination bare. Null for any other text.
 */
export function referenceIn(text: string): { id: string; kind: string } | null {
  const trimmed = text.trim();
  return parseReference(WHOLE_LINK.exec(trimmed)?.[1] ?? trimmed);
}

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
    case "change-request":
    case "issue":
    case "message":
    case "release":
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
