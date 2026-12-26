/**
 * What the onboarding finds on the person's computer: the agents there and
 * whether each can start, and the folders they work in already, read off
 * the machine itself.
 */

import { CONTROL_PI_DEFAULT_MODEL } from "@cawco/core/accounts/controls";
import {
  descriptorOf,
  HARNESSES,
  type HarnessKind,
  harnessName,
} from "@cawco/core/harness/kinds";
import { traitsOf } from "@cawco/core/harness/traits";
import { modelRun } from "@cawco/core/model-names";
import type { FsEntry } from "@cawco/core/protocol";
import { CONTROL_LIST_SESSIONS } from "@cawco/core/session/controls";
import type { NeutralSessionInfo } from "@cawco/core/session-messages";
import { harnessBlockOf } from "../harness-block.svelte";
import {
  installedOn,
  runsKeyless,
  signedInOn,
  signedOutOn,
} from "../harness-offer.svelte";
import { MachineRefused } from "../hub/socket.svelte";
import type { Machine } from "../stores/board.svelte";
import { machineControl, machineFs, saysMissing } from "../stores/machines";

/** An agent on the computer, and what a start on it needs first. */
export interface FoundAgent {
  kind: HarnessKind;
  name: string;
  /** Why it can't start, in the machine's words, where it was refused or its install failed. */
  said?: string;
  state: "ready" | "signed-out" | "installing" | "failed" | "outdated";
}

/** The agents on `machine`, in the harnesses' own order: each installed, and each this tab's press or the hub is putting there. */
export const agentsOn = (machine: Machine): FoundAgent[] => {
  const installed = installedOn(machine);
  return HARNESSES.flatMap((kind): FoundAgent[] => {
    const one = { kind, name: harnessName(kind) };
    const block = harnessBlockOf(machine, kind);
    if (block?.fix.phase === "running") {
      return [{ ...one, state: "installing" }];
    }
    if (block?.fix.phase === "failed") {
      return [{ ...one, state: "failed", said: block.fix.said }];
    }
    if (!installed.includes(kind)) {
      return [];
    }
    if (block) {
      return [{ ...one, state: "outdated", said: block.why }];
    }
    const signedOut =
      signedOutOn(kind, [machine]) || !signedInOn(kind, machine.machineId);
    return [{ ...one, state: signedOut ? "signed-out" : "ready" }];
  });
};

/** The agents CawCo can put on `machine` where it has none, in the harnesses' own order. */
export const installable = (machine: Machine): HarnessKind[] =>
  HARNESSES.filter(
    (kind) => machine.tools?.[descriptorOf(kind).tool]?.state !== "unsupported"
  );

/**
 * The model `kind` runs on `machine` with nobody signed in to it
 * (`runsKeyless`): its own default where that is one, else the first listed;
 * undefined where it is signed in, or has none.
 */
export const freeModelOn = (
  machine: Machine,
  kind: HarnessKind
): string | undefined => {
  const report = machine.harnesses?.find((one) => one.harness === kind);
  if (!report?.installed || report.auth !== "unauthenticated") {
    return;
  }
  const models = report.models ?? [];
  const free = (value: string | undefined): value is string =>
    value !== undefined && runsKeyless(kind, value);
  return [
    models.find((one) => one.value === "default")?.resolvedModel,
    ...models.map((one) => one.value),
  ].find(free);
};

/**
 * The model `kind` starts on by itself on `machine` in `cwd`, for one that
 * runs on its own store there: what it lists as its default, else what it
 * says it would pick (pi, whose default is a folder's); null where it names
 * none. The person's own choice or the agent's, never this page's.
 */
export async function ownModelOf(
  machine: Machine,
  kind: HarnessKind,
  cwd: string
): Promise<string | null> {
  const listed = machine.harnesses
    ?.find((one) => one.harness === kind)
    ?.models?.find((one) => one.value === "default");
  if (listed) {
    return modelRun(listed);
  }
  if (!traitsOf(kind).resolvesModelNames) {
    return null;
  }
  const read = await machineControl(
    machine.machineId,
    CONTROL_PI_DEFAULT_MODEL,
    [cwd],
    kind
  ).catch(() => null);
  return read?.kind === "answered" ? read.value : null;
}

/** A folder the work could run in. */
export interface FoundFolder {
  /** Not there yet: made as the work starts. */
  fresh?: true;
  /** The last session there: the agent it ran on, what it was asked, and when. */
  last?: { at: number; harness: HarnessKind; title: string };
  name: string;
  path: string;
}

/** How many folders are offered: one look takes them in. */
export const OFFERED = 4;
/** Where people keep their checkouts, under their home. */
const PARENTS = new Set([
  "code",
  "dev",
  "developer",
  "development",
  "git",
  "github",
  "projects",
  "repos",
  "src",
  "work",
  "workspace",
]);
/** A folder no one keeps work in: the system's scratch, and, under their home, hidden ones (an agent's own workspaces). */
const PASSING = /^\/(?:tmp|private\/tmp|var)\b|\/\.[^/]/u;
const passing = (path: string, home: string | undefined): boolean =>
  PASSING.test(
    home && path.startsWith(`${home}/`) ? path.slice(home.length) : path
  );

/** A path as its owner writes it: `~` for their home. */
export const underHome = (path: string, home: string | undefined): string =>
  home && (path === home || path.startsWith(`${home}/`))
    ? `~${path.slice(home.length)}`
    : path;

