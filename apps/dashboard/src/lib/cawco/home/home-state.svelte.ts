/**
 * What the home says, as one model both of its places read: the phone's
 * home page and the wide screen's sidebar draw the same groups from here.
 *
 * - Status: the hub and the machines, in one line.
 * - Needs you: every ask parked on the operator (a session's permission or
 *   question) and every artifact waiting on the operator (core
 *   artifact-needs.ts), one row per conversation that holds them; every
 *   task waiting on him by itself (hub needs-rows.ts); and what no
 *   conversation holds (a lost machine, a pairing, a sign-in that ended),
 *   newest first by the moment the hub raised it (`raisedAt`).
 * - Working: every session mid-turn (the tab's icon reads it).
 * - Seen: what "ended since you last looked" means (`endedUnseen`), the
 *   unread mark of the sidebar's Recent list (recent.svelte.ts), and Done,
 *   the archive that takes a session off it (`archive`).
 */

import type { ApprovedActionView } from "@cawco/core/actions";
import { archiveRefusal } from "@cawco/core/archive";
import type { ProjectCap } from "@cawco/core/areas";
import type { ArtifactKind } from "@cawco/core/artifact-kinds";
import type { ArtifactReason, ArtifactStop } from "@cawco/core/artifact-needs";
import { detach } from "@cawco/core/detach";
import type { FleetWatchNotice } from "@cawco/core/fleet-watch";
import type { PairingRequest, WaitingMachine } from "@cawco/core/hub-auth";
import type { Install } from "@cawco/core/install";
import { machineLabel } from "@cawco/core/machine-names";
import type { NeedsRow, NeedsRowTask } from "@cawco/core/needs-rows";
import type { WaitingOffer } from "@cawco/core/project-conversation";
import {
  projectAt as projectHolding,
  railParentOf,
  topsIn,
} from "@cawco/core/project-membership";
import { questionsOf } from "@cawco/core/question";
import type { RelayJourneyView } from "@cawco/core/stream-relay";
import type { TailnetHttps } from "@cawco/core/tailnet-https";
import { resolveSessionTitle } from "@cawco/core/title";
import { contactWords, MACHINE_LOST_MS } from "@cawco/core/words/contact";
import { lfsWords } from "@cawco/core/words/lfs";
import { mcpWords } from "@cawco/core/words/mcp";
import { offerWords } from "@cawco/core/words/offers";
import { outsiderWords } from "@cawco/core/words/outsiders";
import { presenceWords } from "@cawco/core/words/presence";
import { sidebarWords } from "@cawco/core/words/sidebar";
import { STREAM_RELAY_WORDS } from "@cawco/core/words/stream-relay";
import { tailnetWords } from "@cawco/core/words/tailnet";
import { untrack } from "svelte";
import { dueValue } from "#lib/platform/due-text.svelte.js";
import { hub } from "#lib/platform/hub.js";
import {
  HUB_UNREACHABLE,
  HubUnreachable,
  hubData,
  hubRefusal,
  unreachable,
  unreachedAnswer,
} from "#lib/platform/hub-read.js";
import { unlessSame } from "#lib/platform/unless-same.js";
import { epochOf } from "../board.svelte";
import { connect, INSTALL_PARAM } from "../connect/installs.svelte";
import { buildConvergence } from "../convergence";
import { connectionStore, type HubState } from "../hub/socket.svelte";
import { pairingRequests, waitingMachines } from "../hub-auth.svelte";
import { askOpens, isDelegateOf, landingOf, movedAt } from "../landing";
import { type BoardRow, conversationHref } from "../links";
import { machineVerdict, syncWordsAt } from "../machine-verdict";
import { type MarkHue, markHue } from "../mark";
import { asksHere, onPhone, person, rowAsks } from "../person.svelte";
import { stageLabel } from "../project-tasks";
import type { ProjectRow } from "../projects";
import { folderOf } from "../projects";
import { servedNeeds } from "../served-needs";
import { onRow } from "../session-acts.svelte";
import { sessionLabel } from "../session-name";
import { asksStore } from "../stores/asks.svelte";
import { boardStore, isFailed, servedBoard } from "../stores/board.svelte";
import { mcpServersStore } from "../stores/mcp-servers.svelte";
import { movesStore } from "../stores/moves.svelte";
import { needsStore } from "../stores/needs.svelte";
import { projectsStore } from "../stores/projects.svelte";
import { relayStore } from "../stores/relay.svelte";
import type { BlockedRequest } from "../stores/sessions.svelte";
import { storedStore } from "../stores/stored.svelte";
import { tailnetStore } from "../stores/tailnet.svelte";
import { tickersStore } from "../stores/tickers.svelte";
import { toolUpdatesStore } from "../stores/tool-updates.svelte";
import type { ToolItem } from "./ToolNeedsRow.svelte";
import { toolNeedsOf } from "./tool-needs";

/* ── Seen, on the hub ──────────────────────────────────────────────────
   What "ended since you last looked" means is the owner's looking on
   any device: each session and run carries `seenAt` from the hub, and
   every dashboard hears it change on the frames it already reads. Every
   time read against it is the hub's too (`endedAt`): no device's clock,
   and no machine's, is ever compared with the hub's. */

/** One mark this dashboard made that the hub has not yet echoed back. */
interface SeenMark {
  /** The hub's stamp of the mark, once its answer is in: the `seenAt` its echo carries. */
  at?: number;
  /** Tells this mark from a later one on the same row. */
  mark: number;
  /** The end it marked seen, on the hub's clock (`endedAt`). */
  through: number;
  /** A look the hub did not take: sent again once it is connected again (`sendUnsent`). */
  unsent?: boolean;
}

/**
 * The marks this dashboard made that the hub has not yet echoed back, held
 * as one value replaced on every change: a mark comes and goes with a
 * person's look or archive, never with the hub's traffic, and `seenAt` is
 * asked of every listed row, so each row reads this one signal rather than
 * a signal of its own per mark kind.
 *
 * - `seen`: what this dashboard marked seen. A look is marked in the moment
 *   it happens; an archive once the hub has taken it, so the row leaves
 *   its unread mark on the hub's answer rather than a frame later. Each goes once
 *   the row's `seenAt` reaches the hub's stamp of it, so a later change on
 *   the hub (an unarchive on another device) is never masked.
 * - `cleared`: what this dashboard unarchived: the `seenAt` the row still
 *   carried. The row counts as never seen while its `seenAt` is that; once
 *   the hub's frame changes it, the entry lapses.
 */
let marks = $state.raw({
  seen: new Map<string, SeenMark>(),
  cleared: new Map<string, number>(),
});
let seenMarks = 0;

/** The marks after `change`, as a new value: what reads them wakes. */
function moveMarks(
  change: (seen: Map<string, SeenMark>, cleared: Map<string, number>) => void
): void {
  const { seen, cleared } = marks;
  change(seen, cleared);
  marks = { seen, cleared };
}

/** When the owner last looked at it or archived it, on any device. */
const seenAt = (row: BoardRow): number => {
  const seen = epochOf(row, "seenAt");
  return marks.cleared.get(row.id) === seen
    ? 0
    : Math.max(seen, marks.seen.get(row.id)?.through ?? 0);
};

/**
 * Drops each mark the hub has echoed: the row's `seenAt` has reached the
 * hub's stamp of it, or the row is gone. Called on the hub's answer and
 * on every change to the rows (`HomeState`'s effect).
 */
