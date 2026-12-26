/**
 * The calls an orchestrator's transcript draws as blocks
 * (ToolBlocks.stories.ts): what it delegated, what its delegates ask it for
 * and what it messaged, as the hub hands each to the dashboard, over the
 * parts' fleet (fleet.ts).
 */

import {
  parseReportMarker,
  reportFrom,
  reportMarker,
} from "@cawco/core/injected";
import type { DelegateAnswerer } from "@cawco/core/protocol";
import { REACH_ASK_TOOL, type ReachRight } from "@cawco/core/reach-rights";
import { sessionLink } from "@cawco/core/references";
import { shortId } from "@cawco/core/short-id";
import { MINUTE_MS } from "@cawco/core/time";
import { usabilityFeedbackWords } from "@cawco/core/words/usability-feedback";
import { workWords } from "@cawco/core/words/work";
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
  /** Asked, and I allowed it. */
  answered: idOf(51),
  /** Asked, and I refused it. */
  denied: idOf(52),
  /** Asked, and stopped at its budget before any answer. */
  ended: idOf(53),
  /** Asked, and its orchestrator allowed it. */
  granted: idOf(54),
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
  ended: delegated(ASKING.ended, VERSIONS, 21),
};

const SEE_WHY = "Its report lists the comments it already moved.";

/** A line the hub put into the orchestrator's transcript for a delegate. */
const peer = (
  key: string,
  type: "user.delegate_ask" | "user.peer",
  content: string,
  metadata: Message["metadata"]
): Message => ({
  id: `blocks-peer-${key}`,
  instanceId: SESSIONS.asking,
  type,
  content,
  timestamp: minutesAgo(2),
  metadata,
});

/** `delegate`'s reach ask as its parent's transcript holds it. */
const asked = (
  key: "answered" | "denied" | "either" | "ended" | "granted"
): Message =>
  peer(
    key,
    "user.delegate_ask",
    `reach_ask: the right to see session Reconcile the ledger export (${SESSIONS.failed.slice(0, 8)}). Why: ${SEE_WHY}`,
    {
      askLabel: COMMENTS,
      askRequestId: `reach-${ASKING[key]}`,
      peerSession: ASKING[key],
    }
  );

/** A report as the hub sends it and the transcript reads it back. */
const reported = (
  key: string,
  delegate: string,
  title: string,
  body: string,
  { failed = false, headline }: { failed?: boolean; headline?: string } = {}
): Message => {
  const read = parseReportMarker(
    `${reportMarker(`${title}#${shortId(delegate)}`, failed, false, headline)}${reportFrom(sessionLink(delegate, title))}\n\n${body}`
  );
  return peer(key, "user.peer", read?.body ?? "", {
    peerName: `${read?.name}#${read?.short}`,
    peerSession: read?.session,
    reportHeadline: read?.headline,
    reportKind: read?.failed ? "failed" : "report",
  });
};

