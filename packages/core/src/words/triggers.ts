/**
 * The words of the trigger router (hub triggers.ts): what a fresh session
 * for a project's thing reads (its brief, each later trigger, the list of
 * what the project held while nothing could start for it), and the hub's own
 * lines about it.
 */

/** A markdown link, its label kept. */
const MARKDOWN_LINK = /\[([^\]]*)\]\([^)]*\)/gu;

/** `text` with each markdown link's label in its place: what a title or a notice's line reads. */
export const plainOf = (text: string): string =>
  text.replace(MARKDOWN_LINK, "$1");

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

/** What came of a trigger beside its headline: what changed, and the skill for it. */
const detailOf = (trigger: TriggerLines): string =>
  [trigger.delta, "", `Follow the \`${trigger.skill}\` skill.`].join("\n");

const linesOf = (trigger: TriggerLines): string =>
  [headlineOf(trigger.what, trigger.who), "", detailOf(trigger)].join("\n");

/**
 * What each kind of trigger did to its thing, after the thing's name in the
 * title of the session the hub starts for it (hub trigger-event.ts
 * `EventKind`).
 */
const DID = {
  "routine-run": "run",
  "delegate-report": "report",
  "task-move": "moved",
  "inbound-event": "event",
  "person-request": "your request",
  "task-input": "comment",
  "fleet-watch": "stuck",
  connection: "signed in",
  decision: "decision",
  "project-setup": "setup",
  "view-request": "view request",
  "held-triggers": "held items",
} as const;

/** One held trigger in the held list. */
interface HeldLine {
  at: string;
  delta: string;
  /** What the person wrote of `delta`, as it stands there. */
  personSaid: string[];
  what: string;
  who: string;
}

/** A thing and what was held on it, for the held list. */
export interface HeldThing {
  held: HeldLine[];
  name: string;
}

/** Words of a held trigger as the held list writes them: each line past the first under its bullet. */
const heldText = (text: string): string => text.replaceAll("\n", "\n  ");

/** How each answer reaches the person, the same for every fresh session. */
const WHERE_IT_GOES =
  "Record what you did on the thing itself: task_comment on a task, comment_reply on a pin, task_result on a routine's run. Ask the person with ask or a decision card. Keep your work to this thing: other sessions and the project's Caw conversation stay untouched.";

