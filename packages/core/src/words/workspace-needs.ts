/**
 * What a machine lacks for a delegate's workspace, or what stops it making
 * one, in the person's words: the refusal of a delegate there (agent
 * workspace.ts, place-repo.ts,
 * boundary/; hub work-items.ts passes it on whole) and the fault under the
 * machine's row (dashboard MachinesList.svelte), both read from the
 * machine's one report of it (agent boundary/host-needs.ts, the `workspace`
 * capability). The command that fixes it always stands apart, so it is copied as
 * it is: on its own last line of the refusal, in its own copy well on the
 * row. The app draws none of it, so these are not written into it
 * (scripts/words-swift.ts).
 */

import { andList } from "@cawco/providers/names";
import type { WorkspaceTool } from "../capabilities";

/** How every refusal of these begins, a missing program's or a view's: the hub knows one by it (workspaces.ts `openWorkspace`). */
const WORKSPACE_NEEDS_LEAD = "This machine is missing";
const WORKSPACE_VIEW_LEAD = "Delegates can't start here:";

/** One sentence for a machine whose programs are there and which still can't make a workspace: why, that sessions still run, and the way out. */
const viewRefused = (why: string, wayOut: string): string =>
  `${WORKSPACE_VIEW_LEAD} ${why}. Sessions still run.${wayOut ? ` ${wayOut}` : ""}`;

/** Why bwrap could not make a workspace's view here, each by its cause (agent boundary/host-needs.ts). */
export const workspaceViewWords = {
  apparmor: (bwrap: string) =>
    viewRefused(
      `AppArmor stops ${bwrap} from making their workspace`,
      "Run this once:"
    ),
  nested: (bwrap: string) =>
    viewRefused(
      `CawCo runs inside another bwrap sandbox, where AppArmor stops ${bwrap} from making their workspace`,
      "Run this once to turn that AppArmor profile off:"
    ),
  usernsOff: (bwrap: string, settings: string) =>
    viewRefused(
      `user namespaces are off (${settings}), so ${bwrap} can't make their workspace`,
      "Run this once to turn them on:"
    ),
  container: (bwrap: string) =>
    viewRefused(
      `this container doesn't let ${bwrap} make their workspace`,
      "Run CawCo outside the container, or let the container create user namespaces."
    ),
  unknown: (bwrap: string) =>
    viewRefused(`${bwrap} could not make their workspace`, ""),
  /** In place of bwrap's words, when it said nothing before it was stopped. */
  noAnswer: (seconds: number) => `It did not answer within ${seconds} s.`,
  /** The row's act after the person ran the command. */
  checkAgain: "Check again",
  checking: "Checking…",
};

export const workspaceNeedsWords = {
  /** What happened: the tools it lacks, each group with what it is for (the walls', the checkout's). */
  missing: (walls: string, checkout: string) =>
    walls && checkout
      ? `${WORKSPACE_NEEDS_LEAD} ${walls}, which CawCo's workspace walls run on, and ${checkout}, which a workspace's checkout needs.`
      : `${WORKSPACE_NEEDS_LEAD} ${walls || checkout}, which ${walls ? "CawCo's workspace walls run on" : "a workspace's checkout needs"}.`,
  /** The way out, before the command this machine's package manager installs them by. */
  install: (count: number) => `Install ${count === 1 ? "it" : "them"}:`,
  /** The way out on a machine whose package manager CawCo does not know. */
  installAnyway: (packages: string) =>
    `Install ${packages} with this machine's package manager.`,
  /** On the machine's row on Fleet, before any delegate was refused: what waits on the tools, and that sessions don't. */
  waits: (packages: string) =>
    `Delegates need ${packages} before they can start here. Sessions run without ${packages.includes(" and ") ? "them" : "it"}.`,
  /** The row's copy control for the command. */
  copyCommand: "Copy install command",
  /** A program CawCo runs that this machine lacks: what it is, what needs it, and where it was looked for. */
  programMissing: (program: string, needs: string, dirs: string) =>
    `${WORKSPACE_NEEDS_LEAD} ${program}, needed by ${needs}: it is in none of the folders of CawCo's PATH (${dirs}).`,
  /** The same for a program the sandbox runs, which counts only as a copy no one but the system can change. */
  trustedMissing: (program: string, needs: string, dirs: string) =>
    `${WORKSPACE_NEEDS_LEAD} a system-owned ${program}, needed by ${needs}: CawCo runs only a copy this user cannot change, and none of the folders of CawCo's PATH (${dirs}) holds one.`,
  /** One line of Show details: the tools looked for in the same folders, and those folders. */
  lookedFor: (commands: string, dirs: string) =>
    `${commands}: not found in ${dirs}`,
};

