/**
 * How the Office tools run a program of their own (uv, the environment's
 * Python, this build's `cawco office calculate`): tethered to this process
 * (core tether.ts), read to its end, its stdout and stderr apart.
 */
import { spawnRead, untether } from "@cawco/core/tether";
import { Duration, Effect } from "effect";
import { fromPromise, type Rejected } from "../rejected";

/** What a program said and how it ended; `code` -1 when it was ended at its time. */
export interface Ran {
  readonly code: number;
  readonly stderr: string;
  readonly stdout: string;
}

/** `argv` run to its end with `env`, ended once `within` has passed. */
export const runProgram = (
  argv: readonly string[],
  env: Record<string, string | undefined>,
  within: Duration.Duration
): Effect.Effect<Ran, Rejected> =>
  fromPromise(async (signal) => {
    const child = spawnRead(argv, { env, signal, stderr: "pipe" });
    const [stdout, stderr, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]).finally(() => untether(child.stdin));
    return { code, stdout, stderr };
  }).pipe(
    Effect.timeoutOrElse({
      duration: within,
      orElse: () =>
        Effect.succeed({
          code: -1,
          stdout: "",
          stderr: `${argv[0]} did not end within ${Duration.format(within)}`,
        }),
    })
  );

/** `text` as JSON, read as `unknown` for a schema to narrow; undefined when it is none. */
export const jsonOf = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};