function settleSeen(): void {
  const echoed = [...marks.seen].filter(([id, mark]) => {
    if (mark.at === undefined) {
      return false;
    }
    const row = boardStore.instanceIndex.byId.get(id);
    return !row || epochOf(row, "seenAt") >= mark.at;
  });
  if (echoed.length > 0) {
    moveMarks((seen) => {
      for (const [id] of echoed) {
        seen.delete(id);
      }
    });
  }
}

/**
 * Tells the hub sessions were seen, archived or
 * unarchived, and resolves with its stamp (null for an unarchive). A
 * refusal is thrown in the hub's sentence, with the row's own id taken out
 * of it: it is said on that row.
 */
async function postSeen(
  ids: string[],
  kind: "archive" | "look" | "unarchive"
): Promise<number | null> {
  const { at } = await hubData(hub.api.seen.post({ ids, kind }), (refused) => {
    if (unreachedAnswer(refused.response)) {
      return new HubUnreachable(HUB_UNREACHABLE);
    }
    let { message } = hubRefusal(refused);
    for (const id of ids) {
      message = message.replaceAll(`${id}: `, "");
    }
    return new Error(message);
  });
  return at;
}

/**
 * Records that the reader has a conversation in front of them, ended: seen
 * through the end it shows now, on the hub's clock, in the moment it is
 * looked at (a turn that ends while the mark is on its way is news again).
 */
export function markOpened(id: string): void {
  seenMarks += 1;
  const mark = seenMarks;
  const row = boardStore.instanceIndex.byId.get(id);
  const through = (row && endedAt(row)) ?? 0;
  moveMarks((seen, cleared) => {
    seen.set(id, { mark, through });
    cleared.delete(id);
  });
  sendLook(id, mark);
}

/**
 * Tells the hub of the look `mark` on `id`. The reader did look, so a look
 * the hub did not take stays marked here and goes again once the hub is
 * connected again (`sendUnsent`). Taken back, the row was news again, the
 * tab in front marked it again at once, and each mark the hub did not
 * answer logged an error, as fast as the dashboard could refuse it, for as
 * long as the hub was down (a hub restarting: transcript-holds). No answer
 * is the hub away, and says nothing; the hub refuses no look, so a refusal
 * is a fault, said once.
 */
function sendLook(id: string, mark: number): void {
  /** The mark, while it is still this look's. */
  const ours = (): SeenMark | undefined => {
    const held = marks.seen.get(id);
    return held?.mark === mark ? held : undefined;
  };
  postSeen([id], "look").then(
    (at) => {
      const held = ours();
      if (held && at !== null) {
        moveMarks((seen) => {
          seen.set(id, { mark, through: held.through, at });
        });
      }
      settleSeen();
    },
    (error: unknown) => {
      const held = ours();
      if (!held) {
        return;
      }
      // Read by `sendUnsent` alone, so set in place: no row wakes for it.
      held.unsent = true;
      if (!unreachable(error)) {
        console.error("[cawco] marking seen failed:", error);
      }
    }
  );
}

/** Every look the hub did not answer, sent again: called as the hub is connected again. */
function sendUnsent(): void {
  for (const [id, held] of marks.seen) {
    if (held.unsent) {
      held.unsent = false;
      sendLook(id, held.mark);
    }
  }
}

/**
 * Done: takes sessions off the sidebar's Recent list without opening
 * them, until the person writes to it again (the hub's `doneAt`). Only what
 * `home.archivable` allows is ever offered; the hub holds the same rule
 * (core `archiveRefusal`). Each is asked on its own: its row says
 * "Archiving…" and leaves Recent on the hub's answer, and one the hub
 * refuses stays, its reason under it, while the others go.
 */
export function archive(ids: string[]): void {
  for (const id of ids) {
    const row = boardStore.instanceIndex.byId.get(id);
    const through = (row && endedAt(row)) ?? 0;
    detach(
      onRow(
        id,
        "Archiving…",
        async () => {
          const at = await postSeen([id], "archive");
          seenMarks += 1;
          const mark = seenMarks;
          moveMarks((seen, cleared) => {
            seen.set(id, { mark, through, at: at ?? undefined });
            cleared.delete(id);
          });
          settleSeen();
          // One the board no longer lists leaves on the hub's answer too.
          await storedStore.olderMoved(id);
        },
        () => archive([id])
      ),
      "onRow"
    );
  }
}

/**
 * Puts an archived session back on Recent: the hub clears its `seenAt`
 * and leaves keep-alive as it is. As archive's, the row moves on the hub's
 * answer, and a refusal stays on it.
 */
export function unarchive(rows: BoardRow[]): void {
  for (const row of rows) {
    detach(
      onRow(
        row.id,
        "Unarchiving…",
        async () => {
          const was = epochOf(row, "seenAt");
          await postSeen([row.id], "unarchive");
          moveMarks((seen, cleared) => {
            cleared.set(row.id, was);
            seen.delete(row.id);
          });
        },
        () => unarchive([row])
      ),
      "onRow"
    );
  }
}

/* ── One clock for every age on the home ──────────────────────────── */

let tick = $state(Date.now());
/** Whether the app started the clock ({@link startHome}). */
let ticking = $state(false);

/**
 * The minute-grained now every wait and elapsed time reads. Until the app
 * starts it, and on the server, it is the time as it is read, never the
 * module's load: a canvas's frame and a server render read their own moment,
 * and a reader in an effect reads it again once the clock starts.
 */
export const clock = {
  get now(): number {
    return ticking ? tick : Date.now();
  },
};

/** Ticks {@link clock} every 15 s from now on. Returns its stop. */
function startClock(): () => void {
  tick = Date.now();
  ticking = true;
  const ticker = setInterval(() => {
    tick = Date.now();
  }, 15_000);
  return () => {
    clearInterval(ticker);
    ticking = false;
  };
}

/* ── Shapes ────────────────────────────────────────────────────────── */

export interface AskItem {
  /** What it asks, in plain words. */
  ask: string;
  /** Where the session runs. */
  cwd: string;
  /** The session that asked; it is answered there. */
  instanceId: string;
  isQuestion: boolean;
  key: string;
  kind: "ask";
  /** Its machine: the name the fleet gives it and the daemon's `platform-arch` fingerprint (OsMark). */
  machine: { name: string; os: string };
  machineId: string;
  /**
   * The session whose pane draws the ask when it is not its own (a delegate
   * type proposal): the row opens that session; null otherwise.
   */
  origin: string | null;
  /** machine · project */
  place: string;
  /** The project it runs in, named as the rail names it, with its mark's hue; null outside any. */
  project: ProjectMarking | null;
  /** When the hub parked it, ms epoch. */
  raisedAt: number | undefined;
  request: BlockedRequest["request"];
  /** Its machine is offline: it still stands, and answering waits for it. */
  stale: boolean;
  title: string;
}

/** A project past its spend cap: once, until its period ends or the cap is raised. */
interface CapItem {
  cap: ProjectCap;
  href: string;
  key: string;
  kind: "cap";
  place: string;
  raisedAt: undefined;
  title: string;
}

/**
 * An approved action waiting on you (actions.ts on the hub): one exact call
 * to approve or deny, or one that failed or whose call may or may not have
 * happened, to read and remove.
 */
