/**
 * The words of the trigger router (hub triggers.ts): what a fresh session
 * for a project's thing reads (its brief, each later trigger, the list of
 * what the project held while nothing could start for it), and the hub's own
 * lines about it.
 */

/** A markdown link, its label kept. */
const MARKDOWN_LINK = /\[([^\]]*)\]\([^)]*\)/gu;

/** Where the rest of the project is read: the last line of everything a fresh session reads. */
const READ_THE_REST =
  "Read the rest with task_read, artifact_read, folder_read and find; the project's decisions are in decisions/<page>/log.md.";

/** One trigger as a session reads it: what happened, by whom and when, what changed, and the skill for it. */
export interface TriggerLines {
  /** When it happened, ISO. */
  at: string;
  /** What changed, verbatim: the comment, the pin's text, the event as data. */
  delta: string;
  /** The skill for its kind. */
  skill: string;
  /** What happened, one line with the thing's link. */
  what: string;
  /** Who did it: "you", a session's link, "the hub". */
  who: string;
}

/** The person, by any name a headline may already give them. */
const NAMES_THE_PERSON = /\b(the person|the owner|you)\b/iu;

/** A headline that already names a routine. */
const NAMES_A_ROUTINE = /\bthe routine\b/iu;

/** A sentence's closing full stop. */
const FULL_STOP = /\.$/u;

/**
 * What happened, with who did it appended only when the line does not
 * already say: blank, the hub, an actor `what` names, the person when
 * `what` names them, a routine when `what` names one.
 */
const headlineOf = (what: string, who: string): string => {
  const line = what.trim();
  const actor = who.trim();
  const said =
    actor === "" ||
    actor.toLowerCase() === "the hub" ||
    line.toLowerCase().includes(actor.toLowerCase()) ||
    (actor.toLowerCase() === "you" && NAMES_THE_PERSON.test(line)) ||
    (actor.toLowerCase().startsWith("the routine") &&
      NAMES_A_ROUTINE.test(line));
  return said ? line : `${line.replace(FULL_STOP, "")} (by ${actor}).`;
};

/** An ISO time as `YYYY-MM-DD HH:MM UTC`. */
const shortUtc = (at: string): string => {
  const time = new Date(at);
  return Number.isNaN(time.getTime())
    ? at
    : `${time.toISOString().slice(0, 16).replace("T", " ")} UTC`;
};

const linesOf = (trigger: TriggerLines): string =>
  [
    headlineOf(trigger.what, trigger.who),
    "",
    trigger.delta,
    "",
    `Follow the \`${trigger.skill}\` skill.`,
  ].join("\n");

/** One held trigger in the held list. */
interface HeldLine {
  at: string;
  delta: string;
  what: string;
  who: string;
}

/** A thing and what was held on it, for the held list. */
export interface HeldThing {
  held: HeldLine[];
  name: string;
}

/** How each answer reaches the person, the same for every fresh session. */
const WHERE_IT_GOES =
  "Record what you did on the thing itself: task_comment on a task, comment_reply on a pin, task_result on a routine's run. Ask the person with ask or a decision card. Keep your work to this thing: other sessions and the project's Caw conversation stay untouched.";

export const triggerWords = {
  /** A fresh session's title: what it handles, a link's label in its place. */
  title: (thing: string) => `Handle ${thing.replace(MARKDOWN_LINK, "$1")}`,
  /** A fresh session's brief: who it is, the trigger that started it, how it ends, and where the rest is read. */
  brief: (
    project: string,
    folder: string,
    thing: string,
    idleMinutes: number,
    trigger: TriggerLines
  ) =>
    [
      `The hub started you in ${project} (${folder}) to handle ${thing}.`,
      "",
      linesOf(trigger),
      "",
      WHERE_IT_GOES,
      `Later triggers on ${thing} come to you. You end after ${idleMinutes} idle minutes with no ask or delegate of yours pending; call finish_item when done sooner, its headline what you did.`,
      READ_THE_REST,
    ].join("\n"),
  /** A later trigger on its thing, to the session that lives on it. */
  again: (trigger: TriggerLines) => `[CawCo] ${linesOf(trigger)}`,
  /** The brief of the session that reads what the project held while nothing could start for it. */
  held: (
    project: string,
    folder: string,
    idleMinutes: number,
    skill: string,
    things: HeldThing[]
  ) =>
    [
      `You are a fresh session the hub started in ${project} (in ${folder}): these arrived while nothing could start for them (its triggers were off, it was past its spend cap, or none of its machines was online), and now a session can start. Nothing was started for any of them. Decide, thing by thing, what to act on now, what to start, and what to leave.`,
      "",
      ...things.flatMap((thing) => [
        `## ${thing.name}`,
        "",
        ...thing.held.flatMap((one) => [
          `- ${headlineOf(one.what, one.who)} (${shortUtc(one.at)})`,
          ...one.delta.split("\n").map((line) => `  ${line}`),
        ]),
        "",
      ]),
      `Follow the \`${skill}\` skill to weigh them.`,
      WHERE_IT_GOES,
      `You end after ${idleMinutes} idle minutes with no ask or delegate of yours pending; call finish_item when done sooner, its headline what you did.`,
      READ_THE_REST,
    ].join("\n"),
  /** The thing the held list is about: the project itself. */
  heldThing: (project: string) => `what ${project} held`,
  /** What came with a trigger, sent after a fresh session's brief. */
  carried: "What came with it.",
  /** The headline the hub writes on a fresh session it ended idle that wrote none. */
  endedIdle: (idleMinutes: number) =>
    `Ended after ${idleMinutes} idle minutes with nothing of its own pending.`,
  /** Why the person's writing on a task with no session on it starts nothing: the project's switch for it is off. */
  notHeard:
    "The project doesn't have a session read what the person writes on tasks, and no session is on this one.",
  /** Why a trigger was held: the project's triggers are off. */
  heldOff:
    "The project's triggers are off, so nothing started: it waits on the project until they are on.",
  /** Why a trigger was held: the project is past its spend cap. */
  heldCapped: (why: string) =>
    `Nothing started, as the project is past its spend cap (${why}): it waits on the project until the project is under its cap again, as the budget is raised or its period ends.`,
  /** Why a trigger was held: no machine the project's sessions start on is online. */
  heldNoMachine:
    "No machine of the project's is online to start a session on, so nothing started: it waits on the project until one comes online.",
  /** Why a session over its token cap was passed over for a trigger. */
  overCap: (tokens: number, cap: number, window: number) =>
    `over its token cap (${tokens} tokens of context, past ${cap} of its ${window}-token window)`,
  /** The hub's log line when a live owner was passed over. */
  passedOver: (session: string, why: string) =>
    `[triggers] ${session} was passed over: ${why}`,
} as const;
