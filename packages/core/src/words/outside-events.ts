/**
 * What happened outside, as the line of a trigger on it says it to the
 * session that hears it and to the person reading that session's transcript
 * (hub event-routes.ts): "robinvale commented on elysiajs/eden#214." One line
 * for each kind of event a provider makes ({@link OutsideEventKind}), the
 * same on every service.
 */
import { namedAndMore } from "@cawco/providers/names";
import {
  OUTSIDE_EVENT_KINDS,
  type OutsideEventKind,
} from "@cawco/providers/provider";
import { quote } from "@cawco/providers/quote";
import { isOneOf } from "../one-of";
import { markdownLink } from "../references";

/** An event as its line reads it. */
export interface OutsideEvent {
  /** Who did it; null when the service did not say. */
  actor: string | null;
  /** What a review, checks, a label or a close says beside its words (providers `SourceEvent.data`). */
  data?: unknown;
  /** The item it happened to; null for an event on none. */
  item: { container: string; provider: string; ref: string } | null;
  kind: string;
  /** `github:<owner>/<repo>`, `conn:<connection>:<tool>`, `hook:<relay id>`. */
  source: string;
  title: string | null;
  /** Where it is read on its service. */
  url: string | null;
}

/** What would draw or link in a line of markdown. */
const MARKUP = /[[\]<>`]/gu;

/** A name from outside as a line says it: one line, cut, and drawn as plain text. */
const plain = (name: string): string => quote(name.replace(MARKUP, ""));

const field = (data: unknown, name: string): unknown =>
  typeof data === "object" && data !== null
    ? Reflect.get(data, name)
    : undefined;

/** The words `data` holds under `name`; empty when it holds none. */
const textIn = (data: unknown, name: string): string => {
  const value = field(data, name);
  return typeof value === "string" ? value : "";
};

/** An item by the name its service's people use: `owner/repo#12`, `group/project!7`; a Linear issue's identifier alone. */
const itemName = ({ item, source, url }: OutsideEvent): string => {
  const name = item
    ? `${item.provider === "linear" ? "" : item.container}${item.ref}`
    : source;
  return url ? markdownLink(name, url) : name;
};

/** `who` did `did` to the item, or it `was` when the service names no one. */
const by = (event: OutsideEvent, did: string, was: string): string =>
  event.actor
    ? `${plain(event.actor)} ${did} ${itemName(event)}`
    : `${itemName(event)} was ${was}`;

const commented = (event: OutsideEvent): string =>
  `${event.actor ? plain(event.actor) : "Someone"} commented on ${itemName(event)}`;

const opened = (event: OutsideEvent): string => by(event, "opened", "opened");

const reopened = (event: OutsideEvent): string =>
  `${itemName(event)} was reopened`;

/** How an issue was closed, after "was": fixed when a change closed it, else its service's reason. */
const closedAs = ({ data }: OutsideEvent): string => {
  switch (textIn(data, "closedAs")) {
    case "completed":
      return field(data, "closingPullRequest") || field(data, "closingCommit")
        ? "closed as fixed"
        : "closed as completed";
    case "not planned":
      return "closed as not planned";
    case "duplicate":
      return "closed as a duplicate";
    case "canceled":
      return "canceled";
    default:
      return "closed";
  }
};

const labeled = (event: OutsideEvent): string => {
  const label = textIn(event.data, "label");
  return `${itemName(event)} was labeled${label ? ` “${plain(label)}”` : ""}`;
};

const reviewed = (event: OutsideEvent): string => {
  switch (textIn(event.data, "state")) {
    case "APPROVED":
      return by(event, "approved", "approved");
    case "CHANGES_REQUESTED":
      return event.actor
        ? `${plain(event.actor)} asked for changes on ${itemName(event)}`
        : `Changes were asked for on ${itemName(event)}`;
    case "DISMISSED":
      return `A review of ${itemName(event)} was dismissed`;
    default:
      return by(event, "reviewed", "reviewed");
  }
};

const checked = (event: OutsideEvent): string => {
  if (textIn(event.data, "checks") === "green") {
    return `The checks passed on ${itemName(event)}`;
  }
  const given = field(event.data, "failed");
  const failed = (Array.isArray(given) ? given : []).flatMap((name: unknown) =>
    typeof name === "string" ? [plain(name)] : []
  );
  if (failed.length === 0) {
    return `The checks failed on ${itemName(event)}`;
  }
  const count = failed.length === 1 ? "A check" : `${failed.length} checks`;
  return `${count} failed on ${itemName(event)}: ${namedAndMore(failed)}`;
};

const LINES: Record<OutsideEventKind, (event: OutsideEvent) => string> = {
  "comment.created": commented,
  "discussion.created": (event) =>
    by(event, "started the discussion", "started"),
  "discussion_comment.created": commented,
  "issue.closed": (event) => `${itemName(event)} was ${closedAs(event)}`,
  "issue.labeled": labeled,
  "issue.opened": opened,
  "issue.reopened": reopened,
  item: ({ source }) => {
    const [, connection = "", ...tool] = source.split(":");
    return `${plain(tool.join(":"))} on ${plain(connection)} returned an item that is new or changed`;
  },
  "pr.checks": checked,
  "pr.closed": (event) => `${itemName(event)} was closed without merging`,
  "pr.merged": (event) => `${itemName(event)} was merged`,
  "pr.opened": opened,
  "pr.reopened": reopened,
  "review.submitted": reviewed,
};

export const outsideEventWords = {
  /** What happened, in a sentence; `task`, the link of the task the item is of. A webhook's own kind of event is said by its title. */
  line: (event: OutsideEvent, task?: string): string => {
    const said = isOneOf(OUTSIDE_EVENT_KINDS, event.kind)
      ? LINES[event.kind](event)
      : `${event.title ? `“${plain(event.title)}”` : "An event"} arrived through a webhook`;
    return task ? `${said}. Its task is ${task}.` : `${said}.`;
  },
} as const;