interface ActionItem {
  action: ApprovedActionView;
  /** The project's page, at the task when it has one. */
  href: string;
  key: string;
  kind: "action";
  place: string;
  /** Its project, named and marked as the rail marks it. */
  project: ProjectMarking | null;
  raisedAt: number;
  title: string;
}

/**
 * Fleet watch telling you about a session (core `FleetWatchNotice`): a
 * triage said so, its project's Caw is off, or its deletion keeps failing.
 * Its first line names the session, its second says why (the notice's
 * body). It opens the session while the board holds its row; a notice that
 * outlived its row (a deleted conversation) is titled by the notice and
 * opens nothing, since the session has no page. It leaves once you write to
 * it or it moves on.
 */
interface WatchItem {
  cwd: string;
  /** The session's page; none once the board holds no row for it. */
  href?: string;
  instanceId: string;
  key: string;
  kind: "watch";
  machineId: string;
  notice: FleetWatchNotice;
  place: string;
  raisedAt: number;
  title: string;
}

/**
 * An offer of the hub's waiting on your answer (core `WaitingOffer`): Build
 * or Not now on a project's design system, Dismiss on an LFS server the
 * project never declared. It leaves once answered. It opens where it is
 * about: the task that raised the design offer, or the project's settings.
 */
interface OfferItem {
  href: string;
  key: string;
  kind: "offer";
  offer: WaitingOffer;
  place: string;
  /** Its project, named and marked as the rail marks it. */
  project: ProjectMarking | null;
  raisedAt: number;
  title: string;
}

/**
 * HTTPS on the hub machine's tailnet name, while a step of the person's
 * stands in its way (core tailnet-https.ts): the first such step, said in
 * one line with its one button. The hub checks again on its own; once the
 * step is taken the row ticks (`done`) for a moment, then leaves.
 */
interface TailnetItem {
  done: boolean;
  key: string;
  kind: "tailnet";
  place: string;
  raisedAt: undefined;
  tailnet: TailnetHttps;
  title: string;
}

/**
 * The consent step: this computer telling CawCo when the person is at it
 * (its CawCo agent's report, else Chromium's Idle Detection) and showing
 * what needs them as a desktop notification (presence.ts), while either is
 * still to ask (person.svelte.ts `rowAsks`: on a phone, notifications
 * alone) and the row wasn't put away
 * with Skip, which is a no, remembered. Its notice says why and what the
 * person gets, what is read and what never is; Allow is the yes: it turns
 * the agent's report on, or asks the browser. Nothing reports before it.
 * Once allowed the row ticks (`done`) for a moment, then leaves.
 */
interface DeskItem {
  /** This computer's CawCo agent, by its machine's name, whose report Allow turns on; null when the browser asks, or none can. */
  agent: string | null;
  done: boolean;
  idle: boolean;
  key: string;
  kind: "desk";
  notify: boolean;
  place: string;
  raisedAt: undefined;
  title: string;
  /** No agent here and no Idle Detection (Safari, Firefox, Brave): the row says this browser can't. */
  unavailable: boolean;
}

/**
 * The stream relay's guided journey (hub relay-journey.ts), while it asks:
 * set up from Caw's setup card, Settings › Browsers or a take-over through a
 * domain, and not yet live and proven from outside, nor put away with Later
 * or Done for now. Drawn as the journey's card itself (RelayJourney `row`);
 * once proven while this page stood, its tick, until the next open.
 */
interface RelayItem {
  done: boolean;
  journey: RelayJourneyView;
  key: string;
  kind: "relay";
  place: string;
  raisedAt: undefined;
  title: string;
}

/**
 * A device asking to pair (hub hub-auth.ts): approved here, it runs the
 * fleet as you. Its code is the one on that device's screen.
 */
interface PairingItem {
  href: string;
  key: string;
  kind: "pairing";
  place: string;
  raisedAt: number;
  request: PairingRequest;
  title: string;
}

/** A machine waiting to be admitted (hub hub-auth.ts): admitted, it joins the fleet. */
interface AdmissionItem {
  href: string;
  key: string;
  kind: "admission";
  machine: WaitingMachine;
  place: string;
  raisedAt: number;
  title: string;
}

/**
 * A machine the hub lost (hub machine-contact.ts): nothing heard from it for
 * `MACHINE_LOST_MS` with sessions on it. Nothing here acts on it: the
 * machine does, and the item leaves once it answers.
 */
interface LostMachineItem {
  /** The hub runs on it: what stopped is its agent (core `contactWords`). */
  hub: boolean;
  key: string;
  kind: "machine";
  /** How long it has been silent, in whole minutes, as the hub said it lost. */
  minutes: number;
  /** Its name, as the fleet says it. */
  name: string;
  place: string;
  raisedAt: number;
  title: string;
}

/**
 * An install of a machine that failed or was lost (hub installs.ts): it
 * opens Add machine's window on its outcome, where it is acted on.
 */
interface InstallItem {
  href: string;
  install: Install;
  key: string;
  kind: "install";
  place: string;
  raisedAt: number;
  title: string;
}

/**
 * A project's task waiting on you, as the hub says (its stage is of kind
 * `you`, or its last session failed): it opens the task, its deliverable and
 * the way to act on it first.
 */
interface TaskItem {
  href: string;
  key: string;
  kind: "task";
  place: string;
  /** Its project, named and marked as the rail marks it. */
  project: ProjectMarking | null;
  /** When the task last changed, ms epoch: how long it has waited. */
  raisedAt: number;
  /** Why it waits on you: its review, a failed attempt, or two kept copies of a file. */
  reason: NeedsRowTask["waits"];
  /** Its stage, as the board names it. */
  stage: string;
  taskId: string;
  title: string;
}

/**
 * An artifact waiting on you (core artifact-needs.ts): a page to pick on, a
 * canvas or component canvas to judge, picks or comments written and not
 * sent, an agent's answer on a pin not looked at. It opens its session with
 * the artifact in its panel at its first pending stop; its Send sends what
 * is unsent; its Not now puts it away until it is raised again.
 */
export interface ArtifactItem {
  artifactId: string;
  artifactKind: ArtifactKind;
  /** Its title, as its panel and Files name it. */
  artifactTitle: string;
  /** Where the session runs. */
  cwd: string;
  /** Opens its session with the artifact in its panel at `stop`. */
  href: string;
  /** The session whose panel holds it. */
  instanceId: string;
  key: string;
  kind: "artifact";
  /** Its machine: the name the fleet gives it and the daemon's `platform-arch` fingerprint (OsMark). */
  machine: { name: string; os: string };
  machineId: string;
  /** A decision page: its Send is its own, at its foot, and the row stands none. */
  ownSend: boolean;
  /** Its reasons, strongest first. */
  pending: ArtifactReason[];
  place: string;
  /** The project it runs in, named as the rail names it, with its mark's hue; null outside any. */
  project: ProjectMarking | null;
  raisedAt: number;
  /** Its machine is offline: it still stands, and Send waits for it. */
  stale: boolean;
  stop: ArtifactStop;
  /** Its ask: what the person does there, in their words. */
  title: string;
  /** What Send sends now. */
  unsent: number;
}

/**
 * The hub's sign-in to a fleet MCP server that ended without the person
 * (hub fleet-mcp.ts `#end`, the server's `auth.ended`): its tools are off in
 * every session. It opens Configure › MCP servers, where its row's Sign in
 * signs in again; the provider's words stand under Show details. It leaves
 * once the server is signed in again or removed.
 */