export const triggerWords = {
  /** What happened, and who did it when the line does not say: the notice a fresh session's brief opens with. */
  headline: headlineOf,
  /** Who started an attempt no session did, and at which task (`task`, its link): the notice its brief opens with. */
  attempt: (task: string, person: boolean) =>
    person
      ? `Started from the board, for ${task}.`
      : `CawCo started this attempt, for ${task}.`,
  /** The routine whose run this is, and the task it does, each its link: the notice the run's brief opens with. */
  run: (routine: string, task: string) =>
    `The routine ${routine} started this run, for ${task}.`,
  /** Whose work a check the hub starts reads, by its link: the notice the reviewer's brief opens with. */
  check: (work: string) => `CawCo started this check, of ${work}.`,
  /**
   * A fresh session's title, where its trigger names none of its own: its
   * thing's name, a link's label in its place, and what happened to it
   * ("Fix the tray: new comment").
   */
  title: (thing: string, kind: keyof typeof DID) => {
    const plain = plainOf(thing);
    return `${plain.charAt(0).toUpperCase()}${plain.slice(1)}: ${DID[kind]}`;
  },
  /**
   * A fresh session's brief, after CawCo's notice of what happened (hub
   * work-items.ts `notice`, {@link triggerWords.headline}): what changed,
   * the skill for it, then who it is, how it ends, and where the rest is
   * read.
   */
  brief: (
    project: string,
    thing: string,
    idleMinutes: number,
    trigger: TriggerLines
  ) =>
    [
      detailOf(trigger),
      "",
      `The hub started you in ${project} to handle ${thing}. Once you know what it is about, name yourself for it with set_title.`,
      "",
      WHERE_IT_GOES,
      `Later triggers on ${thing} come to you. You end after ${idleMinutes} idle minutes with no ask or delegate of yours pending; call finish_item when done sooner, its headline your conclusion in one sentence.`,
      READ_THE_REST,
    ].join("\n"),
  /** A later trigger on its thing, to the session that lives on it. */
  again: (trigger: TriggerLines) => `[CawCo] ${linesOf(trigger)}`,
  /** The notice that opens the held list's session: why it was started. */
  heldNotice: (project: string) => `Held items for ${project}`,
  /** The brief of the session that reads what the project held while nothing could start for it, after {@link triggerWords.heldNotice}. */
  held: (
    project: string,
    idleMinutes: number,
    skill: string,
    things: HeldThing[]
  ) =>
    [
      `You are a fresh session the hub started in ${project}: these arrived while nothing could start for them (its triggers were off, it was past its spend cap, or none of its machines was online), and now a session can start. Nothing was started for any of them. Decide, thing by thing, what to act on now, what to start, and what to leave.`,
      "",
      ...things.flatMap((thing) => [
        `## ${thing.name}`,
        "",
        ...thing.held.flatMap((one) => [
          `- ${headlineOf(one.what, one.who)} (${shortUtc(one.at)})`,
          `  ${heldText(one.delta)}`,
        ]),
        "",
      ]),
      `Follow the \`${skill}\` skill to weigh them.`,
      WHERE_IT_GOES,
      `You end after ${idleMinutes} idle minutes with no ask or delegate of yours pending; call finish_item when done sooner, its headline your conclusion in one sentence.`,
      READ_THE_REST,
    ].join("\n"),
  heldText,
  /** The thing the held list is about: the project itself. */
  heldThing: (project: string) => `what ${project} held`,
  /** The kind of note a hub-started session's conclusion is, its last line (core harness.ts `ITEM_CONCLUDED`). */
  concludedKind: "Done",
  /** The headline the hub writes on a fresh session it ended idle that wrote none. */
  endedIdle: (idleMinutes: number) =>
    `Ended after ${idleMinutes} idle minutes with nothing of its own pending.`,
  /** Why the hub failed a fresh session: a message to it went unread past its idle spell, so no process will read it. `never`: it never ran a turn. */
  endedUnread: (idleMinutes: number, never: boolean) =>
    never
      ? `Never started after ${idleMinutes} minutes.`
      : `Stopped responding after ${idleMinutes} minutes.`,
  /** Why the person's writing on a task with no session on it starts nothing: the project's switch for it is off. */
  notHeard:
    "The project doesn't have a session read what the person writes on tasks, and no session is on this one.",
  /** Why a trigger was held: the project's triggers are off. */
  heldOff:
    "The project's triggers are off, so nothing started: it waits on the project until they are on.",
  /** Why a trigger was held: the session it is for was stopped, and hears it as it next runs. */
  heldStopped:
    "Its session is stopped and the project starts none by itself: it waits until that session runs again, or until the project's triggers are on.",
  /** Why a trigger was held: the project is past its spend cap. */
  heldCapped: (why: string) =>
    `Nothing started, as the project is past its spend cap (${why}): it waits on the project until the project is under its cap again, as the budget is raised or its period ends.`,
  /** Why a trigger was held: no machine the project's sessions start on is online. */
  heldNoMachine:
    "No machine of the project's is online to start a session on, so nothing started: it waits on the project until one comes online.",
  /** Why a trigger was held: the machine it would start on has yet to say whether it runs the harness. */
  heldChecking: (machine: string, harness: string) =>
    `${machine} hasn't said yet whether it can run ${harness}, so nothing started: it waits on the project until the machine has.`,
  /** Why an inbound event started nothing: no session that owns its item, nor one above it, is open, and no task's attempt that links it runs. */
  noOwner:
    "No open session is responsible for its item, so nothing started; it is recorded on the item.",
  /** What happened on an outside item (`what`), to a session that does not own it: the links of those that do, by whether each `opened` it or `took` it over. */
  ownedElsewhere: (
    { opened, took }: { opened: readonly string[]; took: readonly string[] },
    what: string
  ) => {
    const how = [
      ...(opened.length > 0 ? [`${opened.join(" and ")} opened`] : []),
      ...(took.length > 0 ? [`${took.join(" and ")} took over`] : []),
    ];
    return `An update on an item ${how.join(" and ")}: ${what}`;
  },
  /** What a continuation started for a trigger is told to do next, after its summary: `what`, the trigger's line. */
  continuedFor: (what: string) =>
    `${plainOf(what)} Read it in the attached trigger, as the skill it names says.`,
  /** The name of the text a continuation started for a trigger carries it in. */
  continuedTrigger: "trigger.md",
  /** Why a session over its token cap was passed over for a trigger. */
  overCap: (tokens: number, cap: number, window: number) =>
    `over its token cap (${tokens} tokens of context, past ${cap} of its ${window}-token window)`,
  /** Why a trigger that rode a session's continuation is back with its project: that one did not come. */
  notContinued: (why: string) =>
    `The session it is for couldn't go on from a summary: ${why}`,
  /** Why an inbound event waits: the session responsible for its item can't take it now. */
  waits: (session: string, why: string) =>
    `${session} can't take it now: ${why}`,
  /** The hub's log line when a live owner was passed over. */
  passedOver: (session: string, why: string) =>
    `[triggers] ${session} was passed over: ${why}`,
} as const;
