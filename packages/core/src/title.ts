/**
 * What a session is called when nobody named it: its first user message,
 * cleaned. One implementation, because two would drift — the hub derives a
 * title from the first message it sees so `/api/instances` already carries the
 * name, and the dashboard derives one from the transcript it loads. If those
 * two cleanings disagreed by a character the label would visibly change under
 * the reader the moment the transcript arrived, which is the exact flash
 * deriving it on the hub is meant to remove.
 */

import { derivedName } from "@cawco/providers/derived-name";
import { readMarkerTag } from "./injected";
import { shortId } from "./short-id";
import { saidIn } from "./transcript-rules";

const COMMAND_OPEN = /<command-(?:message|name)>/u;
const COMMAND_CLOSE = /<\/command-(?:message|name)>/gu;

/**
 * What the harness echo of a slash command wraps: from the first
 * `<command-message>` or `<command-name>` to the nearest closing tag of
 * either after it. The same as
 * `/<command-(?:message|name)>([\s\S]*?)<\/command-(?:message|name)>/u`'s
 * first capture, in one pass: when the first opening tag has no close after
 * it no later one has either, so an unclosed tag ends the search. That
 * pattern scanned to the end from every unclosed opening tag, quadratic in
 * their number.
 */
const commandEcho = (raw: string): string | undefined => {
  const open = COMMAND_OPEN.exec(raw);
  if (!open) {
    return undefined;
  }
  const from = open.index + open[0].length;
  COMMAND_CLOSE.lastIndex = from;
  const close = COMMAND_CLOSE.exec(raw);
  return close ? raw.slice(from, close.index) : undefined;
};
const ANY_TAG = /<[^>]+>/gu;
const WHITESPACE_RUN = /\s+/gu;
/**
 * Where the attached files' and pictures' lines (core `attachedFileLine`,
 * `attachedPictureLine`) begin: a turn carries them after its typed words.
 * Everything from the first one to the end goes, not line by line, because a
 * harness's session list reports its first prompt folded onto one line and
 * cut short (claude's `firstPrompt`).
 */
const ATTACHED_MARK = /Attached (?:file: [~/]|picture: picture-[a-f0-9])/u;

/**
 * `raw` without its attached lines and the whitespace before them. Found as
 * the first mark, then the whitespace ahead of it trimmed: the same cut as
 * `/\s*Attached …[\s\S]*$/u` (`trimEnd` strips exactly `\s`), in one pass.
 * That pattern tried `\s*` from every space of a run and backtracked over
 * the rest of it, quadratic in the run: 100k spaces held the hub 2–4 s.
 */
const withoutAttached = (raw: string): string => {
  const at = raw.search(ATTACHED_MARK);
  return at === -1 ? raw : raw.slice(0, at).trimEnd();
};

/**
 * A session's first message as a title. A slash command's first message is the
 * harness echo, which wraps the invocation in `<command-message>` /
 * `<command-name>` — show the command, not the raw XML. Anything else has its
 * markup stripped and is folded onto one line, its sender's words alone
 * ({@link saidIn}): empty for a message CawCo wrote whole. A session another
 * session started or delegated to is named by its caller, so it never gets here.
 */
export function deriveTitleFromFirstMessage(raw: string): string {
  const command = commandEcho(raw)?.trim();
  // A file's or picture's line names what rode with the words, not what the session is about.
  const typed = withoutAttached(saidIn(raw));
  const cleaned = (command ?? typed.replace(ANY_TAG, " "))
    .replace(WHITESPACE_RUN, " ")
    .trim();
  return derivedName(cleaned);
}

/**
 * Whether message `raw` may name the session that reads it, by its own work:
 * the person's words, or a hand-off from one of `askers` (the sessions whose
 * work it does, by short id), its brief. Another session's word, or CawCo's
 * on its behalf (a report, an ask, a rule), is theirs.
 */
export const namesItsReader = (
  raw: string,
  askers: readonly string[]
): boolean => {
  const tag = readMarkerTag(raw);
  return (
    !tag || (tag.kind === "handoff" && askers.includes(tag.fields.short ?? ""))
  );
};

/**
 * What a session is called, wherever it is named — the tab strip, the session
 * header, the rail, the palette. One function so the tab and the header can
 * never disagree about which conversation the reader clicked.
 *
 * In order: a real title somebody or the harness gave it, then what it was
 * first asked to do, then the folder it works in. A session that has said
 * anything at all is never "untitled".
 */
export function resolveSessionTitle(input: {
  /** A named title: a custom one, or the harness's own summary. */
  title?: string | null;
  /** The first thing the session was asked, raw and still wrapped in markup. */
  firstMessage?: string | null;
  /** Where it works; its leaf names the session when nothing else can. */
  cwd?: string | null;
  /** The last resort, shortened — better than a word that says nothing. */
  id?: string | null;
}): string {
  const named = input.title?.trim();
  if (named) {
    return named;
  }

  const first = input.firstMessage?.trim();
  if (first) {
    const derived = deriveTitleFromFirstMessage(first);
    if (derived) {
      return derived;
    }
  }

  const leaf = (input.cwd ?? "").split("/").filter(Boolean).pop();
  if (leaf) {
    return leaf;
  }

  return input.id ? shortId(input.id) : "session";
}
