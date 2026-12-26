/**
 * What a machine lacks for a delegate's workspace or a preview's, or what
 * stops it making one, in the person's words: the refusal of the thing asked
 * for (agent boundary/host-needs.ts; hub work-items.ts passes a delegate's on
 * whole) and the fault under the machine's row (dashboard
 * MachinesList.svelte). The command that fixes it always stands apart, so it
 * is copied as it is: on its own last line of a refusal, in its own copy well
 * on the row. The app draws none of it, so these are not written into it
 * (scripts/words-swift.ts).
 */

import { andList } from "@cawco/providers/names";
import type { WorkspaceTool } from "../capabilities";

/**
 * How each refusal begins, by what was asked for: a delegate, a preview (a
 * design's or a component's, served in a workspace of its own), or, `machine`,
 * the machine's row, log and installer, which speak for all of them.
 */
const LEADS = {
  delegate: "A delegate can't start on this machine:",
  preview: "This preview can't start on this machine:",
  machine: "Delegates and previews can't start here:",
} as const;

/** What a refusal is worded for ({@link LEADS}). */
export type WorkspaceAsked = keyof typeof LEADS;

/** How the refusal of one program no folder holds begins ({@link systemProgramMissing}). */
const PROGRAM_MISSING_LEAD = "This machine is missing";

/**
 * A refusal in one line: what can't start, why, and the way out. Only the
 * machine's own says sessions still run: they need no workspace.
 */
export const workspaceRefusalLine = (
  asked: WorkspaceAsked,
  why: string,
  wayOut: string
): string =>
  `${LEADS[asked]} ${why}.${asked === "machine" ? " Sessions still run." : ""}${wayOut ? ` ${wayOut}` : ""}`;

/**
 * The refusal as plain text: {@link workspaceRefusalLine}, then `below` (the
 * command, or with none the refused program's words) on lines of their own,
 * nothing after it, so a command is copied as it is.
 */
export const workspaceRefusal = (
  asked: WorkspaceAsked,
  why: string,
  wayOut: string,
  below: string
): string => {
  const line = workspaceRefusalLine(asked, why, wayOut);
  return below ? `${line}\n${below}` : line;
};

/** Why bwrap could not make a sandbox here, and the way out, each by its cause (agent boundary/host-needs.ts). */
export const workspaceViewWords = {
  apparmor: (bwrap: string) => ({
    why: `AppArmor stops ${bwrap} from making a sandbox`,
    wayOut: "Run this once:",
  }),
  nested: (bwrap: string) => ({
    why: `CawCo runs inside another bwrap sandbox, where AppArmor stops ${bwrap} from making one`,
    wayOut: "Run this once to turn that AppArmor profile off:",
  }),
  usernsOff: (bwrap: string, settings: string) => ({
    why: `user namespaces are off (${settings}), so ${bwrap} can't make a sandbox`,
    wayOut: "Run this once to turn them on:",
  }),
  container: (bwrap: string) => ({
    why: `this container doesn't let ${bwrap} make a sandbox`,
    wayOut:
      "Run CawCo outside the container, or let the container create user namespaces.",
  }),
  unknown: (bwrap: string) => ({
    why: `${bwrap} could not make a sandbox`,
    wayOut: "",
  }),
  /** In place of bwrap's words, when it said nothing before it was stopped. */
  noAnswer: (seconds: number) => `It did not answer within ${seconds} s.`,
  /** The row's act after the person ran the command. */
  checkAgain: "Check again",
  checking: "Checking…",
};

export const workspaceNeedsWords = {
  /** The programs the machine lacks. */
  notInstalled: (packages: readonly string[]) =>
    `${andList(packages)} ${packages.length === 1 ? "isn't" : "aren't"} installed`,
  /** The way out, before the command this machine's package manager installs them by. */
  install: (count: number) => `Install ${count === 1 ? "it" : "them"}:`,
  /** The way out on a machine whose package manager CawCo does not know. */
  installAnyway: (packages: string) =>
    `Install ${packages} with this machine's package manager.`,
  /** The row's copy control for the command. */
  copyCommand: "Copy command",
  /** A program CawCo runs that this machine lacks: what it is, what needs it, and where it was looked for. */
  programMissing: (program: string, needs: string, dirs: string) =>
    `${PROGRAM_MISSING_LEAD} ${program}, needed by ${needs}: it is in none of the folders of CawCo's PATH (${dirs}).`,
  /** The same for a program the sandbox runs, which counts only as a copy no one but the system can change. */
  trustedMissing: (program: string, needs: string, dirs: string) =>
    `${PROGRAM_MISSING_LEAD} a system-owned ${program}, needed by ${needs}: CawCo runs only a copy this user cannot change, and none of the folders of CawCo's PATH (${dirs}) holds one.`,
  /** One line of Show details: the tools looked for in the same folders, and those folders. */
  lookedFor: (commands: string, dirs: string) =>
    `${commands}: not found in ${dirs}`,
};

/** Why and the way out on a machine that lacks `missing`, whose package manager installs them by `command` (empty when it is not one CawCo knows). */
const missingParts = (
  missing: readonly WorkspaceTool[],
  command: string
): { why: string; wayOut: string } => {
  const packages = missing.map((tool) => tool.package);
  return {
    why: workspaceNeedsWords.notInstalled(packages),
    wayOut: command
      ? workspaceNeedsWords.install(packages.length)
      : workspaceNeedsWords.installAnyway(andList(packages)),
  };
};

/**
 * What a machine without them can't do, and the way out: its row's line on
 * Fleet, which draws `command` in its own well.
 */
export const workspaceNeedsRow = (
  missing: readonly WorkspaceTool[],
  command: string
): string => {
  const { why, wayOut } = missingParts(missing, command);
  return workspaceRefusalLine("machine", why, wayOut);
};

/** The refusal of `asked` on a machine that lacks `missing`, `command` alone on its last line. */
export const workspaceNeedsRefusal = (
  asked: WorkspaceAsked,
  missing: readonly WorkspaceTool[],
  command: string
): string => {
  const { why, wayOut } = missingParts(missing, command);
  return workspaceRefusal(asked, why, wayOut, command);
};

/** Whether `words` are a refusal of these, as they reach the hub (workspaces.ts `openWorkspace`). */
export const isWorkspaceNeedsRefusal = (words: string): boolean =>
  [...Object.values(LEADS), PROGRAM_MISSING_LEAD].some((lead) =>
    words.startsWith(lead)
  );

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