interface McpItem {
  href: string;
  key: string;
  kind: "mcp";
  place: string;
  raisedAt: number;
  server: string;
  title: string;
  /** Why it ended, in the provider's words. */
  why: string;
}

/**
 * A conversation with things waiting on you in it: a top-level session
 * (asks `conversationOf`) and every question, permission and open pick its
 * delegates at any depth put to you, newest first. Its composer holds them
 * all, so its row opens it with the newest up there.
 */
export interface ConversationItem {
  /** Where it runs: its mark's hue, the seed every list uses. */
  cwd: string;
  /** The conversation's own session. */
  instanceId: string;
  items: WaitingItem[];
  key: string;
  kind: "conversation";
  machineId: string;
  /** The project it runs in, named as the rail names it, with its mark's hue; null outside any. */
  project: ProjectMarking | null;
  /** When its newest item was raised, ms epoch: its place in the list. */
  raisedAt: number;
  /** Every machine its items wait on is offline: it still stands, and answering waits. */
  stale: boolean;
  title: string;
  /** How many things wait on you in it: each ask, and each pick still open on its pages. */
  waiting: number;
}

/** What a conversation holds for you: a session's ask, or an artifact's picks. */
export type WaitingItem = AskItem | ArtifactItem;

/** One row of Needs you: a conversation with what waits on you in it, or a thing no conversation holds. */
export type NeedsEntry = NeedsItem | ConversationItem;

/** How many things wait on you among `items`: each ask, and each pick still open on each artifact (one at least). */
export const waitingIn = (items: readonly WaitingItem[]): number =>
  items.reduce(
    (sum, item) =>
      sum +
      (item.kind === "ask"
        ? 1
        : Math.max(
            1,
            item.pending.reduce(
              (left, one) => left + one.asked - one.answered,
              0
            )
          )),
    0
  );

/**
 * How many things wait on him in Needs you, as its head and Caw's badge
 * count them: each conversation by its count, every other row one.
 */
export const askCount = (entries: readonly NeedsEntry[]): number =>
  entries.reduce(
    (sum, entry) => sum + (entry.kind === "conversation" ? entry.waiting : 1),
    0
  );

export type NeedsItem =
  | ToolItem
  | McpItem
  | CapItem
  | ActionItem
  | WatchItem
  | OfferItem
  | TailnetItem
  | DeskItem
  | RelayItem
  | PairingItem
  | AdmissionItem
  | InstallItem
  | LostMachineItem
  | TaskItem;

/** An offer's row key, title and where it opens: the task that raised a design offer, or the project's settings. */
const offerFacts = (
  offer: WaitingOffer
): { href: string; key: string; title: string } => {
  const at = `/project/${encodeURIComponent(offer.projectId)}`;
  switch (offer.kind) {
    case "design":
      return {
        href: `${at}?task=${encodeURIComponent(offer.taskId)}`,
        key: `offer:design:${offer.projectId}`,
        title: offerWords.designTitle,
      };
    case "lfs-refused":
      return {
        href: `${at}?view=settings`,
        key: `offer:lfs-refused:${offer.projectId}:${offer.endpoint}`,
        title: lfsWords.refusedTitle,
      };
    case "outsider":
      return {
        href: at,
        key: `offer:outsider:${offer.projectId}:${offer.itemId}`,
        title: outsiderWords.title(offer.ref, offer.actor),
      };
  }
};

/**
 * Where an ask opens, its card's and a wide screen's landing alike: the
 * session whose pane draws it, else the session that asked.
 */
const askView = (item: AskItem): string =>
  askOpens({ instanceId: item.instanceId, originInstanceId: item.origin });

/* ── Naming ────────────────────────────────────────────────────────── */

export const instanceTitle = (row: BoardRow): string =>
  resolveSessionTitle({ title: row.title, cwd: row.cwd, id: row.id });

/** Whether `row` sits under the session `top`, at any depth. */
const under = (row: BoardRow, top: string): boolean => {
  const seen = new Set<string>();
  let parent = row.parentInstanceId;
  while (parent && !seen.has(parent)) {
    if (parent === top) {
      return true;
    }
    seen.add(parent);
    parent = boardStore.instanceIndex.byId.get(parent)?.parentInstanceId;
  }
  return false;
};

/**
 * What a project's Caw is on now, as its row in the sidebar says it beside
 * Caw's mark, under its project's name (the owner's pick, 2026-12-13: the
 * row says what Caw is on now), the first of:
 *
 * - its own focus: the title it set (the hub's instructions to it,
 *   delegation-tools.ts `CAW_TITLE`), or the person's rename; a title that
 *   says only "Caw" or the project's name is no focus;
 * - the work it runs: its newest running delegate's title (a task's
 *   attempt is one);
 * - the newest ask of its, or of its delegates, waiting on the person;
 * - the project's newest task (core `ProjectRow.newestTask`);
 * - with none of them, that it is free for an ask (`sidebarWords.cawFree`).
 */
const cawTitle = (row: BoardRow, project: ProjectRow): string => {
  const own = row.title?.trim() ?? "";
  const said = own.toLocaleLowerCase();
  if (
    own &&
    (row.titleSource === "owner" ||
      (said !== "caw" && said !== project.name.trim().toLocaleLowerCase()))
  ) {
    return own;
  }
  const [running] = boardStore.runningInstances
    .filter((one) => under(one, row.id))
    .sort((a, b) => epochOf(b, "createdAt") - epochOf(a, "createdAt"));
  if (running) {
    return instanceTitle(running);
  }
  const [asked] = [
    ...asksStore.blocked.filter((one) => one.instanceId === row.id),
    ...asksStore.asksUnder(row.id),
  ].sort((a, b) => (b.request.raisedAt ?? 0) - (a.request.raisedAt ?? 0));
  if (asked) {
    return asked.request.presentation.summary;
  }
  return project.newestTask ?? sidebarWords.cawFree;
};

/**
 * A session's title as its row in the sidebar's lists says it (Recent,
 * Projects): a project's Caw by what it is on now ({@link cawTitle}),
 * every other session by its own ({@link instanceTitle}).
 */
export const railTitle = (row: BoardRow): string => {
  const project = row.projectId
    ? projectsStore.project(row.projectId)
    : undefined;
  return project?.conversationInstanceId === row.id
    ? cawTitle(row, project)
    : instanceTitle(row);
};

export const machineName = (machineId: string): string => {
  const machine = boardStore.machines.find((m) => m.machineId === machineId);
  return machine ? machineLabel(machine.hostname) : machineId;
};

/**
 * A workspace checkout is named `<project>-<8 hex>`: the hex is an id and
 * nobody reads ids, so the project's own name is what shows.
 */
const WORKSPACE_ID = /-[0-9a-f]{8}$/u;

/**
 * The project whose place holds the folder most closely (core `projectAt`),
 * else its leaf without a workspace id: what a stored transcript, which has
 * no row to name its project, is named by.
 */
function projectOf(machineId: string, cwd: string | null | undefined): string {
  const folder = cwd ?? "";
  const project = projectHolding(projectsStore.projects, {
    machineId,
    cwd: folder,
  });
  return (
    project?.name ??
    (folder.split("/").filter(Boolean).pop() ?? "").replace(WORKSPACE_ID, "")
  );
}

/**
 * The project a row lists in: its tree's, the one the hub wrote on the
 * session at the top of its chain of parents (tree.ts `topsIn`), as the
 * rail places it; undefined while that session has none.
 */
