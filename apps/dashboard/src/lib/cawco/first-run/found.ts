/**
 * What the onboarding finds on the person's computer: the agents there and
 * whether each can start, and the folders they work in already, read off
 * the machine itself.
 */

import {
  descriptorOf,
  HARNESSES,
  type HarnessKind,
  harnessName,
} from "@cawco/core/harness/kinds";
import type { FsEntry } from "@cawco/core/protocol";
import { CONTROL_LIST_SESSIONS } from "@cawco/core/session/controls";
import type { NeutralSessionInfo } from "@cawco/core/session-messages";
import { harnessBlockOf } from "../harness-block.svelte";
import { installedOn, signedInOn, signedOutOn } from "../harness-offer.svelte";
import type { Machine } from "../stores/board.svelte";
import { machineControl, machineFs } from "../stores/machines";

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
 * The model `kind` runs on `machine` with nobody signed in to it: a harness
 * that lists models of a provider of its own name has a keyless tier there
 * (OpenCode's `opencode/…`; hub server.ts `cawFreeWay` holds the same of a
 * project's Caw). Its own default where that is one, else the first listed;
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
    value?.startsWith(`${kind}/`) === true;
  return [
    models.find((one) => one.value === "default")?.resolvedModel,
    ...models.map((one) => one.value),
  ].find(free);
};

/** A folder the work could run in. */
export interface FoundFolder {
  /** The last session there: the agent it ran on, what it was asked, and when. */
  last?: { at: number; harness: HarnessKind; title: string };
  name: string;
  path: string;
}

/** How many folders are offered: one look takes them in. */
const OFFERED = 4;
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

/** The path that names, whole: `~` as their home. */
export const atHome = (path: string, home: string | undefined): string =>
  home && (path === "~" || path.startsWith("~/"))
    ? `${home}${path.slice(1)}`
    : path;

/** The folder a path stands in. */
export const parentOf = (path: string): string =>
  path.slice(0, path.lastIndexOf("/")) || "/";

const leafOf = (path: string): string =>
  path.split("/").filter(Boolean).at(-1) ?? path;

/** The folder's entries, or null where it is gone or the machine didn't say. */
async function entries(
  machineId: string,
  path: string
): Promise<FsEntry[] | null> {
  try {
    const read = await machineFs(machineId, "list", path);
    return read.kind === "answered" ? read.value : null;
  } catch {
    return null;
  }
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
): Promise<FoundFolder[]> {
  const top = ((await entries(machineId, home)) ?? []).filter(
    (one) => one.kind === "dir" && !one.name.startsWith(".")
  );
  const parents = top.filter(
    (one) => !one.git && PARENTS.has(one.name.toLowerCase())
  );
  const under = await Promise.all(
    parents.map(async (parent) => {
      const at = `${home}/${parent.name}`;
      return ((await entries(machineId, at)) ?? []).map((one) => ({
        ...one,
        path: `${at}/${one.name}`,
      }));
    })
  );
  return [
    ...top.map((one) => ({ ...one, path: `${home}/${one.name}` })),
    ...under.flat(),
  ]
    .filter((one) => one.git)
    .map(({ name, path }) => ({ name, path }));
}

/**
 * The folders to offer on `machineId`: those its agents worked in and that
 * are still there, the latest first, then the person's checkouts.
 */
export async function foldersOn(
  machineId: string,
  home: string | undefined
): Promise<FoundFolder[]> {
  const read = await machineControl(machineId, CONTROL_LIST_SESSIONS, []).catch(
    () => null
  );
  const worked = workedIn(read?.kind === "answered" ? read.value : [], home);
  const there = await Promise.all(
    worked
      .slice(0, OFFERED * 2)
      .map(async (one) =>
        (await entries(machineId, one.path)) === null ? [] : [one]
      )
  );
  const found = there.flat();
  if (found.length < OFFERED && home) {
    const known = new Set(found.map((one) => one.path));
    found.push(
      ...(await checkouts(machineId, home)).filter(
        (one) => !known.has(one.path)
      )
    );
  }
  return found.slice(0, OFFERED);
}

/** The folder offered where the computer has none to work in yet: made as the work starts. */
export const freshFolder = (): FoundFolder => ({
  name: "CawCo",
  path: "~/CawCo",
});
