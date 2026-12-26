/**
 * A project's own things as an agent reads them: its folder,
 * its views, routines, inbound routes and polls, approved actions
 * and relays. Each by its name and the handle its tools take back
 * (handles.ts), each time as how long ago or how far ahead.
 */

import type { ApprovedActionView } from "@cawco/core/actions";
import { taskLink } from "@cawco/core/references";
import type { RelayView } from "@cawco/core/relays";
import { shortId, shortSha } from "@cawco/core/short-id";
import { routineToolWords } from "@cawco/core/words/routines";
import type {
  ConnectorPollView,
  EventRouteView,
  IngressView,
} from "../ingress-views";
import { PAYLOAD_MAX } from "../ingress-views";
import type { Presented } from "../mcp-tool";
import type {
  FolderListing,
  FolderPage,
  FolderPicture,
} from "../project-folder";
import type { RelayCreated } from "../relay-created";
import type { AttachedHanded } from "../task-attached";
import { ago, ahead, count, lines, listed, quote, valueExcerpt } from "./words";

/** A list line's mark, which a single answer says as its kind. */
const LIST_MARK = /^- /u;

type FolderRead = AttachedHanded | FolderListing | FolderPage | FolderPicture;

/** A picture's line, beside it: its path, what it is, its own size, and the size it is shown at when that is another. */
const pictureLine = ({ path, picture, size }: FolderPicture): string => {
  const { name, width, height, sent } = picture;
  const scaled = sent.width !== width || sent.height !== height;
  return `${path}: ${name}, ${width}×${height} px, ${size} bytes${scaled ? `; shown at ${sent.width}×${sent.height} px` : ""}${name === "GIF" ? "; its first frame" : ""}.`;
};

/** The picture itself, beside its words. */
const pictureShown = ({ picture }: FolderPicture) => [
  { data: picture.data, mimeType: picture.mimeType },
];

/**
 * `folder_read`: a file's words, a picture, or a folder's entries. A file
 * read in pages names, before its words, the bytes this page holds and where
 * the next one starts, so a cut answer never loses the way on.
 */
export const folderReadWords = (read: FolderRead): Presented => {
  if ("handed" in read) {
    return `${read.handed} is a file no reading shows, so it was copied to ${read.at}: open it there with your own tools.`;
  }
  if ("picture" in read) {
    return { text: pictureLine(read), pictures: pictureShown(read) };
  }
  if ("entries" in read) {
    return lines(
      read.entries.length === 0
        ? `${read.path || "The folder's root"} is empty.`
        : `${read.path || "The folder's root"}:`,
      read.entries.map(
        (entry) =>
          `- ${entry.path}${entry.kind === "folder" ? "/" : ""}${entry.size === undefined ? "" : ` (${entry.size} bytes)`}`
      ),
      read.truncated &&
        "The listing stopped at its cap: list a folder under it."
    );
  }
  if (read.offset === 0 && read.next === null) {
    return lines(`${read.path} (${read.size} bytes):`, read.content);
  }
  const end = read.next ?? read.size;
  return lines(
    `${read.path}, bytes ${read.offset} to ${end} of ${read.size}; ${read.next === null ? "the file's last page" : `the next page is offset ${read.next}`}:`,
    read.content
  );
};

/** `folder_read`'s whole record: a picture's bytes stand beside it as the picture, never in its JSON. */
export const folderReadDetailed = (read: FolderRead): Presented => {
  if (!("picture" in read)) {
    return JSON.stringify(read);
  }
  const { data: _shown, ...picture } = read.picture;
  return {
    text: JSON.stringify({ ...read, picture }),
    pictures: pictureShown(read),
  };
};

/** `folder_write`: committed, or proposed for the person. */
export const folderWrittenWords = (
  written:
    | { ok: boolean; path: string; sha: string }
    | { id: string; path: string; waiting: string }
): string =>
  "sha" in written
    ? `Committed ${written.path} (commit ${shortSha(written.sha)}).`
    : `Proposed: ${valueExcerpt(written, 600)}`;

/** `view_draft`. */
export const viewDraftedWords = (drafted: {
  dropped?: string[];
  note?: string;
  proposed?: { page: string; position: number | null };
  view: string;
}): string =>
  lines(
    `Drafted view ${drafted.view} for the person to keep or discard${drafted.proposed ? `, as a block on ${drafted.proposed.page}` : ""}.`,
    drafted.note
  );

/** `view_query`: the data a view's Query reads, as the view would. */
export const viewQueryWords = (data: unknown): string => JSON.stringify(data);

/** `event_route_delete`, `connector_poll_delete`. */
export const deletedWords =
  (what: string) =>
  (done: { deleted: boolean }): string =>
    done.deleted
      ? `Deleted the ${what}.`
      : `There was no such ${what} to delete.`;

const routeLine = (route: EventRouteView, now: number): string =>
  `- ${shortId(route.id)} · ${route.enabled ? "on" : "off"} · ${route.source}${route.kinds.length > 0 ? ` ${listed(route.kinds)}` : " any kind"}${route.author ? ` by ${route.author}` : ""}${route.label ? ` labelled ${route.label}` : ""}${route.branch ? ` on ${route.branch}` : ""}${route.regex ? ` matching /${route.regex}/ ${routineToolWords.regexReads(PAYLOAD_MAX / 1024)}` : ""} → routine ${shortId(route.routineId)} · ${route.lastDeliveryAt === null ? "nothing delivered yet" : `last delivered ${ago(route.lastDeliveryAt, now)}`}`;