export const PEERS = {
  report: reported(
    "report",
    DELEGATES.done,
    COMMENTS,
    `**The comment field stands in the panel**, and a reload keeps what was written. ${sessionLink(SESSIONS.idle, "Usage tracker cleanup")} found the first leak.`
  ),
  reportFailed: reported(
    "report-failed",
    ASKING.ended,
    VERSIONS,
    "It ran 45 of its 45 minutes, so the hub stopped it.",
    { failed: true }
  ),
  headlined: reported(
    "headlined",
    ASKING.either,
    LINKS,
    "Every hub in the fleet reads a stored version now.",
    {
      headline: `Two hubs still stand at 0141; ${sessionLink(SESSIONS.failed, "Reconcile the ledger export")} moves them.`,
    }
  ),
  either: asked("either"),
  answered: asked("answered"),
  denied: asked("denied"),
  ended: asked("ended"),
  granted: asked("granted"),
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

/** An `artifact_create` call for `title`, as it stands. */
const made = (
  key: string,
  toolStatus: "error" | "success",
  toolResult: string
): Message => ({
  id: `blocks-${key}`,
  instanceId: SESSIONS.asking,
  type: "tool.use",
  content: "mcp__cawco__artifact_create",
  timestamp: minutesAgo(3),
  toolCallId: `toolu_blocks_${key}`,
  metadata: {
    toolName: "mcp__cawco__artifact_create",
    toolInput: {
      ask: "Judge the ledger's empty state",
      does: "judge",
      kind: "component",
      name: "ledger-empty",
      title: "Ledger, empty",
    },
    toolStatus,
    toolResult,
  },
});

/** Any other call, as it stands. */
const called = (
  key: string,
  toolName: string,
  toolInput: Record<string, unknown>,
  toolStatus: "error" | "success",
  toolResult: string
): Message => ({
  id: `blocks-${key}`,
  instanceId: SESSIONS.asking,
  type: "tool.use",
  content: toolName,
  timestamp: minutesAgo(3),
  toolCallId: `toolu_blocks_${key}`,
  metadata: { toolName, toolInput, toolStatus, toolResult },
});

/** A delegate the hub refused to start: no session came of it, so it is a row of its own. */
const delegateRefused: Message = {
  ...called(
    "delegate-refused",
    "mcp__cawco__delegate",
    {
      title: "Read the ledger's exports",
      type: "reader",
      prompt: BRIEF,
    },
    "error",
    `${workWords.mayStartOnly("high", ["advisor", "browser"])} ${usabilityFeedbackWords.refusalLine}`
  ),
  type: "tool.handoff",
};
if (delegateRefused.metadata) {
  delegateRefused.metadata.handoffKind = "delegate";
  delegateRefused.metadata.handoffBrief = BRIEF;
}

/** My message its session never read: mine to send again. */
export const UNDELIVERED: Message = {
  id: "blocks-undelivered",
  instanceId: SESSIONS.asking,
  type: "user",
  content: "Leave the ledger's old export where it is until Thursday.",
  timestamp: minutesAgo(2),
  state: "failed",
  metadata: {
    sendFailed: `nimbus-build-02 went offline before ${sessionLink(SESSIONS.asking, "this session")} read it.`,
  },
};

export const MESSAGED = {
  inputsRefused: messaged(
    "inputs-refused",
    `cawco:session/${SESSIONS.idle}`,
    "error",
    `${workWords.inputsNotTheirs(sessionLink(SESSIONS.idle, "Usage tracker cleanup"))} ${usabilityFeedbackWords.refusalLine}`
  ),
  shortRefused: messaged(
    "short-refused",
    `cawco:session/${SESSIONS.long}`,
    "error",
    "It ended an hour ago."
  ),
  linksRefused: called(
    "links-refused",
    "mcp__cawco__artifact_show",
    { id: "ledger-empty", title: "Ledger, empty" },
    "error",
    `${sessionLink(SESSIONS.failed, "Reconcile the ledger export")} made it, and ${sessionLink(SESSIONS.unread, "Checkout returns 404 after payment")} holds it now. Read it there:\n\n\`\`\`sh\ncawco tool artifact_read --id ledger-empty --render\n\`\`\``
  ),
  delegateRefused,
  commandFailed: called(
    "command-failed",
    "Bash",
    {
      command: "bun run typecheck",
      description: "Check the types",
    },
    "error",
    "Exit code 2\nsrc/ledger/export.ts(41,7): error TS2322: Type 'string | undefined' is not assignable to type 'string'."
  ),
  commandRan: called(
    "command-ran",
    "Bash",
    { command: "git status --short", description: "See what changed" },
    "success",
    " M src/ledger/export.ts"
  ),
  editFailed: called(
    "edit-failed",
    "Edit",
    {
      file_path: "/home/me/cockpit/src/ledger/export.ts",
      old_string: "const rows = read();",
      new_string: "const rows = await read();",
    },
    "error",
    "<tool_use_error>String to replace not found in file.\nString: const rows = read();</tool_use_error>"
  ),
  artifactRefused: made(
    "artifact-refused",
    "error",
    "src/ledger/Empty.stories.ts exports no story named Empty, so nothing was made. Its stories: Loading, Failed."
  ),
  artifactMade: made(
    "artifact-made",
    "success",
    "Opened [Ledger, empty](cawco:artifact/6b0f7a52-3c1e-4a57-9f0e-2d1c8b7a4e90) in the panel."
  ),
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
    `nimbus-build-02 is offline, so nothing was sent. Send it again once the machine is back.\n\n${usabilityFeedbackWords.refusalLine}`
  ),
};

let eventId = 9100;
/** `delegate`'s reach ask for `right` on a session, as the hub publishes it. */
const asks = (
  delegate: string,
  right: ReachRight,
  at: string,
  onlyPerson: boolean,
  reason: string,
  status: "pending" | "withdrawn" = "pending"
): void => {
  eventId += 1;
  const ask = {
    id: eventId,
    kind: "ask" as const,
    createdAt: minutesAgo(2),
    instanceId: delegate,
    parentInstanceId: SESSIONS.asking,
    requestId: `reach-${delegate}`,
    requestKind: "tool" as const,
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
  };
  hearDelegateEvent({ ...ask, status: "pending" });
  if (status === "withdrawn") {
    hearDelegateEvent({ ...ask, status });
  }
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
      [
        row(ASKING.either, LINKS),
        row(ASKING.answered, COMMENTS),
        row(ASKING.denied, COMMENTS),
        row(ASKING.granted, COMMENTS),
        {
          ...row(ASKING.ended, VERSIONS),
          status: "error" as const,
          lastError:
            "The hub stopped this item at its budget: it ran 45 of its 45 minutes.",
        },
      ],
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
  asks(ASKING.answered, "see", SESSIONS.failed, false, SEE_WHY);
  asks(ASKING.denied, "see", SESSIONS.failed, false, SEE_WHY);
  asks(ASKING.granted, "see", SESSIONS.failed, false, SEE_WHY);
  asks(ASKING.ended, "see", SESSIONS.failed, false, SEE_WHY, "withdrawn");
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
  const answers: [string, "allow" | "deny", DelegateAnswerer][] = [
    [ASKING.answered, "allow", "person"],
    [ASKING.granted, "allow", "session"],
    [ASKING.denied, "deny", "person"],
  ];
  for (const [delegate, behavior, by] of answers) {
    eventId += 1;
    hearDelegateEvent({
      id: eventId,
      kind: "answer",
      createdAt: minutesAgo(1),
      instanceId: delegate,
      parentInstanceId: SESSIONS.asking,
      requestId: `reach-${delegate}`,
      requestKind: null,
      status: null,
      toolName: null,
      payload: { behavior, by },
    });
  }
}
