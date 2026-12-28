/**
 * The Empty Starts Work Rule (DESIGN.md): an empty state's one action starts
 * the work that would fill it, its words written for the person and theirs
 * to edit before anything goes. Where the work can't start, the empty state
 * says why and offers the way by hand (EmptyState's `cant` and `byHand`).
 *
 * The routes it takes are the ones that already exist:
 * - inside a project, Caw's panel: his composer holds the words, unsent
 *   (CawLead `draft`, the board's and Routines' starters);
 * - a session's own transcript, its own composer, as Files' "Ask <agent>
 *   for a page" does (`paneDrafts`);
 * - a fleet surface no project owns (Configure), the New Session form, the
 *   words as its first prompt (`newSession`'s `prompt`, as a refused send
 *   picked up by a new session opens it): nothing starts until Start.
 *
 * The words live here, not in core's words, because they are the
 * dashboard's alone: the app draws none of these surfaces.
 */

import { type HarnessKind, harnessName } from "@cawco/core/harness/kinds";
import { startedInOf } from "@cawco/core/protocol";
import type { EmptyAct } from "#lib/components/ui/empty/index.js";
import { signedOutOn } from "./harness-offer.svelte";
import { newSession } from "./spawn/new-session.svelte";
import type { SpawnPrefill } from "./spawn/ns-types";
import { spawnPrefs } from "./spawnPrefs.svelte";
import { boardStore } from "./stores/board.svelte";
import { sessionsStore } from "./stores/sessions.svelte";
import { paneDrafts } from "./transcript/composer-draft.svelte";
import { speakerName } from "./transcript/speaker";

/** Why a fleet ask can't start: no session starts without a machine. */
export const NO_SESSION_CAN_START =
  "No machine is online, so no session can start.";

/** Why an ask can't start, and the way to bring it back where a press does. */
export interface AskHeld {
  cant: string;
  secondary?: EmptyAct;
}

/** The ask's agent is signed in nowhere: it can't be asked until it is. */
export const signedOutHeld = (harness: HarnessKind): AskHeld => ({
  cant: `${harnessName(harness)} is signed out, so it can't be asked.`,
  secondary: { href: "/config/accounts", label: "Sign in" },
});

/**
 * What holds a fleet ask, or null while it can start: no machine is online,
 * or the agent it names is signed out on every one that is. Until the
 * socket's first snapshot is in nothing is claimed (The Claim Of Nothing
 * Rule): the ask stands, and the form says what it finds.
 */
export const askHeld = (): AskHeld | null => {
  if (!boardStore.liveRead) {
    return null;
  }
  if (boardStore.onlineMachines.length === 0) {
    return { cant: NO_SESSION_CAN_START };
  }
  return signedOutOn(spawnPrefs.harness, boardStore.onlineMachines)
    ? signedOutHeld(spawnPrefs.harness)
    : null;
};

/** "Ask" takes its object by name (DESIGN.md, Voice): the form's own agent, as it opens. */
export const askLabel = (what: string): string =>
  `Ask ${harnessName(spawnPrefs.harness)} for ${what}`;

/**
 * What each empty Configure list asks for, as the person would ask it. The
 * session that takes them has CawCo's own tools for the list, so each names
 * CawCo and the fleet; each says where to look first, so what it makes fits.
 */
export const FLEET_ASKS = {
  hooks: {
    what: "a hook",
    words:
      "Make a CawCo hook for my fleet: look at what my sessions keep doing before or after their work, and have a hook run it for them.",
  },
  rules: {
    what: "a rule",
    words:
      "Make a CawCo rule for my fleet: look at what my sessions keep asking me, and write a rule that answers it for them.",
  },
  mcp: {
    what: "an MCP server",
    words:
      "Find an MCP server that fits the work in my projects and add it to my CawCo fleet, so every machine gets it.",
  },
  delegateTypes: {
    what: "delegate types",
    words:
      "Make delegate types for my CawCo fleet: a few presets my sessions can delegate to, from the kinds of work my projects ask for.",
  },
} as const;

/**
 * The lines of the empty states whose surfaces have no words file of their
 * own, one source for each surface and its states file (EmptyStarts). A
 * line says what its action doesn't (Text is earned), and offers the ask
 * only while it can start.
 */
export const EMPTY_LINES = {
  /** Configure › Hooks and Rules, their starters listed under the empty state. */
  starters: (kind: "hooks" | "rules", canStart: boolean): string =>
    `${canStart ? "Ask for one, or start" : "Start"} from a starter below. They are ordinary ${kind} once added, and you can change every part of them.`,
  /** Configure › Memory files, a filter nothing matches. */
  memoryNoMatch: "Matches file paths. Try a folder or file name.",
  /** Configure › Command-line tools, a hub whose build carries no catalog. */
  cliTools: "No tools are in this build. Update to install them.",
  /** A transcript with no messages: the composer's keys, which the ask doesn't say. */
  transcript: "/ lists commands. @ names a machine or session.",
} as const;

/** The New Session form, its first prompt these words, hanging from the press. */
export function askNewSession(
  words: string,
  anchor: HTMLElement | null,
  where: Omit<SpawnPrefill, "prompt"> = {}
): void {
  newSession({ ...where, prompt: { text: words, extras: {} } }, anchor);
}

/** The last part of a folder's path, as a sentence names it. */
const folderName = (cwd: string): string =>
  cwd.split("/").filter(Boolean).at(-1) ?? cwd;

/**
 * A session nothing has been said in: its own agent fills it, asked to read
 * where it stands and say what is there.
 */
const firstAskWords = (cwd: string): string =>
  `Read through ${folderName(cwd) || "this folder"} and tell me what's here and where the work stands.`;

/** Its action, naming the session's own agent (Files' "Ask Claude Code for a page"). */
export const firstAskLabel = (harness: string | null | undefined): string =>
  `Ask ${speakerName(harness)} about this folder`;

/** Where session `instanceId` works, as the New Session form opens there. */
const placeOf = (
  instanceId: string
): Pick<SpawnPrefill, "cwd" | "machineId" | "projectId"> => {
  const row = sessionsStore.session(instanceId);
  const listed = boardStore.instanceIndex.byId.get(instanceId);
  const cwd = (listed && startedInOf(listed)) || row?.cwd;
  const projectId = listed?.projectId;
  return {
    ...(row?.machineId ? { machineId: row.machineId } : {}),
    ...(cwd ? { cwd } : {}),
    ...(projectId ? { projectId } : {}),
  };
};

/** The New Session form where session `instanceId` worked, for one that can't go on. */
export const startWhere = (
  instanceId: string,
  anchor: HTMLElement | null
): void => newSession(placeOf(instanceId), anchor);

/**
 * The first ask: in this session's own composer while it takes words, the
 * caret after them, nothing sent; a session that takes none here opens the
 * New Session form in its folder with the same words.
 */
export function askFirst(
  instanceId: string,
  writable: boolean,
  anchor: HTMLElement | null
): void {
  const words = firstAskWords(placeOf(instanceId).cwd ?? "");
  const draft = paneDrafts.get(instanceId);
  if (draft && writable) {
    draft.ask(words);
    return;
  }
  askNewSession(words, anchor, placeOf(instanceId));
}