function rowProject(row: BoardRow): ProjectRow | undefined {
  const top = topsIn(boardStore.instanceIndex.byId)(row);
  return top.projectId
    ? projectsStore.projects.find((project) => project.id === top.projectId)
    : undefined;
}

/** The project a session lists in, by name, as the rail places it; undefined for one in none or not on the board. */
export function sessionProjectName(id: string): string | undefined {
  const row = boardStore.instanceIndex.byId.get(id);
  return row ? rowProject(row)?.name : undefined;
}

/**
 * The project a row is named by ({@link rowProject}), else the folder of
 * the session at the top of its chain.
 */
export function projectOfRow(row: BoardRow): string {
  const project = rowProject(row);
  if (project) {
    return project.name;
  }
  const top = topsIn(boardStore.instanceIndex.byId)(row);
  return projectOf(top.machineId, top.cwd);
}

/** A project as a row names it: its name and the hue its mark wears in the rail. */
export interface ProjectMarking {
  hue: MarkHue;
  name: string;
}

/**
 * The project a place is in, with its mark's hue: a fleet project's is the
 * rail's (`markHue(folderOf(project))`), a bare folder's its own path's.
 */
function projectAt(
  machineId: string,
  cwd: string | null | undefined
): ProjectMarking | null {
  const folder = cwd ?? "";
  const project = projectHolding(projectsStore.projects, {
    machineId,
    cwd: folder,
  });
  if (project) {
    return { name: project.name, hue: markHue(folderOf(project)) };
  }
  const name = projectOf(machineId, cwd);
  return name ? { name, hue: markHue(folder) } : null;
}

/** A row's project with its mark's hue ({@link rowProject}), else its top's place's. */
function projectMarkOfRow(row: BoardRow): ProjectMarking | null {
  const project = rowProject(row);
  if (project) {
    return { name: project.name, hue: markHue(folderOf(project)) };
  }
  const top = topsIn(boardStore.instanceIndex.byId)(row);
  return projectAt(top.machineId, top.cwd);
}

/** "project on machine". */
function placeOf(machineId: string, cwd: string | null | undefined): string {
  const where = projectOf(machineId, cwd);
  return where
    ? `${where} on ${machineName(machineId)}`
    : machineName(machineId);
}

function placeOfRow(row: BoardRow): string {
  const where = projectOfRow(row);
  return where
    ? `${where} on ${machineName(row.machineId)}`
    : machineName(row.machineId);
}

/** When a session last moved: its pulse, else the hub's own update time. */
export function lastAt(row: BoardRow): number {
  return movedAt(row, boardStore.pulseAt(row.id));
}

/**
 * When a session's last turn ended, or it failed, whatever it is doing now:
 * the end {@link endedAt} says once it is idle.
 */
function endOf(row: BoardRow): number | undefined {
  if (isFailed(row)) {
    return epochOf(row, "updatedAt");
  }
  return row.turnEndedAt ? epochOf(row, "turnEndedAt") : undefined;
}

/**
 * When a session last ended, on the hub's clock as
 * `seenAt` is; `undefined` while it works or waits on the reader. A
 * session: the end of its turn as the hub took it (`turnEndedAt`), or for
 * a failed one the hub's last change to its row. A pulse's time is its
 * machine's clock, so it is never read here.
 */
function endedAt(row: BoardRow): number | undefined {
  const end = endOf(row);
  if (end === undefined) {
    return;
  }
  return isFailed(row) || asksStore.activityOf(row.id) === "idle"
    ? end
    : undefined;
}

/**
 * It ended and the owner has seen it or archived it since (`seenAt` at or
 * after the end): what Unarchive is offered for. A session still running
 * (idle between turns included) has only ended a turn, never itself, so it
 * is never archived.
 */
export function archivedRow(row: BoardRow): boolean {
  if (row.status === "running" || row.status === "starting") {
    return false;
  }
  const ended = endedAt(row);
  return ended !== undefined && ended <= seenAt(row);
}

/**
 * It ended after the owner last saw it: news. The one rule for both sides
 * of "seen" — Recent marks exactly these unread, and a conversation in front of
 * the owner is marked seen exactly when it is one of these.
 */
export function endedUnseen(row: BoardRow): boolean {
  // A session seen through its last end is no news, whatever it is doing
  // now: asked first, so the board's hundreds of rows at rest never ask
  // what their sessions are doing, and held per row while the row and the
  // marks are the ones it was asked of.
  const marksThen = seenThrough.get(row);
  if (marksThen === marks) {
    return false;
  }
  const end = endOf(row);
  if (end === undefined || end <= seenAt(row)) {
    seenThrough.set(row, marks);
    return false;
  }
  const ended = endedAt(row);
  return ended !== undefined && ended > seenAt(row);
}

/**
 * Each session row found seen through its last end, with the marks it was
 * read against: a row is replaced whole when it moves, and the marks when
 * any of them does, so either one moving asks again.
 */
const seenThrough = new WeakMap<BoardRow, typeof marks>();

/** When each working session joined Working this stint (see `working`). */
const enteredWorking = new Map<string, number>();

/**
 * Work another session started: a delegate, Caw's work or an agent's
 * check, which only ever nests under the session that started it (tree.ts
 * `standsAlone`), or any session under a parent the fleet holds. The one
 * test the rail's lists and the tabs' counts both read.
 */
export const isDelegate = (row: BoardRow): boolean =>
  isDelegateOf(row, (id) => boardStore.instanceIndex.byId.has(id));

/* ── The machines ──────────────────────────────────────────────────── */

interface MachineException {
  machineId: string;
  /** What is wrong, in a word or two ("behind hub"); said on the machine's
      own row, so it never names the machine again. */
  text: string;
}

/**
 * What is wrong with a machine, in a word or two; `null` when nothing is.
 * Read in this order, the first that says something: unreachable; its sync
 * (until one lands it knows no fleet denials and starts nothing, whatever
 * its harnesses say); its harness CLIs refused; its sign-ins; its build
 * behind the hub's; the fleet rows it could not apply. All but its status
 * and build are its verdict ({@link machineVerdict}): the served board's until the
 * socket's first snapshot, made from its own row after.
 */
function exceptionOf(
  machine: (typeof boardStore.machines)[number]
): string | null {
  if (machine.status !== "online") {
    return "unreachable";
  }
  // Its sync's words are read off the time on their own due time
  // (`dueValue`): a sync gone unanswered, how long since it last synced. On
  // the home's 15 s clock, every machine's verdict, and every exception
  // drawn from them, was made again on each tick.
  const verdict =
    boardStore.servedVerdictOf(machine.machineId) ??
    machineVerdict(
      machine,
      Date.now(),
      dueValue((now) => syncWordsAt(machine, now))
    );
  return (
    verdict.sync ??
    verdict.blocked ??
    verdict.signIn ??
    (buildConvergence(machine.build, boardStore.hubBuild) === "behind"
      ? "behind hub"
      : verdict.faults)
  );
}

/* ── The model ─────────────────────────────────────────────────────── */

class Home {
  /** The hub is live: only then can an empty group be believed. */
  readonly live = $derived(connectionStore.hub === "connected");

