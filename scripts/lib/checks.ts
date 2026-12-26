/**
 * Checks run at once, each in its own process, each for as long as it works:
 * what `bun run check` (check.ts) is made of. What each printed comes out
 * whole when it ends, and the run fails when any one failed, hung, or could
 * not start. A check is slow by the machine's load as much as by its own
 * work, so no clock fails one: it has hung once neither it nor anything it
 * started has written a line or spent CPU time for the fleet's one quiet
 * spell (core bounded.ts `QUIET_MS`). A starved check still spends some.
 *
 * A check with `after` starts only once the check it names has ended,
 * whatever its verdict. A check with `stamp` adds to it when it passes: the
 * key of the inputs it passed on, which check.ts reads to skip it on inputs
 * it passed on (the last few kept).
 */
import { endEveryGroup, runLive } from "../../packages/core/src/run-captured";

export interface Check {
  /** A check, earlier in the list, that ends before this one starts. */
  after?: string;
  argv: string[];
  dir: string;
  /** Environment over this process's. */
  env?: Record<string, string>;
  name: string;
  /** Written when the check passes: `key` into `file`. */
  stamp?: { file: string; key: string };
}

interface Outcome {
  check: Check;
  /** The CPU time it spent, undefined when it did not end by itself. */
  cpu?: number;
  ok: boolean;
  output: string;
  seconds: number;
  why: string;
}

/**
 * Runs `check` as {@link runLive} runs a child: the leader of a process group
 * of its own that ends whole when it hangs, when it is done, and with this
 * process, however this one ends.
 */
const run = async (check: Check): Promise<Outcome> => {
  const started = performance.now();
  const said: string[] = [];
  const outcome = (why: string, output: string, cpu?: number): Outcome => ({
    check,
    ...(cpu === undefined ? {} : { cpu }),
    ok: why === "ok",
    why,
    seconds: (performance.now() - started) / 1000,
    output: output.trim(),
  });
  try {
    const ran = await runLive(check.argv, {
      cwd: check.dir,
      env: { ...process.env, ...check.env },
      line: (text) => said.push(text),
    });
    if (ran.kind === "unanswered") {
      return outcome(
        `hung: ${Math.round(ran.after / 1000)}s with no output and no CPU time spent`,
        said.join("\n")
      );
    }
    const { code, cpuSeconds, stdout, stderr } = ran.value;
    if (code === 0 && check.stamp) {
      await keepPass(check.stamp.file, check.stamp.key);
    }
    return outcome(
      code === 0 ? "ok" : `exit ${code}`,
      `${stdout}${stderr}`,
      cpuSeconds
    );
  } catch (error) {
    return outcome(
      `did not start: ${error instanceof Error ? error.message : String(error)}`,
      said.join("\n")
    );
  }
};

/** How many passes a stamp keeps: a change undone finds the pass before it. */
const PASSES_KEPT = 16;

/** Adds `key` to the passes `file` keeps, newest last. */
const keepPass = async (file: string, key: string): Promise<void> => {
  const stamp = Bun.file(file);
  const kept = (await stamp.exists())
    ? (await stamp.text()).split("\n").filter((line) => line && line !== key)
    : [];
  await Bun.write(file, [...kept, key].slice(-PASSES_KEPT).join("\n"));
};

const report = (outcome: Outcome): void => {
  const status = outcome.ok ? "ok" : `FAILED: ${outcome.why}`;
  const cpu =
    outcome.cpu === undefined ? "" : `, ${outcome.cpu.toFixed(1)} CPU-s`;
  console.log(
    `── ${outcome.check.name} · ${outcome.seconds.toFixed(1)}s${cpu} · ${status}`
  );
  if (outcome.output) {
    console.log(outcome.output);
  }
};

/**
 * Runs `checks`, at most `atOnce` at a time in the order given, and exits:
 * 0 when every one passed, 1 when any did not. `what` names the run in its
 * last line.
 */
export const runChecks = async (
  what: string,
  checks: Check[],
  atOnce: number,
  /** Printed after the verdict line's count. */
  tail = ""
): Promise<never> => {
  // Out of the terminal's process group, a check no longer hears Ctrl-C itself.
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, async () => {
      await endEveryGroup();
      process.exit(130);
    });
  }
  const started = performance.now();
  const ended = new Map<string, Promise<Outcome>>();
  const outcomes: Outcome[] = [];
  let slots = atOnce;
  const waiting: (() => void)[] = [];
  const slot = async (): Promise<void> => {
    if (slots > 0) {
      slots -= 1;
      return;
    }
    await new Promise<void>((resolve) => waiting.push(resolve));
  };
  const free = (): void => {
    const next = waiting.shift();
    if (next) {
      next();
    } else {
      slots += 1;
    }
  };
  for (const check of checks) {
    const before = check.after ? ended.get(check.after) : undefined;
    if (check.after && !before) {
      throw new Error(
        `${check.name} runs after ${check.after}, no check before it`
      );
    }
    ended.set(
      check.name,
      (async () => {
        await before;
        await slot();
        try {
          const outcome = await run(check);
          outcomes.push(outcome);
          report(outcome);
          return outcome;
        } finally {
          free();
        }
      })()
    );
  }
  await Promise.all(ended.values());

  const failed = outcomes.filter((outcome) => !outcome.ok);
  const wall = ((performance.now() - started) / 1000).toFixed(1);
  if (failed.length > 0) {
    console.error(
      `${what}: ${failed.length} of ${checks.length} checks failed in ${wall}s: ${failed.map((outcome) => outcome.check.name).join(", ")}`
    );
    process.exit(1);
  }
  console.log(`${what}: ${checks.length} checks passed in ${wall}s${tail}`);
  process.exit(0);
};
