/**
 * The one shape every trigger on a project's thing takes (tsk-310; the
 * router is triggers.ts), with the kinds of trigger and the skill each
 * names. Below both caw.ts and triggers.ts, which each read it.
 */
import type { SendPayload } from "@cawco/core/protocol";
import type { Thing } from "@cawco/core/triggers";
import type { OwnSaid, TaskPiece } from "./db/stored-types";

/** What a send carries besides its words: pictures (base64) and attachments. */
export type Carried = Pick<SendPayload, "attachments" | "images">;

/** The system origin's name of the hub's word to a session about its project's thing (core `NeutralOrigin`, triggers.ts). */
export const PROJECT_ORIGIN = "project";

/**
 * The skill each kind of event names in its send's context line: the how-to
 * for that kind (packages/hub/skills/), which the conversation loads when it
 * reads it.
 */
export const EVENT_SKILLS = {
  "routine-run": "project-routine-run",
  "delegate-report": "project-delegate-report",
  "task-move": "project-task-move",
  "inbound-event": "project-inbound-event",
  "person-request": "project-person-request",
  "task-input": "project-task-input",
  "fleet-watch": "project-fleet-watch",
  connection: "project-connection",
  decision: "project-decision",
  "project-setup": "project-setup",
  "view-request": "project-view",
  "held-triggers": "project-held-triggers",
} as const;

/** What kind of event a send to the project's conversation is ({@link EVENT_SKILLS}). */
export type EventKind = keyof typeof EVENT_SKILLS;

/** Whether `kind`, as a held trigger's row keeps it, is an event's. */
export const isEventKind = (kind: string): kind is EventKind =>
  Object.hasOwn(EVENT_SKILLS, kind);

/**
 * One trigger on a thing of a project: what happened, to which thing, what
 * changed, who did it, when, and its kind.
 */
export interface TriggerEvent {
  /** When it happened; now when left out. */
  at?: Date;
  /** The session that did it, when one did: it is never told of its own act. */
  by?: string;
  /** Pictures and files that came with it. */
  carried?: Carried;
  /** What changed, verbatim: the comment, the pin's text, the event as data. */
  delta: string;
  /**
   * The project whose switch and spend cap a start answers to, when it is
   * not the thing's own: a fleet-watch cause kept in the Fleet project is
   * woken only while the stuck session's own project would start one.
   */
  gate?: string;
  /** When what an inbound one says happened outside, ms: an owner is told only of what happened since the item is its own (triggers.ts). Left out where the service didn't say. */
  happened?: number;
  /** The stored event an inbound one says (db ingress.ts): its door says it again should it be handed back (triggers.ts `sentBack`). */
  inbound?: string;
  /** Its kind: the skill it names (caw.ts `EVENT_SKILLS`). */
  kind: EventKind;
  /**
   * How the session its thing is its own hears it, now or as it next runs,
   * when that is not `delta`. Left out, it is sent as the person's words
   * when `who` is "you", else as the hub's word.
   */
  own?: OwnSaid;
  /**
   * What the person wrote of `delta`, each passage as it stands there (core
   * `NeutralUserMessage.personSaid`), a routine's own prompt with it; left
   * out, none of it is theirs.
   */
  personSaid?: string[];
  /** What the person wrote on its task that it carries, `delta` its words: held on the project, each comment says so on the task (core held-sends.ts), and what a brief on the task says is let go of (task-writing.ts). */
  pieces?: TaskPiece[];
  /** The event route that delivered it: its mode wins. */
  route?: string;
  /** The routine whose run or report it is: its mode wins, and a send names it (its origin). */
  routine?: string;
  /**
   * Its caller keeps it until someone has it, and lets go of it here: called
   * in the step that records who does (the send to a session, the brief of
   * the one started for it, the row that holds it on its project), so a hub
   * that ends anywhere has it kept or has it handed on, never neither.
   */
  taken?: () => void;
  /**
   * An inbound event's: the task that links its item, whose running attempt
   * hears it when no session owns the item.
   */
  task?: string;
  /** The thing, and how a reader names it, its link included. */
  thing: Thing & { name: string };
  /**
   * The name a fresh session started for it takes, in plain words, when its
   * kind's own (core words/triggers.ts `title`: the thing's name and what
   * happened to it) says less than its caller knows: the stuck session
   * fleet watch is on.
   */
  title?: string;
  /** What happened, one line with the thing's link. */
  what: string;
  /** Who did it: "you", a session's link, "the hub"; empty when `what` says all that is known of it. */
  who: string;
}
