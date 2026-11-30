/**
 * CawCo's Office tools on this machine (tsk-587 D3): a Python environment of
 * CawCo's own, made with uv in the host's cache (core host-policy.ts
 * `officeToolsDir`), holding Paper's three packages at their latest release:
 * `paper-docx`, `paper-pptx` and `paper-xlsx`, MIT forks of python-docx,
 * python-pptx and openpyxl that keep what they do not understand and refuse
 * an edit they cannot make safely. The environment is CawCo's alone because
 * the packages keep their upstream import names and cannot share one with
 * python-docx, python-pptx or openpyxl (paper-docx#63, paper-pptx#55,
 * paper-xlsx#59), so nothing a person's own projects install is touched.
 *
 * - The daemon sets it up ({@link keepOfficeTools}): at start, again each
 *   {@link UPGRADE_EVERY_MS} to take each package's newest release, and on
 *   the house backoff while it is not ready (no uv yet, no network).
 * - Each setup ends with every package's doctor (`python -m
 *   paper_docx_doctor` and its siblings), and its outcome is written to the
 *   record beside the environment ({@link OfficeToolsRecord}), which the
 *   machine's capabilities report ({@link officeToolsItem}) and every use
 *   reads ({@link readyPython}): an environment whose last doctors did not
 *   all pass is never run.
 *
 * Python is uv's to find: the machine's own, else one uv fetches into the
 * tools' folder (`UV_PYTHON_INSTALL_DIR`), where a workspace reads it too.
 */
import { join } from "node:path";
import type { MachineCapability } from "@cawco/core/capabilities";
import { backoffSchedule } from "@cawco/core/effect/backoff-schedule";
import { officeToolsDir } from "@cawco/core/paths/host-policy";
import { readRecord, writeStateFile } from "@cawco/core/state-file";
import { packageInstall } from "@cawco/core/workspace-needs";
import { Clock, Duration, Effect, Schedule, Schema } from "effect";
import { z } from "zod";
import { fromPromise } from "../rejected";
import { resolveBin, toolEnv } from "../tools";
import { jsonOf, type Ran, runProgram } from "./run";

/** Paper's packages, each with the module its doctor runs as. */
const PAPER_PACKAGES = [
  { name: "paper-docx", doctor: "paper_docx_doctor" },
  { name: "paper-pptx", doctor: "paper_pptx_doctor" },
  { name: "paper-xlsx", doctor: "paper_xlsx_doctor" },
] as const;

/** The Python versions the packages declare (`Requires-Python: >=3.9` in each 0.2.x release's metadata). */
const PYTHON_REQUEST = ">=3.9";

// @limit owner: dependencies stay on their latest release (fleet memory, "Primitives first"); a day bounds how long a machine runs a release behind
const UPGRADE_EVERY_MS = 24 * 60 * 60 * 1000;

// @limit measured: a cold `uv pip install` of the three packages with lxml and pillow took 0.5 s to resolve and under 2 s to install on build-box (2026-11-28); ten minutes covers a slow link fetching a Python too
const STEP_TIMEOUT = Duration.minutes(10);

/**
 * The house backoff while the tools are not ready: from a minute to an
 * hour, never giving up, since what makes them ready (uv installed, the
 * network back) says nothing to the daemon.
 */
const UNREADY_RETRIES = {
  // @limit owner: a person who installs uv after reading the machine's report sees the tools within the hour, without a restart
  firstMs: 60 * 1000,
  mostMs: 60 * 60 * 1000,
  giveUp: {
    never:
      "what makes the tools ready (uv installed, the network back) tells the daemon nothing; an hour apart bounds the cost",
  },
} as const;

/** The environment's folder in {@link officeToolsDir}. */
const venvDir = (): string => join(officeToolsDir(), "venv");

/** The environment's Python. */
const venvPython = (): string => join(venvDir(), "bin", "python");

/** The record of the last setup, beside the environment. */
const recordPath = (): string => join(officeToolsDir(), "status.json");

/** What the last setup left: written by the daemon, read by the capabilities probe and every use. */
const OfficeToolsRecord = z.object({
  /** When the setup ended, ms since the epoch. */
  at: z.number(),
  /** Every package installed and every doctor passed. */
  ready: z.boolean(),
  /** Each package's installed version. */
  packages: z.array(z.object({ name: z.string(), version: z.string() })),
  /** The step that failed, and what it said; a failed upgrade of a ready environment leaves `ready` true. */
  failure: z
    .object({
      step: z.enum(["uv", "venv", "install", "list", "doctor"]),
      output: z.string(),
    })
    .optional(),
});
export type OfficeToolsRecord = z.output<typeof OfficeToolsRecord>;

/** The Office tools cannot be used here: the words say why and what to do. */
export class OfficeToolsUnready extends Schema.TaggedError<OfficeToolsUnready>()(
  "OfficeToolsUnready",
  { message: Schema.String }
) {}

