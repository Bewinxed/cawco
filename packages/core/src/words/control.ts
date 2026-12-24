/**
 * Who directs a session (core controller.ts), in words: what `orchestrate`
 * answers and refuses, what the sessions a handover touches are told, the
 * approval it asks of the person, and what the dashboard's session menu and
 * header say.
 */

import { quote } from "@cawco/providers/quote";
import { sessionLink } from "../references";
import type { ControlTaken } from "../session-control";

/** A session as a sentence names it: its link, labelled by its title. */
interface Named {
  id: string;
  title: string;
}
const link = ({ id, title }: Named): string => sessionLink(id, title);

const sessions = (count: number): string =>
  count === 1 ? "1 session" : `${count} sessions`;

/** "a", "a and b", "a, b and c": every one, as each is acted on. */
const all = (names: readonly string[]): string =>
  names.length < 2
    ? names.join("")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

export const controlWords = {
  /* ---- what the agent reads ---- */

  /** `stop_delegate` and `interrupt_delegate` on a session the caller doesn't direct. */
  notYours: (target: string) =>
    `"${target}" is not yours to steer: you stop, interrupt and answer your delegates and the sessions you took charge of, and it is neither. Nothing was done.`,
  /** What `orchestrate` did, before its table. */
  took: (count: number) =>
    `You direct ${sessions(count)} from here: what each answers you, its failures, and its questions in turns you started come to you by themselves; handoff asks it. What the person asks one stays between them, and you get a note of it.`,
  /** The answer's second line, on the groups that brought more along. */
  along: (names: readonly Named[]) =>
    `${all(names.map(link))} came along: a group reports once, to one session.`,
  released: (names: readonly Named[]) =>
    `${all(names.map(link))} ${names.length === 1 ? "answers" : "answer"} to the person from here, and ${names.length === 1 ? "runs" : "run"} on.`,
  gave: (names: readonly Named[], to: Named) =>
    `${all(names.map(link))} ${names.length === 1 ? "answers" : "answer"} to ${link(to)} from here, open asks and queued work included.`,
  /** The heading of the files changed in more than one of the listed sessions' folders. */
  sharedHeading:
    "Changed in more than one folder, so the copies meet as they land:",
  /** One such file, by who works in each folder. */
  shared: (path: string, who: readonly string[]) => `- ${path}: ${all(who)}`,
  /** Who changed it in one folder: its one session, or the folder several share. */
  sharedBy: (titles: readonly string[], folder: string) =>
    titles.length === 1
      ? `“${titles[0]}”`
      : `one of the ${titles.length} in ${folder}`,
  sharedMore: (count: number) =>
    `- and ${count === 1 ? "1 more file" : `${count} more files`}: delegate_list with response_format detailed lists every one`,
  /** A folder several of the listed sessions work in: its changes, said once for all of them. */
  sharedFolder: (
    who: number,
    folder: string,
    machine: string,
    count: number,
    files: string
  ) =>
    `${who} of them work in one folder, ${folder} on ${machine}, where ${count === 1 ? "1 file is" : `${count} files are`} changed (${files}); git can't say by which.`,
  /** Where a listed session works and what it changed there. */
  worksIn: (folder: string) => `in ${folder}`,
  changedNone: "no files changed",
  changed: (count: number, files: string) =>
    `${count === 1 ? "1 file" : `${count} files`} changed: ${files}`,
  changedUnread: (why: string) => `its changed files were not read: ${why}`,

  /* ---- why nothing moved ---- */

  refusedSelf: "You can't direct yourself. Nothing was changed.",
  refusedInto: (one: Named) =>
    `“${one.title}” can't direct itself. Nothing was changed.`,
  refusedLoop: (one: Named, to: Named) =>
    `“${one.title}” is above “${to.title}”: it directs it, or a session it directs does, so “${to.title}” can't direct it. Nothing was changed.`,
  refusedGone: (one: Named) =>
    `“${one.title}” is over: no message reaches it again. Nothing was changed.`,
  refusedStopped: (one: Named) =>
    `“${one.title}” is stopped, so it can't direct anything until it runs again. Nothing was changed.`,
  refusedHubs: (one: Named) =>
    `“${one.title}” is a run CawCo started for itself (a routine, an event or a check), and reports to it. Nothing was changed.`,
  refusedItem: (to: Named) =>
    `“${to.title}” runs a delegated job and ends with it, so it can direct delegates alone; hand the others to a session that talks with the person. Nothing was changed.`,
  refusedNotYours: (one: Named) =>
    `“${one.title}” is not one you direct, so it is not yours to release or hand on. Nothing was changed.`,
  refusedRelease: (one: Named) =>
    `“${one.title}” is your delegate: its job reports to a session, never to the person. Hand it to another session with \`to\`, or stop it with stop_delegate. Nothing was changed.`,
  refusedBoth: "Give `release` or `to`, not both. Nothing was changed.",
  /** An approved take whose sessions another session took meanwhile. */
  refusedMoved: (one: Named) =>
    `“${one.title}” is directed by another session than the one the approval named, so nothing was changed. Call orchestrate again to ask with who directs it now.`,
  unreadApproval:
    "The approved orchestrate call does not read as this hub's orchestrate takes it, so nothing was changed. Call it again.",

  /* ---- what the sessions around it are told ---- */

  /** The note's line, in the transcript of the session told: what the person asked a session it directs. */
  personAskedLine: (session: string) => `You asked ${session} yourself`,
  /** Its body: what the person asked, and the first line of what they were answered. */
  personAsked: (session: Named, asked: readonly string[], answer: string) =>
    `The person asked ${link(session)}, which you direct, themselves: ${asked.map((text) => `“${quote(text)}”`).join(", ")}. It answered them: “${quote(answer)}”. This is for you to know; the reply is theirs.`,
  /** One more turn of it comes: what it reports is not its last word. */
  goesOn:
    "It still has work of its own running, or a wait open on its plan, and reports again when that ends.",
  takenLine: (count: number, by: string | null) =>
    by
      ? `${by} took over ${sessions(count)}`
      : `You took back ${sessions(count)}`,
  /** To the session that directed them. */
  taken: (names: readonly Named[], to: Named | null) =>
    `${all(names.map(link))} ${names.length === 1 ? "answers" : "answer"} to ${to ? link(to) : "the person"} from here: ${names.length === 1 ? "its" : "their"} reports and questions no longer reach you.`,
  handedLine: (count: number) => `Directs ${sessions(count)} from here`,
  /** To the session they were handed to, before the same table `orchestrate` answers. */
  handed: (by: Named | null, count: number) =>
    `${by ? link(by) : "The person"} handed you ${sessions(count)} to direct: what each answers you, its failures, and its questions in turns you started come to you by themselves; handoff asks it.`,

  /* ---- what the person reads ---- */

  /** The approval: the asker is on its head. */
  approval: (count: number) => `Take charge of ${sessions(count)}`,
  /** Whose each is, beside its title. */
  approvalFrom: (from: ControlTaken["from"]) =>
    from ? `Now directed by ${from.title}` : "Now directed by you",
  /** The session menu's item that opens the sessions it can be handed to, and the one that ends another's charge of it. */
  handTo: "Hand to",
  takeBack: "Take back",
  /** The row while either is on its way. */
  handing: "Handing over…",
  takingBack: "Taking back…",
  /** Either refused with no word of the hub's: what came of it (`hubRefusal`). */
  notMovedThen: "so it answers to whom it did. Try again.",
  /** The header's words before the link to the session that directs this one. */
  directedBy: "Directed by",
} as const;