const pollLine = (poll: ConnectorPollView, now: number): string =>
  `- ${shortId(poll.id)} · ${poll.enabled ? "on" : "off"} · ${poll.connection}:${poll.tool} every ${poll.intervalS} s · ${poll.polledAt === null ? "not called yet" : `called ${ago(poll.polledAt, now)}${poll.seen === null ? "" : `, ${count(poll.seen, "item")} seen`}`}${poll.reason ? ` · ${poll.reason}` : ""}`;

/** `event_route_list`: GitHub, GitLab and Gitea polling, the routes, the polls, the newest events. */
export const ingressWords = (view: IngressView): string => {
  const now = Date.now();
  return lines(
    `GitHub: ${view.github.state}${view.github.polledAt === null ? "" : ` Polled ${ago(view.github.polledAt, now)}.`}`,
    view.forges.map(
      (forge) =>
        `${forge.provider === "gitlab" ? "GitLab" : "Gitea"} on ${forge.host}: ${forge.state}${forge.polledAt === null ? "" : ` Polled ${ago(forge.polledAt, now)}.`}`
    ),
    view.routes.length === 0
      ? "No event routes."
      : lines(
          `${count(view.routes.length, "route")}:`,
          view.routes.map((route) => routeLine(route, now))
        ),
    view.connectorPolls.length === 0
      ? "No connector polls."
      : lines(
          `${count(view.connectorPolls.length, "connector poll")}:`,
          view.connectorPolls.map((poll) => pollLine(poll, now))
        ),
    view.events.length === 0
      ? "No inbound events yet."
      : lines(
          view.eventsMore > 0
            ? routineToolWords.eventsCut(view.eventsMore, view.eventsNext)
            : "Newest inbound events:",
          view.events.map(
            (event) =>
              `- ${event.kind} from ${event.source} ${ago(event.receivedAt, now)} · ${event.routedTo ? `to routine ${shortId(event.routedTo)}` : "routed to no routine"}${event.handledAt === null ? ", not handled yet" : ""}`
          )
        )
  );
};

/** `event_route_create` and `_update`. */
export const routeWords = (route: EventRouteView): string =>
  routeLine(route, Date.now()).replace(LIST_MARK, "Route ");

/** `connector_poll_list`. */
export const pollListWords = (polls: ConnectorPollView[]): string => {
  const now = Date.now();
  return polls.length === 0
    ? "No connector polls."
    : lines(
        `${count(polls.length, "connector poll")}:`,
        polls.map((poll) => pollLine(poll, now))
      );
};

/** `connector_poll_create` and `_update`. */
export const pollWords = (poll: ConnectorPollView): string =>
  pollLine(poll, Date.now()).replace(LIST_MARK, "Poll ");

const actionLine = (action: ApprovedActionView, now: number): string =>
  `- ${shortId(action.id)} · ${action.state} · ${action.connection}:${action.tool} ${quote(action.args)} · ${quote(action.reason)}${action.runAt === null ? "" : ` · runs ${ahead(action.runAt, now)}`}${action.taskId ? ` · for ${action.taskTitle === null ? action.taskId : taskLink(action.projectId, action.taskId, action.taskTitle)}${action.thenStage ? `, then ${action.thenStage}` : ""}` : ""}${action.error ? ` · ${action.error}` : ""}${action.result ? ` · result ${quote(action.result)}` : ""} · proposed ${ago(action.createdAt, now)}`;

/** `action_list`. */
export const actionListWords = ({
  actions,
  more,
  next,
}: {
  actions: ApprovedActionView[];
  more: number;
  next: number;
}): string => {
  const now = Date.now();
  return actions.length === 0
    ? "No approved actions."
    : lines(
        more > 0
          ? routineToolWords.actionsCut(more, next)
          : `${count(actions.length, "action")}, newest first; action_cancel takes the handle:`,
        actions.map((action) => actionLine(action, now))
      );
};

/** `action_propose`. */
export const actionProposedWords = (proposed: {
  id: string;
  said: string;
  state: string;
}): string => `Proposed ${shortId(proposed.id)}: ${proposed.said}`;

/** `action_cancel`. */
export const actionWords = (action: ApprovedActionView): string =>
  actionLine(action, Date.now()).replace(LIST_MARK, "Action ");

const relayLine = (relay: RelayView, now: number): string =>
  `- ${shortId(relay.id)} · ${relay.provider}${relay.repo ? ` ${relay.repo}` : ""} · ${relay.state}${relay.reason ? `: ${relay.reason}` : ""} · ${relay.publicUrl ?? "no public URL yet"}${relay.registered ? " · registered" : ""} · ${relay.lastDeliveryAt === null ? "nothing delivered yet" : `last delivered ${ago(relay.lastDeliveryAt, now)}`}`;

/** `relay_list`. */
export const relayListWords = (relays: RelayView[]): string => {
  const now = Date.now();
  return relays.length === 0
    ? "No relays."
    : lines(
        `${count(relays.length, "relay")}; relay_remove takes the handle:`,
        relays.map((relay) => relayLine(relay, now))
      );
};

/** `relay_create`: the relay, and the routes to propose for it. */
export const relayCreatedWords = (created: RelayCreated): string =>
  lines(
    relayLine(created.relay, Date.now()).replace(LIST_MARK, "Relay "),
    created.suggestedRoutes.routines.length > 0
      ? `${created.suggestedRoutes.note} Routes to propose (event_route_create) for ${created.suggestedRoutes.source}: ${listed(created.suggestedRoutes.routines.map((routine) => `${routine.name} ${shortId(routine.id)}`))}.`
      : created.suggestedRoutes.note
  );

/** `relay_remove`: the relay as it stands, and what came of its GitHub webhook. */
export const relayRemovedWords = (removed: {
  github: string;
  relay: RelayView;
}): string =>
  lines(
    relayLine(removed.relay, Date.now()).replace(LIST_MARK, "Relay "),
    removed.github
  );