  /**
   * Where the fleet's machines stand, once the hub has listed them: none
   * registered (`none`), registered but none online (`offline`), or at
   * least one online. Listed by the live hub, or, until the live hub has
   * listed the fleet, by the server's read of it for this page (the served board,
   * a whole read of the hub's machines), so the server draws the fleet's
   * state as the page will. `null` before either, and once the hub that
   * listed them has gone, so an empty fleet is never claimed over a list
   * still being read.
   */
  readonly machines = $derived.by<"none" | "offline" | "online" | null>(() => {
    // The live hub's list once it has listed the fleet, else the server's
    // for this page: never the socket's half-read one between them, where
    // the machines were not in yet and the fleet read as unknown for a
    // frame (the usage strip stood up on the phone's home and went).
    let known: readonly { status: string }[] | null;
    if (boardStore.fleetRead) {
      known = this.live ? boardStore.machines : null;
    } else {
      known = servedBoard()?.machines ?? null;
    }
    if (known === null) {
      return null;
    }
    if (known.length === 0) {
      return "none";
    }
    return known.some((machine) => machine.status === "online")
      ? "online"
      : "offline";
  });

  /**
   * The usage strip stands (the home's and the rail's) unless the fleet is
   * known to have no machine online: limits are read on machines, and then
   * the empty fleet already says what is missing. The Usage page still says
   * each machine's state; it is where limits are read.
   */
  readonly limitsShown = $derived(
    this.machines !== "none" && this.machines !== "offline"
  );