/** Slashes at a path's end, but for the root's own. */
const END_SLASHES = /(?<=.)\/+$/u;

/** The path that names, whole: `~` as their home, with no slash at its end, so one folder has one name. */
export const atHome = (path: string, home: string | undefined): string => {
  const whole =
    home && (path === "~" || path.startsWith("~/"))
      ? `${home}${path.slice(1)}`
      : path;
  return whole.replace(END_SLASHES, "");
};

/** The folder a path stands in. */
export const parentOf = (path: string): string =>
  path.slice(0, path.lastIndexOf("/")) || "/";

const leafOf = (path: string): string =>
  path.split("/").filter(Boolean).at(-1) ?? path;

/** The folder's entries; `missing` where the machine says nothing is there, null where it says it can't list it, `unread` where nothing came back from it. */
async function entries(
  machineId: string,
  path: string
): Promise<FsEntry[] | "missing" | "unread" | null> {
  try {
    const read = await machineFs(machineId, "list", path);
    return read.kind === "answered" ? read.value : "unread";
  } catch (cause) {
    if (saysMissing(cause)) {
      return "missing";
    }
    return cause instanceof MachineRefused ? null : "unread";
  }
}

/** The sessions its agents have there; none where the machine says it can't list them. */
async function sessionsOn(
  machineId: string
): Promise<readonly NeutralSessionInfo[] | "unread"> {
  try {
    const read = await machineControl(machineId, CONTROL_LIST_SESSIONS, []);
    return read.kind === "answered" ? read.value : "unread";
  } catch (cause) {
    return cause instanceof MachineRefused ? [] : "unread";
  }
}

/** Folders as they were read: `whole` when every read of the machine was answered. */
export interface FoldersRead {
  found: FoundFolder[];
  whole: boolean;
}

/** Each folder a session of any agent ran in, the latest first, with that session. */
function workedIn(
  sessions: readonly NeutralSessionInfo[],
  home: string | undefined
): FoundFolder[] {
  const found = new Map<string, FoundFolder>();
  const latest = [...sessions].sort((a, b) => b.lastModified - a.lastModified);
  for (const one of latest) {
    const { cwd } = one;
    if (!cwd || cwd === home || passing(cwd, home) || found.has(cwd)) {
      continue;
    }
    const title = one.customTitle ?? one.summary ?? one.firstTitle;
    found.set(cwd, {
      path: cwd,
      name: leafOf(cwd),
      ...(title
        ? { last: { at: one.lastModified, harness: one.harness, title } }
        : {}),
    });
  }
  return [...found.values()];
}

/** The git checkouts in the person's home, and in the folders under it people keep them in. */
async function checkouts(
  machineId: string,
  home: string
): Promise<FoldersRead> {
  const listed = await entries(machineId, home);
  const top = listedOf(listed).filter(
    (one) => one.kind === "dir" && !one.name.startsWith(".")
  );
  const parents = top.filter(
    (one) => !one.git && PARENTS.has(one.name.toLowerCase())
  );
  const under = await Promise.all(
    parents.map(async ({ name }) => {
      const at = `${home}/${name}`;
      return { at, listed: await entries(machineId, at) };
    })
  );
  return {
    found: [{ at: home, listed: top }, ...under].flatMap((one) =>
      listedOf(one.listed)
        .filter((entry) => entry.git)
        .map(({ name }) => ({ name, path: `${one.at}/${name}` }))
    ),
    whole: ![listed, ...under.map((one) => one.listed)].includes("unread"),
  };
}

const listedOf = (read: Awaited<ReturnType<typeof entries>>): FsEntry[] =>
  Array.isArray(read) ? read : [];

/** Whether a start would make the folder: nothing is there yet. Null where the machine did not answer. */
export async function isFresh(
  machineId: string,
  path: string
): Promise<boolean | null> {
  const read = await entries(machineId, path);
  return read === "unread" ? null : read === "missing";
}

/**
 * The folders to offer on `machineId`: those its agents worked in and that
 * are still there, the latest first, then the person's checkouts; CawCo's
 * own where the machine says it has neither.
 */
export async function foldersOn(
  machineId: string,
  home: string | undefined
): Promise<FoldersRead> {
  const sessions = await sessionsOn(machineId);
  const worked = workedIn(sessions === "unread" ? [] : sessions, home);
  const looked = await Promise.all(
    worked
      .slice(0, OFFERED * 2)
      .map(async (one) => ({ one, listed: await entries(machineId, one.path) }))
  );
  const found = looked.flatMap(({ one, listed }) =>
    Array.isArray(listed) ? [one] : []
  );
  let whole =
    sessions !== "unread" && looked.every(({ listed }) => listed !== "unread");
  if (found.length < OFFERED && home) {
    const kept = await checkouts(machineId, home);
    whole &&= kept.whole;
    found.push(
      ...kept.found.filter(
        (one) => !found.some((held) => held.path === one.path)
      )
    );
  }
  if (found.length > 0 || !(home && whole)) {
    return { found: found.slice(0, OFFERED), whole };
  }
  const own = `${home}/CawCo`;
  const fresh = await isFresh(machineId, own);
  return fresh === null
    ? { found, whole: false }
    : {
        found: [{ name: "CawCo", path: own, ...(fresh ? { fresh } : {}) }],
        whole: true,
      };
}
