/**
 * SHORT CALLS OF THE MACHINE'S OWN TOOLS: one question, one answer, and none
 * when the tool is missing, refuses or is slow.
 */

import { spawn } from "node:child_process";
import { Effect } from "effect";
import { z } from "zod";
import { runPromise } from "./daemon-runtime";
import { resolveBin, toolEnv } from "./tools";

/** How long a call may take before its answer counts as none. */
const CALL_MS = 3000;

/** A short call's stdout, or undefined when it failed to start, timed out or exited non-zero. */
export const callOut = (
  bin: string,
  args: readonly string[],
  env?: NodeJS.ProcessEnv
): Promise<string | undefined> =>
  // The promise edge of the call's end: its error, or its close.
  runPromise(
    Effect.callback<string | undefined, unknown>((resume) => {
      const child = spawn(bin, args, {
        env,
        stdio: ["ignore", "pipe", "ignore"],
        timeout: CALL_MS,
      });
      let out = "";
      child.stdout.on("data", (chunk: Buffer) => {
        out += chunk.toString("utf8");
      });
      child.on("error", () => resume(Effect.succeed(undefined)));
      child.on("close", (code) =>
        resume(Effect.succeed(code === 0 ? out : undefined))
      );
    })
  );

/** A D-Bus call's answer through `busctl --json=short`: its `data`, or undefined. */
export const busctl = async (
  args: readonly string[]
): Promise<unknown[] | undefined> => {
  const bin = resolveBin("busctl");
  const out = bin
    ? await callOut(bin, ["--json=short", ...args], toolEnv())
    : undefined;
  if (out === undefined) {
    return;
  }
  try {
    const answer = z
      .object({ data: z.unknown().optional() })
      .parse(JSON.parse(out));
    return Array.isArray(answer.data) ? answer.data : [answer.data];
  } catch {
    // An answer that is not JSON is no answer.
  }
};