/** The last setup's record; none before the first. */
const readOfficeTools = (): Effect.Effect<
  OfficeToolsRecord | undefined,
  OfficeToolsUnready
> =>
  fromPromise(() => readRecord(recordPath(), OfficeToolsRecord)).pipe(
    Effect.mapError(
      (error) =>
        new OfficeToolsUnready({
          message: `The Office tools' record at ${recordPath()} could not be read: ${error.message}`,
        })
    )
  );

/** What installs uv on this platform, as uv's own docs give it (docs.astral.sh/uv/getting-started/installation). */
const uvInstall = (): string =>
  process.platform === "darwin"
    ? "brew install uv"
    : "curl -LsSf https://astral.sh/uv/install.sh | sh";

/** What installs a Python on this platform, for a machine uv could fetch none for. */
const pythonInstall = (): string =>
  process.platform === "darwin"
    ? "brew install python"
    : (packageInstall(["python3"]) ??
      "Install python3 with this Linux distribution's package manager");

/** The words for a record that is not ready. */
const unreadyWords = (record: OfficeToolsRecord | undefined): string => {
  if (!record) {
    return "CawCo has not set up its Office tools on this machine yet: the daemon sets them up when it starts.";
  }
  const { failure } = record;
  if (!failure) {
    return "CawCo's Office tools are not ready on this machine.";
  }
  switch (failure.step) {
    case "uv":
      return `CawCo's Office tools need uv, which this machine does not have. Install it with: ${uvInstall()}`;
    case "venv":
      return `uv found no Python ${PYTHON_REQUEST} on this machine and could not fetch one. Install Python; CawCo then sets its Office tools up on its own. uv said: ${failure.output}`;
    case "install":
    case "list":
      return `uv could not install Paper's packages: ${failure.output}`;
    case "doctor":
      return `A Paper package's doctor failed, so no Office edit may run here: ${failure.output}`;
    default:
      return failure.step satisfies never;
  }
};

/**
 * The environment's Python, when its last setup passed every doctor; else
 * {@link OfficeToolsUnready} with why. Every use of the environment goes
 * through it.
 */
export const readyPython = (): Effect.Effect<string, OfficeToolsUnready> =>
  readOfficeTools().pipe(
    Effect.flatMap((record) =>
      record?.ready
        ? Effect.succeed(venvPython())
        : Effect.fail(new OfficeToolsUnready({ message: unreadyWords(record) }))
    )
  );

/**
 * The machine's report of its Office tools (agent capabilities.ts), read
 * from the last setup's record and never setting anything up: available
 * when every doctor passed, with each package's version; else why, and what
 * to install when that is uv or a Python.
 */
export const officeToolsItem = async (): Promise<MachineCapability> => {
  const record = await readRecord(recordPath(), OfficeToolsRecord).catch(
    () => undefined
  );
  const uvMissing = !resolveBin("uv");
  let installCommand = "";
  if (uvMissing || record?.failure?.step === "uv") {
    installCommand = uvInstall();
  } else if (record?.failure?.step === "venv") {
    installCommand = pythonInstall();
  }
  const version = record?.packages
    .map((one) => `${one.name} ${one.version}`)
    .join(", ");
  return {
    id: "office-tools",
    available: !!record?.ready,
    installCommand,
    ...(record?.ready ? { path: venvPython() } : {}),
    ...(version ? { version } : {}),
    ...(record?.ready && !record.failure
      ? {}
      : {
          reason: unreadyWords(
            uvMissing
              ? {
                  at: 0,
                  ready: false,
                  packages: [],
                  failure: { step: "uv", output: "" },
                }
              : record
          ),
        }),
  };
};

/** `argv` run on the host with `env`, to its end or {@link STEP_TIMEOUT}. */
const run = (
  argv: readonly string[],
  env: Record<string, string | undefined>
): Effect.Effect<Ran, OfficeToolsUnready> =>
  runProgram(argv, env, STEP_TIMEOUT).pipe(
    Effect.mapError(
      (error) =>
        new OfficeToolsUnready({
          message: `${argv[0]} could not be run: ${error.message}`,
        })
    )
  );

/**
 * The env the environment's Python runs with: the host's, with nothing
 * that would point it at another Python's modules, so a person's own
 * environment never reaches it.
 */
export const pythonEnv = (): Record<string, string | undefined> => ({
  ...toolEnv(),
  VIRTUAL_ENV: undefined,
  PYTHONHOME: undefined,
  PYTHONPATH: undefined,
  PYTHONSTARTUP: undefined,
});

/** The env uv runs with: the host's, its Pythons fetched into the tools' folder. */
const uvEnv = (): Record<string, string | undefined> => ({
  ...pythonEnv(),
  UV_PYTHON_INSTALL_DIR: join(officeToolsDir(), "python"),
});

