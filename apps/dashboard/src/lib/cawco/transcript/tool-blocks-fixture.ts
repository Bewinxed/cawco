/**
 * The calls an orchestrator's transcript draws as blocks
 * (ToolBlocks.stories.ts): what it delegated, what its delegates ask it for
 * and what it messaged, as the hub hands each to the dashboard, over the
 * parts' fleet (fleet.ts).
 */

import { REACH_ASK_TOOL, type ReachRight } from "@cawco/core/reach-rights";
import { sessionLink } from "@cawco/core/references";
import { MINUTE_MS } from "@cawco/core/time";
import {
  DELEGATES,
  SESSIONS,
  seedParts,
} from "#lib/design-board/parts/fleet.js";
import { idOf } from "../sidebar-fixture";
import { boardStore, patchBoardRows } from "../stores/board.svelte";
import { hearDelegateEvent } from "../stores/delegates.svelte";
import type { Message } from "../types";

/** The delegates whose asks the blocks draw. */
const ASKING = {
  /** Asks for what its parent can't grant. */
  personOnly: DELEGATES.asking,
  /** Asks for what its parent can grant as well. */
  either: idOf(50),
  /** Asked, and was allowed. */
  answered: idOf(51),
} as const;

const LINKS = "Open copied links in the preview tab";
const COMMENTS = "Keep a comment's words in the dashboard";
const VERSIONS = "Check which hubs in the fleet still stand at 0141";

/** A brief as an orchestrator writes one: markdown, its first paragraph longer than its folded lines on a phone. */
const BRIEF = [
  `**Invariant:** wherever a person writes a comment on an artifact, the words are written in the dashboard's own document. They survive a reload, and the artifact page's scripts can never read them. ${sessionLink(SESSIONS.idle, "Usage tracker cleanup")} found the first leak.`,
  "",
  "**Do:**",
  "",
  "1. Move the field out of the page's frame and into the panel.",
  "2. Keep `comment-field.svelte` as the one editor.",
  "3. Check it at 1440 and 390, light and dark.",
].join("\n");

const minutesAgo = (minutes: number): string =>
  new Date(Date.now() - minutes * MINUTE_MS).toISOString();

/** A `delegate` call that started `id`. */
const delegated = (id: string, title: string, minutes: number): Message => ({
  id: `blocks-${id}`,
  instanceId: SESSIONS.asking,
  type: "tool.handoff",
  content: "",
  timestamp: minutesAgo(minutes),
  metadata: {
    toolName: "mcp__cawco__delegate",
    toolInput: { title, type: "medium", harness: "claude", prompt: BRIEF },
    toolStatus: "success",
    handoffKind: "delegate",
    handoffBrief: BRIEF,
    delegateInstanceId: id,
    delegateTitle: title,
  },
});

export const DELEGATED = {
  working: delegated(DELEGATES.working, LINKS, 12),
  done: delegated(DELEGATES.done, COMMENTS, 34),
  personOnly: delegated(ASKING.personOnly, VERSIONS, 18),
  either: delegated(ASKING.either, LINKS, 9),
  answered: delegated(ASKING.answered, COMMENTS, 14),
};

const MESSAGE = [
  `**Rebase onto main first:** [Checkout returns 404 after payment](cawco:session/${SESSIONS.unread}) moved the route you read.`,
  "",
  "Then run the check once and report the commit.",
].join("\n");

/** A `handoff` call to session `target`, as it stands. */
const messaged = (
  key: string,
  target: string,
  toolStatus: "error" | "pending" | "success",
  toolResult?: string
): Message => ({
  id: `blocks-${key}`,
  instanceId: SESSIONS.asking,
  type: "tool.handoff",
  content: target,
  timestamp: minutesAgo(3),
  toolCallId: `toolu_blocks_${key}`,
  metadata: {
    toolName: "mcp__cawco__handoff",
    toolInput: { target, message: MESSAGE },
    toolStatus,
    toolResult,
    handoffKind: "handoff",
    handoffBrief: MESSAGE,
  },
});

export const MESSAGED = {
  sent: messaged(
    "sent",
    `cockpit#${SESSIONS.failed.slice(0, 8)}`,
    "success",
    `Handed to ${sessionLink(SESSIONS.failed, "Reconcile the ledger export")}, cockpit#51deb0a2 (cockpit on build-box). It reads it when its turn ends.`
  ),
  sending: messaged("sending", `cawco:session/${SESSIONS.idle}`, "pending"),
  refused: messaged(
    "refused",
    `cawco:session/${SESSIONS.away}`,
    "error",
    "nimbus-build-02 is offline, so nothing was sent. Send it again once the machine is back."
  ),
};

let eventId = 9100;
/** `delegate`'s reach ask for `right` on a session, as the hub publishes it. */
const asks = (
  delegate: string,
  right: ReachRight,
  at: string,
  onlyPerson: boolean,
  reason: string
): void => {
  eventId += 1;
  hearDelegateEvent({
    id: eventId,
    kind: "ask",
    createdAt: minutesAgo(2),
    instanceId: delegate,
    parentInstanceId: SESSIONS.asking,
    requestId: `reach-${delegate}`,
    requestKind: "tool",
    status: "pending",
    toolName: REACH_ASK_TOOL,
    payload: {
      input: {
        at: `cawco:session/${at}`,
        onlyPerson,
        reason,
        right,
        thing: `cawco:session/${at}`,
      },
    },
  });
};

let seeded = false;

/** Writes the blocks' delegates and their asks into the stores, once a runner. */
export function seedToolBlocks(): void {
  if (seeded) {
    return;
  }
  seeded = true;
  seedParts();
  const like = boardStore.instanceIndex.byId.get(DELEGATES.asking);
  if (like) {
    const row = (id: string, title: string) => ({
      ...like,
      harness: "claude" as const,
      id,
      sessionId: id,
      title,
    });
    patchBoardRows(
      [row(ASKING.either, LINKS), row(ASKING.answered, COMMENTS)],
      []
    );
  }
  asks(
    ASKING.personOnly,
    "copy",
    SESSIONS.long,
    true,
    `Its branch already holds the **version reader** I'd otherwise write again, and [Reconcile the ledger export](cawco:session/${SESSIONS.failed}) needs the same one.`
  );
  asks(
    ASKING.either,
    "message",
    SESSIONS.idle,
    false,
    "It owns the preview tab's address bar, and I need to know which links it already opens."
  );
  asks(
    ASKING.answered,
    "see",
    SESSIONS.failed,
    false,
    "Its report lists the comments it already moved."
  );
  eventId += 1;
  hearDelegateEvent({
    id: eventId,
    kind: "report",
    createdAt: minutesAgo(1),
    instanceId: DELEGATES.done,
    parentInstanceId: SESSIONS.asking,
    requestId: null,
    requestKind: null,
    status: null,
    toolName: null,
    payload: {
      body: "The comment field stands in the panel, and a reload keeps what was written.",
      failed: false,
      headline:
        "The comment field stands in the panel, and a reload keeps what was written.",
    },
  });
  eventId += 1;
  hearDelegateEvent({
    id: eventId,
    kind: "answer",
    createdAt: minutesAgo(1),
    instanceId: ASKING.answered,
    parentInstanceId: SESSIONS.asking,
    requestId: `reach-${ASKING.answered}`,
    requestKind: null,
    status: null,
    toolName: null,
    payload: { behavior: "allow" },
  });
}