  /**
   * What hangs directly under each session, as every list nests it (a
   * session's delegates, the runs the hub started about it): core
   * `railParentOf`.
   */
  readonly #children = $derived.by(() => {
    const children = new Map<string, string[]>();
    for (const row of boardStore.instanceIndex.byId.values()) {
      const parent = railParentOf(row);
      if (parent) {
        const held = children.get(parent);
        if (held) {
          held.push(row.id);
        } else {
          children.set(parent, [row.id]);
        }
      }
    }
    return children;
  });

  /**
   * Whether a row may be archived: neither it nor anything under it is
   * still doing something (core `archiveRefusal`, the rule the hub's
   * `/api/seen` holds too). A row that fails offers no archive anywhere.
   */
  archivable(row: BoardRow): boolean {
    return (
      archiveRefusal(row.id, {
        // A session still starting is working, as the hub counts it.
        doing: (id) =>
          boardStore.instanceIndex.byId.get(id)?.status === "starting"
            ? "working"
            : asksStore.activityOf(id),
        childrenOf: (id) => this.#children.get(id) ?? [],
      }) === null
    );
  }

  /**
   * A row and everything under it, listed or not (the Filter menu hides
   * rows, not what they are): what archiving a parent takes off Recent.
   */
  treeOf(id: string): string[] {
    const out: string[] = [];
    const walk = (at: string) => {
      if (out.includes(at)) {
        return;
      }
      out.push(at);
      for (const child of this.#children.get(at) ?? []) {
        walk(child);
      }
    };
    walk(id);
    return out;
  }

  /**
   * The home's one readiness rule: the board is in hand (`boardStore.boardRead`:
   * the rows, machines and projects as the server read them for this page,
   * or the store's own first read). Recent and Projects draw from it, and
   * stand as skeletons only until it is; what the machines store and the
   * hub's answer for it join the lists as they arrive and hold neither back.
   * It only rises: a reconnect later does not take the home back to its
   * skeleton.
   */
  get ready(): boolean {
    return boardStore.boardRead;
  }

  /**
   * The rows are an old read: the hub went away after the page read it
   * live, or cannot be reached. Before the socket's first snapshot the
   * served board is as fresh as the server's read, and is not.
   */
  get stale(): boolean {
    return (
      connectionStore.hub === "unreachable" ||
      (!this.live && boardStore.liveRead)
    );
  }

  /**
   * What the home's status line has to say (StatusLine): the hub's state
   * and, once it is there, whether the first read is in. `connected` is the
   * quiet one: live and read, there is no line at all.
   */
  get status(): HubState | "reading" {
    if (connectionStore.hub !== "connected") {
      return connectionStore.hub;
    }
    return this.ready ? "connected" : "reading";
  }

  /**
   * The tasks waiting on you by themselves, as the hub last read them (hub
   * needs-rows.ts): read on arrival, on a reconnect, and whenever a
   * project's tasks move; none until the first read lands.
   */
  #rows = $state.raw<NeedsRow[] | null>(null);
  /** The rows as drawn: the hub's last read, else the first paint's (served-needs.ts). */
  readonly #rowsDrawn = $derived(this.#rows ?? servedNeeds()?.rows ?? []);
  /** What the rows were last read at: each project's tasks' change count. */
  #rowsRead: string | null = null;
  /** The reads of the rows so far: only the newest one's answer is kept. */
  #rowsAsked = 0;

  /**
   * The home's upkeep, which making it starts none of: Needs you's rows
   * read as the hub is reached and as what they are made of moves, a
   * mark's echo settled, and the looks the hub did not take sent again on
   * a connection. Until it starts, the rows hold nothing and no look is
   * sent again. Returns its stop.
   */
  start(): () => void {
    return $effect.root(() => {
      $effect(() => {
        if (connectionStore.hub !== "connected") {
          this.#rowsRead = null;
          return;
        }
        const mark = projectsStore.projects
          .map(
            (project) =>
              `${project.id}:${tickersStore.tasksChangedOf(project.id)}`
          )
          .join("\n");
        if (mark === this.#rowsRead) {
          return;
        }
        this.#rowsRead = mark;
        this.#rowsAsked += 1;
        const ticket = this.#rowsAsked;
        hubData(hub.api["needs-rows"].get())
          .then((read) => {
            if (this.#rowsAsked === ticket) {
              this.#rows = read.rows;
            }
          })
          .catch(() => {
            // The next move reads them again; Needs you keeps the last read.
          });
      });
      // The hub's echo of a mark (a row's `seenAt` reaching it) drops it.
      $effect(() => {
        settleSeen();
      });
      // The looks the hub did not take go again as it is connected again:
      // once a connection, never on a mark's own change.
      $effect(() => {
        if (connectionStore.hub === "connected") {
          untrack(sendUnsent);
        }
      });
    });
  }

  readonly exceptions = $derived<MachineException[]>(
    boardStore.machines.flatMap((machine) => {
      const word = exceptionOf(machine);
      return word ? [{ machineId: machine.machineId, text: word }] : [];
    })
  );

  /**
   * The machines that have not answered yet: offline, or their sessions
   * still the hub's stale copy waiting for the daemon to register. Until
   * this is empty an empty list proves nothing, so "no sessions" is never
   * said over it.
   */
  readonly waitingOn = $derived(
    boardStore.machines.filter(
      (machine) =>
        machine.status !== "online" ||
        boardStore.staleInstances.some(
          (row) => row.machineId === machine.machineId
        )
    )
  );

  readonly needs = $derived.by<NeedsEntry[]>(() => {
    const asks: AskItem[] = asksStore.blocked.map((item): AskItem => {
      const row = boardStore.instanceIndex.byId.get(item.instanceId);
      const questions = questionsOf(item.request.toolName, item.request.input);
      // An ask no session row stands behind (a memory proposal) is titled
      // by who asked, as the hub named them.
      const title = row
        ? instanceTitle(row)
        : item.request.presentation.asker || item.hostname;
      return {
        kind: "ask",
        key: `${item.instanceId}:${item.request.requestId}`,
        instanceId: item.instanceId,
        cwd: row?.cwd || item.cwd,
        origin: item.request.originInstanceId ?? null,
        machineId: item.machineId,
        title,
        place: row ? placeOfRow(row) : placeOf(item.machineId, item.cwd),
        project: row
          ? projectMarkOfRow(row)
          : projectAt(item.machineId, item.cwd),
        machine: {
          name: machineName(item.machineId),
          os:
            boardStore.machines.find((one) => one.machineId === item.machineId)
              ?.os ?? "",
        },
        isQuestion: Boolean(questions),
        ask: item.request.presentation.summary,
        raisedAt: item.request.raisedAt,
        request: item.request,
        stale: item.stale,
      };
    });
    const caps: NeedsItem[] = projectsStore.capped.flatMap((project) =>
      project.cap
        ? [
            {
              kind: "cap" as const,
              key: `cap:${project.id}`,
              cap: project.cap,
              title: project.name,
              place: "Budget reached",
              href: `/usage?project=${encodeURIComponent(project.id)}`,
              raisedAt: undefined,
            },
          ]
        : []
    );
    const actions: NeedsItem[] = needsStore.actions.map((action) => {
      const project = projectsStore.projects.find(
        (one) => one.id === action.projectId
      );
      const at = `/project/${encodeURIComponent(action.projectId)}`;
      return {
        kind: "action",
        key: `action:${action.id}`,
        action,
        title:
          action.taskTitle ??
          action.proposerTitle ??
          `${action.tool} on ${action.connection}`,
        place: project?.name ?? action.projectName ?? "",
        project: project
          ? { name: project.name, hue: markHue(folderOf(project)) }
          : null,
        href: action.taskId
          ? `${at}?task=${encodeURIComponent(action.taskId)}`
          : at,
        raisedAt:
          action.state === "proposed"
            ? action.createdAt
            : (action.endedAt ?? action.createdAt),
      };
    });
    const watched: NeedsItem[] = needsStore.watchNotices.map((notice) => {
      const row = boardStore.instanceIndex.byId.get(notice.instanceId);
      return {
        kind: "watch",
        key: `watch:${notice.instanceId}`,
        notice,
        instanceId: notice.instanceId,
        machineId: notice.machineId,
        cwd: row?.cwd ?? "",
        title: row ? instanceTitle(row) : notice.title,
        place: row ? placeOfRow(row) : machineName(notice.machineId),
        ...(row
          ? { href: conversationHref(row.id, boardStore.instanceIndex) }
          : {}),
        raisedAt: notice.at,
      };
    });
    const offered: NeedsItem[] = needsStore.offers.map((offer) => {
      const project = projectsStore.projects.find(
        (one) => one.id === offer.projectId
      );
      return {
        kind: "offer",
        offer,
        ...offerFacts(offer),
        place: project?.name ?? "",
        project: project
          ? { name: project.name, hue: markHue(folderOf(project)) }
          : null,
        raisedAt: offer.offeredAt,
      };
    });
    // HTTPS on the tailnet name: its step while one stands, its tick a moment after.
    const tailnet = tailnetStore.tailnetHttps;
    const secured: NeedsItem[] =
      tailnet &&
      (tailnet.state === "needs" ||
        (tailnet.state === "serving" && tailnetStore.tailnetTicked))
        ? [
            {
              kind: "tailnet",
              key: "tailnet:https",
              tailnet,
              done: tailnet.state === "serving",
              title: tailnetWords.title,
              place: "Onboarding",
              raisedAt: undefined,
            },
          ]
        : [];
    // This browser's presence: its step while something is still to ask,
    // its tick a moment after; a press's refusal stands on it until Skip.
    // While a press stands, the row says what that press asked for.
    const ask = person.asked ?? rowAsks();
    // Until this browser's permissions are read (the server's paint, and the
    // page's first moments), the row stands where its setup is not settled
    // (person `settled`, the pref the server read), so the first paint
    // already holds it and Ask Caw's count.
    const desk: NeedsItem[] = (
      person.permissions
        ? asksHere() ||
          person.ticked ||
          (!person.settled && person.refusal?.blocked)
        : !person.settled
    )
      ? [
          {
            kind: "desk",
            key: "desk:this-browser",
            idle: ask.idle,
            notify: ask.notify,
            unavailable: ask.unavailable,
            agent: ask.agent,
            done: person.ticked,
            title: presenceWords.title(
              ask.agent !== null || ask.idle || ask.unavailable,
              onPhone()
            ),
            place: "Onboarding",
            raisedAt: undefined,
          },
        ]
      : [];
    // The stream relay's journey: its row while it asks, its tick a moment after.
    const journey = relayStore.relayJourney;
    const relaying: NeedsItem[] =
      journey && (journey.asks || (journey.done && relayStore.relayTicked))
        ? [
            {
              kind: "relay",
              key: "relay:journey",
              journey,
              done: !journey.asks && journey.done,
              title: STREAM_RELAY_WORDS.title,
              place: "Onboarding",
              raisedAt: undefined,
            },
          ]
        : [];
    // Devices asking to pair and machines waiting to be admitted
    // (hub-auth.svelte.ts): answered here or in Configure › Devices.
    const pairings: NeedsItem[] = pairingRequests().map((request) => ({
      kind: "pairing",
      key: `pairing:${request.userCode}`,
      request,
      title: request.name,
      place: request.address ?? "",
      href: "/config/devices",
      raisedAt: request.at,
    }));
    const admissions: NeedsItem[] = waitingMachines().map((machine) => ({
      kind: "admission",
      key: `admission:${machine.machineId}`,
      machine,
      title: machine.hostname ?? machine.machineId,
      place: machine.address ?? "",
      href: "/config/devices",
      raisedAt: machine.since,
    }));
    // A machine the hub lost, while it stays lost.
    const lostMachines: NeedsItem[] = boardStore.machines.flatMap((machine) =>
      typeof machine.lostAt === "number"
        ? [
            {
              kind: "machine" as const,
              key: `machine:${machine.machineId}`,
              name: machineName(machine.machineId),
              hub: machine.hostsHub === true,
              minutes: Math.round(MACHINE_LOST_MS / 60_000),
              title: contactWords.lostTitle(
                machineName(machine.machineId),
                machine.hostsHub === true
              ),
              place: contactWords.lostMeta,
              raisedAt: machine.lostAt,
            },
          ]
        : []
    );
    // An install that ended badly needs the person: its window says what to do.
    const failedInstalls: NeedsItem[] = connect.band
      .filter((one) => one.state === "failed" || one.state === "lost")
      .map((one) => ({
        kind: "install" as const,
        key: `install:${one.id}`,
        install: one,
        title: one.target || one.hostname || "New machine",
        place: "",
        href: `?${INSTALL_PARAM}=${encodeURIComponent(one.id)}`,
        raisedAt: one.endedAt ?? one.startedAt,
      }));
    /** A task waiting on you, its project marked. */
    const taskItem = ({ task, at }: NeedsRow): TaskItem => {
      const project = projectsStore.projects.find(
        (one) => one.id === task.projectId
      );
      return {
        kind: "task",
        key: `task:${task.projectId}:${task.id}`,
        taskId: task.id,
        title: task.title,
        reason: task.waits,
        stage: stageLabel(task.stage),
        place: project?.name ?? "",
        project: project
          ? { name: project.name, hue: markHue(folderOf(project)) }
          : null,
        href: `/project/${encodeURIComponent(task.projectId)}?task=${encodeURIComponent(task.id)}`,
        raisedAt: at,
      };
    };
    // The artifacts waiting on you, each under its session as an ask is;
    // one put away with Not now waits in Files until it is raised again.
    const artifacts: ArtifactItem[] = needsStore.artifactNeedsOpen.map(
      (need): ArtifactItem => {
        const row = boardStore.instanceIndex.byId.get(need.instanceId);
        const machine = boardStore.machines.find(
          (one) => one.machineId === need.machineId
        );
        return {
          kind: "artifact" as const,
          key: `artifact:${need.artifactId}`,
          artifactId: need.artifactId,
          artifactKind: need.artifactKind,
          instanceId: need.instanceId,
          machineId: need.machineId,
          cwd: row?.cwd ?? "",
          title: need.ask,
          artifactTitle: need.title,
          pending: need.pending,
          stop: need.stop,
          unsent: need.unsent,
          ownSend: need.ownSend,
          raisedAt: need.raisedAt,
          href: need.href,
          place: row ? placeOfRow(row) : machineName(need.machineId),
          project: row ? projectMarkOfRow(row) : null,
          machine: {
            name: machineName(need.machineId),
            os: machine?.os ?? "",
          },
          stale: machine?.status !== "online",
        };
      }
    );
    // A fleet MCP server's sign-in that ended without the person.
    const signIns: NeedsItem[] = (mcpServersStore.fleetMcp ?? []).flatMap(
      (server) => {
        const ended = server.auth?.state === "needs-auth" && server.auth.ended;
        return ended
          ? [
              {
                kind: "mcp" as const,
                key: `mcp:${server.name}`,
                server: server.name,
                title: mcpWords.signInAgain(server.name),
                why: ended.why,
                place: mcpWords.what,
                href: "/config/mcp",
                raisedAt: ended.at,
              },
            ]
          : [];
      }
    );
    // A tool whose copy on some machine waits on the person, while it does.
    const tools: NeedsItem[] = toolNeedsOf(
      boardStore.machines,
      toolUpdatesStore.updates,
      toolUpdatesStore.releases
    );
    // Each conversation with what waits on you in it, and each task waiting
    // on you by itself (needs-rows.ts).
    const conversations = conversationsOf([...asks, ...artifacts]);
    const tasks = this.#rowsDrawn.map(taskItem);
    // Newest first; an item with no time of its own (an onboarding step) leads.
    return [
      ...conversations,
      ...tasks,
      ...signIns,
      ...tools,
      ...caps,
      ...actions,
      ...watched,
      ...offered,
      ...secured,
      ...desk,
      ...relaying,
      ...pairings,
      ...admissions,
      ...lostMachines,
      ...failedInstalls,
    ].sort(
      (a, b) =>
        (b.raisedAt ?? Number.POSITIVE_INFINITY) -
        (a.raisedAt ?? Number.POSITIVE_INFINITY)
    );
  });

  /**
   * Every session mid-turn, delegates included whatever the Delegates
   * switch says: work handed off is still work, and Caw only says "all
   * quiet" when nothing at all is working.
   */
  #workingWas: BoardRow[] | undefined;
  readonly working = $derived.by(() => {
    this.#workingWas = unlessSame(this.#workingWas, workingNow());
    return this.#workingWas;
  });

  /**
   * Nothing to list anywhere: no session the hub lists, none it holds
   * behind a stored transcript, and no stored transcript that stands as a
   * row (the hub's `StoredRecent`).
   */
  get empty(): boolean {
    return (
      boardStore.listedInstances.length === 0 &&
      boardStore.olderInstances.length === 0 &&
      storedStore.storedTranscripts.length === 0
    );
  }

  /**
   * What a wide screen opens with nothing open: the longest wait, where it
   * opens (`askView`), else the latest work. Never a session whose move was
   * just cancelled: its tab closed for the fleet page (move design §2c), and
   * its row is on its way out.
   */
  readonly landing = $derived.by<string | null>(() =>
    landingOf({
      waits: this.needs.flatMap((entry) =>
        entry.kind === "conversation"
          ? [{ opens: entry.instanceId, raisedAt: entry.raisedAt }]
          : []
      ),
      rows: boardStore.runningInstances,
      pulseAt: boardStore.pulseAt,
      listed: (id) => boardStore.instanceIndex.byId.has(id),
      cancelled: new Set(
        movesStore.moves
          .filter((job) => job.stage === "cancelled")
          .map((job) => job.targetInstanceId)
      ),
    })
  );
}