/** What `uv pip list --format json` prints: each installed distribution's name and version. */
const PipList = z.array(z.object({ name: z.string(), version: z.string() }));

/** The output of a failed step, trimmed to what names the cause. */
const said = (ran: Ran): string => {
  const output = `${ran.stdout}${ran.stderr}`.trim();
  return output.length > 2000
    ? `${output.slice(0, 1000)}\n…\n${output.slice(-1000)}`
    : output;
};

/**
 * One setup: the environment made when it is missing or its Python no
 * longer runs, Paper's packages installed or upgraded to their latest
 * release, each doctor run, and the record written. A failed upgrade of an
 * environment whose packages are there still runs the doctors, so a machine
 * offline keeps the release it had.
 */
const setUpOfficeTools = Effect.fn("setUpOfficeTools")(function* () {
  const write = (left: OfficeToolsRecord) =>
    fromPromise(() =>
      writeStateFile(recordPath(), `${JSON.stringify(left, null, 2)}\n`)
    );
  const at = yield* Clock.currentTimeMillis;
  const uv = resolveBin("uv");
  if (!uv) {
    const record: OfficeToolsRecord = {
      at,
      ready: false,
      packages: [],
      failure: { step: "uv", output: "uv is not on this machine's PATH" },
    };
    yield* write(record);
    return record;
  }
  const env = uvEnv();
  const python = venvPython();
  const healthy = yield* run([python, "-I", "-c", ""], env).pipe(
    Effect.map((ran) => ran.code === 0),
    Effect.orElseSucceed(() => false)
  );
  if (!healthy) {
    const made = yield* run(
      [uv, "venv", "--clear", "--python", PYTHON_REQUEST, venvDir()],
      env
    );
    if (made.code !== 0) {
      const record: OfficeToolsRecord = {
        at,
        ready: false,
        packages: [],
        failure: { step: "venv", output: said(made) },
      };
      yield* write(record);
      return record;
    }
  }
  const installed = yield* run(
    [
      uv,
      "pip",
      "install",
      "--python",
      python,
      "--upgrade",
      "--compile-bytecode",
      ...PAPER_PACKAGES.map((one) => one.name),
    ],
    env
  );
  const listed = yield* run(
    [uv, "pip", "list", "--python", python, "--format", "json"],
    env
  );
  const parsed =
    listed.code === 0 ? PipList.safeParse(jsonOf(listed.stdout)) : undefined;
  const packages = PAPER_PACKAGES.flatMap(({ name }) => {
    const found = parsed?.success
      ? parsed.data.find((one) => one.name === name)
      : undefined;
    return found ? [{ name, version: found.version }] : [];
  });
  const upgradeFailure =
    installed.code === 0
      ? undefined
      : ({ step: "install", output: said(installed) } as const);
  if (packages.length < PAPER_PACKAGES.length) {
    const record: OfficeToolsRecord = {
      at,
      ready: false,
      packages,
      failure: upgradeFailure ?? { step: "list", output: said(listed) },
    };
    yield* write(record);
    return record;
  }
  const doctors = yield* Effect.forEach(PAPER_PACKAGES, ({ doctor }) =>
    run([python, "-I", "-m", doctor], env)
  );
  const failed = doctors.filter((ran) => ran.code !== 0);
  const failure =
    failed.length > 0
      ? ({ step: "doctor", output: failed.map(said).join("\n") } as const)
      : upgradeFailure;
  const record: OfficeToolsRecord = {
    at,
    ready: failed.length === 0,
    packages,
    ...(failure ? { failure } : {}),
  };
  yield* write(record);
  return record;
});

/**
 * The daemon's hold on the Office tools (daemon.ts `startDaemon`, forked in
 * its scope): a setup now, then one each {@link UPGRADE_EVERY_MS} while they
 * are ready, and on {@link UNREADY_RETRIES} while they are not. A setup
 * that fails outright (its record unwritable) is said and tried again on
 * the same backoff.
 */
export const keepOfficeTools: Effect.Effect<never> = setUpOfficeTools().pipe(
  Effect.flatMap((record) =>
    record.ready
      ? Effect.succeed(record)
      : Effect.fail(new OfficeToolsUnready({ message: unreadyWords(record) }))
  ),
  Effect.tapError((error) =>
    Effect.logWarning(`[office] tools not ready: ${error.message}`)
  ),
  Effect.retry(backoffSchedule(UNREADY_RETRIES)),
  Effect.tap((record) =>
    Effect.logInfo(
      `[office] tools ready: ${record.packages.map((one) => `${one.name} ${one.version}`).join(", ")}`
    )
  ),
  Effect.ignore,
  Effect.repeat(Schedule.spaced(Duration.millis(UPGRADE_EVERY_MS))),
  Effect.andThen(Effect.never)
);
