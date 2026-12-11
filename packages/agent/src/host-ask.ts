/**
 * Asking a tool on the host where it keeps something, the way the person's
 * own shell would: in the home dir, with the host's environment. What the
 * host answers here never depends on a clone: a clone is written by its
 * sandbox, and a tool asked inside one would load what the sandbox put there
 * (a mise template, an asdf plugin script, an `.envrc`) on the host.
 */

import { homedir } from "node:os";
import { isAbsolute } from "node:path";
import { runLive } from "@cawco/core/run-captured";
import { hostEnvironment } from "@cawco/core/session-env";
import { findProgram, type SystemProgram } from "@cawco/core/workspace-needs";

/**
 * What `program` prints for `args`, run in the home dir with the host's
 * environment and `env` over it; none when the program is not on the agent's
 * PATH, or exits with a failure.
 */
export const askedText = async (
  program: SystemProgram,
  args: readonly string[],
  env: Record<string, string> = {}
): Promise<string | undefined> => {
  const found = findProgram(program);
  if (!found) {
    return;
  }
  const ran = await runLive([found, ...args], {
    cwd: homedir(),
    env: { ...hostEnvironment(), ...env },
  }).catch(() => undefined);
  if (ran?.kind !== "answered" || ran.value.code !== 0) {
    return;
  }
  return ran.value.stdout;
};

/**
 * The first line a tool answers, when it is an absolute path: `bun pm
 * cache`, `uv cache dir`, `npm config get cache`, `pnpm store path`, `go env
 * GOMODCACHE`, `pyenv root`, `rustup show home`. None when the tool is not
 * on the agent's PATH, or answers no path.
 */
export const askedPath = async (
  program: SystemProgram,
  args: readonly string[]
): Promise<string | undefined> => {
  const [line = ""] = ((await askedText(program, args)) ?? "")
    .trim()
    .split("\n");
  return isAbsolute(line.trim()) ? line.trim() : undefined;
};