/**
 * Working's rows, in its order. `working` hands back the array it handed
 * back before while they are the same rows in the same order, so a row's
 * turn moving on or a row outside it changing wakes nothing past it.
 */
function workingNow(): BoardRow[] {
  const rows = boardStore.runningInstances.filter(
    (row) => asksStore.activityOf(row.id) === "working"
  );
  // Ordered by when each joined Working this stint, newest first: a key
  // that never moves while it works, so two agents trading turns never
  // swap places. Stamped on arrival, forgotten on leaving.
  const present = new Set(rows.map((row) => row.id));
  for (const id of enteredWorking.keys()) {
    if (!present.has(id)) {
      enteredWorking.delete(id);
    }
  }
  const at = Date.now();
  for (const row of rows) {
    if (!enteredWorking.has(row.id)) {
      // Its turn's start when known (a page opened mid-turn), read once.
      enteredWorking.set(row.id, boardStore.turnSince(row.id) ?? at);
    }
  }
  return rows.sort(
    (a, b) =>
      (enteredWorking.get(b.id) ?? at) - (enteredWorking.get(a.id) ?? at) ||
      a.id.localeCompare(b.id)
  );
}

/**
 * What waits on you in sessions, gathered by conversation (asks
 * `conversationOf`): one entry for each, its items newest first, its title,
 * mark and place its own session's, else its newest item's.
 */
function conversationsOf(waiting: readonly WaitingItem[]): ConversationItem[] {
  const by = new Map<string, WaitingItem[]>();
  for (const one of waiting) {
    const top = asksStore.conversationOf(
      one.kind === "ask" ? askView(one) : one.instanceId
    );
    by.set(top, [...(by.get(top) ?? []), one]);
  }
  return [...by].flatMap(([id, held]): ConversationItem[] => {
    const items = held.toSorted(
      (a, b) => (b.raisedAt ?? 0) - (a.raisedAt ?? 0)
    );
    const [newest] = items;
    if (!newest) {
      return [];
    }
    const row = boardStore.instanceIndex.byId.get(id);
    return [
      {
        kind: "conversation",
        key: `conversation:${id}`,
        instanceId: id,
        title: row ? instanceTitle(row) : sessionLabel(id),
        cwd: row?.cwd || newest.cwd,
        machineId: row?.machineId ?? newest.machineId,
        project: row ? projectMarkOfRow(row) : newest.project,
        items,
        raisedAt: newest.raisedAt ?? 0,
        stale: items.every((one) => one.stale),
        waiting: waitingIn(items),
      },
    ];
  });
}

export const home = new Home();

/**
 * The home, started: its clock and its upkeep ({@link Home.start}). The app
 * starts it once (start.ts `startApp`); importing this module starts
 * neither. Returns its stop.
 */
export function startHome(): () => void {
  const stopClock = startClock();
  const stopHome = home.start();
  return () => {
    stopHome();
    stopClock();
  };
}