/**
 * What happened and the way out, the command left out: a refusal's
 * sentence ({@link workspaceNeedsRefusal}).
 */
const workspaceNeedsReason = (
  missing: readonly WorkspaceTool[],
  command: string
): string => {
  const named = (need: WorkspaceTool["need"]) =>
    andList(
      missing.filter((tool) => tool.need === need).map((tool) => tool.package)
    );
  const packages = missing.map((tool) => tool.package);
  return `${workspaceNeedsWords.missing(named("walls"), named("checkout"))} ${
    command
      ? workspaceNeedsWords.install(packages.length)
      : workspaceNeedsWords.installAnyway(andList(packages))
  }`;
};

/**
 * What a machine without them can't do yet, and the way out: its row's line
 * on Fleet, which draws `command` in its own well (empty when this machine's
 * package manager is not known, and the line says so).
 */
export const workspaceNeedsRow = (
  missing: readonly WorkspaceTool[],
  command: string
): string => {
  const packages = andList(missing.map((tool) => tool.package));
  return `${workspaceNeedsWords.waits(packages)} ${
    command
      ? workspaceNeedsWords.install(missing.length)
      : workspaceNeedsWords.installAnyway(packages)
  }`;
};

/** Whether `words` are a refusal of {@link workspaceNeedsRefusal}'s, as they reach the hub. */
export const isWorkspaceNeedsRefusal = (words: string): boolean =>
  words.startsWith(WORKSPACE_NEEDS_LEAD) ||
  words.startsWith(WORKSPACE_VIEW_LEAD);

/**
 * The refusal of a delegate on a machine that lacks `missing`, as plain
 * text: {@link workspaceNeedsReason}, then `command` alone on the last line,
 * nothing after it, so it is copied as it is.
 */
export const workspaceNeedsRefusal = (
  missing: readonly WorkspaceTool[],
  command: string
): string =>
  command
    ? `${workspaceNeedsReason(missing, command)}\n${command}`
    : workspaceNeedsReason(missing, command);

/**
 * Show details under that refusal: every folder the tools were looked for in
 * and are not, each named once. Tools looked for in the same folders (every
 * tool a machine's PATH is searched for) share one line, so a machine
 * missing five tools lists its folders once, not five times.
 */
export const workspaceNeedsDetails = (
  missing: readonly WorkspaceTool[]
): string => {
  const byFolders = new Map<string, string[]>();
  for (const tool of missing) {
    byFolders.set(tool.lookedIn, [
      ...(byFolders.get(tool.lookedIn) ?? []),
      tool.command,
    ]);
  }
  return [...byFolders]
    .map(([folders, commands]) =>
      workspaceNeedsWords.lookedFor(
        andList(commands),
        folders.split(":").join(", ")
      )
    )
    .join("\n");
};

/**
 * Why `program`, needed by `needs`, cannot run: no folder of CawCo's PATH,
 * each in `dirs`, holds it, or, when it is `trusted`, a copy this user
 * cannot change.
 */
export const systemProgramMissing = (
  program: string,
  needs: string,
  dirs: readonly string[],
  trusted: boolean
): string =>
  (trusted
    ? workspaceNeedsWords.trustedMissing
    : workspaceNeedsWords.programMissing)(
    program,
    needs,
    dirs.join(", ") || "it has none"
  );
