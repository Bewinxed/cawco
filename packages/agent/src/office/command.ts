/**
 * `cawco office`: what an agent runs to work on a Word, Excel or PowerPoint
 * file (the office-files skill, packages/hub/skills/office-files/), and
 * what the daemon and the hub run to calculate a workbook in a process of
 * its own (core office-calculated.ts).
 *
 *   cawco office python [args…]           the Office tools' Python, refused
 *                                          unless every Paper doctor passed
 *   cawco office calculate <file>         the workbook calculated in place,
 *                                          replaced only when nothing else
 *                                          changed (package-gate.ts)
 *   cawco office calculate <file> --to <copy>
 *                                          its calculated copy written to
 *                                          <copy>, <file> as it was; what the
 *                                          engine could not do as JSON
 *
 * Exits 0 when it did what was asked, 3 when the gate kept the file as it
 * was, 2 on a usage error and 1 on any other failure.
 */
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { writeStateFile } from "@cawco/core/state-file";
import { Effect } from "effect";
import { runPromise } from "../daemon-runtime";
import { fromPromise } from "../rejected";
import { type Calculated, calculateWorkbook } from "./calculate";
import { gateCalculated } from "./package-gate";
import { pythonEnv, readyPython } from "./tools";

/** The exit code of a calculation the gate refused to write. */
const KEPT = 3;
/** The exit code of a usage error. */
const USAGE = 2;

const USAGE_WORDS = `Usage
  cawco office python [args...]              run a script with CawCo's Office tools (paper-docx, paper-pptx, paper-xlsx)
  cawco office calculate <file.xlsx>         work out the workbook's formulas again and save their values into it
  cawco office calculate <file.xlsx> --to <copy.xlsx>
                                             write the calculated workbook to <copy.xlsx>, leaving <file.xlsx> as it is`;

/** The engine's shortfalls in a calculation, as lines; none when it computed every formula. */
const shortfalls = (calculated: Calculated): string[] => [
  ...(calculated.unevaluated.length > 0
    ? [
        `${calculated.unevaluated.length} formula cell(s) could not be computed and keep the value the file stored: ${calculated.unevaluated
          .slice(0, 20)
          .map(
            (cell) =>
              `${cell.address}${cell.functions.length > 0 ? ` (${cell.functions.join(", ")})` : ""}`
          )
          .join(", ")}${calculated.unevaluated.length > 20 ? ", …" : ""}`,
      ]
    : []),
  ...(calculated.budgetExhausted
    ? [
        "The calculation ran out of its budget: the cells it did not reach keep their stored values.",
      ]
    : []),
  ...calculated.warnings.map(
    (warning) => `${warning.part}: ${warning.message}`
  ),
];

/** `cawco office python`: the environment's Python with `args`, its exit code passed on. */
const python = (args: readonly string[]) =>
  Effect.gen(function* () {
    const path = yield* readyPython();
    const child = Bun.spawn([path, ...args], {
      env: pythonEnv(),
      stdio: ["inherit", "inherit", "inherit"],
    });
    return yield* Effect.promise(() => child.exited);
  });

/** `cawco office calculate <file> --to <copy>`: the calculated copy written, the engine's shortfalls printed as JSON. */
const calculateTo = (file: string, copy: string) =>
  Effect.gen(function* () {
    const source = yield* fromPromise(() => Bun.file(file).bytes());
    const calculated = yield* calculateWorkbook(source);
    yield* fromPromise(() => writeStateFile(copy, calculated.bytes));
    console.log(
      JSON.stringify({
        changed: calculated.changed,
        unevaluated: calculated.unevaluated,
        budgetExhausted: calculated.budgetExhausted,
        warnings: calculated.warnings,
      })
    );
    return 0;
  });

/**
 * `cawco office calculate <file>`: the workbook calculated, and written over
 * itself when the gate finds nothing changed but what calculating may
 * change, and the file is as it was read.
 */
const calculateInPlace = (file: string) =>
  Effect.gen(function* () {
    const before = yield* fromPromise(() => stat(file));
    const source = yield* fromPromise(() => Bun.file(file).bytes());
    const calculated = yield* calculateWorkbook(source);
    const notes = shortfalls(calculated);
    if (!calculated.changed) {
      console.log(
        [`${file}: its values were already current.`, ...notes].join("\n")
      );
      return 0;
    }
    const scratch = yield* fromPromise(() =>
      mkdtemp(join(tmpdir(), "cawco-calculate-"))
    );
    const answer = yield* Effect.gen(function* () {
      const candidate = join(scratch, "calculated.xlsx");
      yield* fromPromise(() => Bun.write(candidate, calculated.bytes));
      return yield* gateCalculated(file, candidate);
    }).pipe(
      Effect.ensuring(
        fromPromise(() => rm(scratch, { recursive: true, force: true })).pipe(
          Effect.ignore
        )
      )
    );
    if (!answer.clean) {
      console.log(
        [
          `${file} was left as it was: calculating it would also change parts calculation never touches, so its stored values are not refreshed.`,
          ...answer.changes.map(
            (change) => `  ${change.part}: ${change.detail.join("; ")}`
          ),
          ...notes,
        ].join("\n")
      );
      return KEPT;
    }
    const now = yield* fromPromise(() => stat(file));
    if (now.mtimeMs !== before.mtimeMs || now.size !== before.size) {
      console.log(
        `${file} was left as it was: it changed while it was being calculated. Run the command again.`
      );
      return KEPT;
    }
    yield* fromPromise(() =>
      writeStateFile(file, calculated.bytes, {
        inPlace: true,
        // biome-ignore lint/suspicious/noBitwiseOperators: a mode's permission bits
        mode: before.mode & 0o777,
      })
    );
    console.log(
      [
        `${file}: its formulas were worked out again and their values saved into it.`,
        ...notes,
      ].join("\n")
    );
    return 0;
  });

/** The words of what failed, for any error the commands give. */
const failureWords = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** `cawco office <args>`, answered with its exit code. */
export const runOffice = async (args: readonly string[]): Promise<number> => {
  const [verb, ...rest] = args;
  let work: Effect.Effect<number, unknown> | undefined;
  if (verb === "python") {
    work = python(rest);
  } else if (verb === "calculate") {
    const at = rest.indexOf("--to");
    const copy = at >= 0 ? rest[at + 1] : undefined;
    const files =
      at < 0
        ? rest
        : rest.filter((_, index) => index !== at && index !== at + 1);
    const [file] = files;
    if (file && files.length === 1 && (at < 0 || copy)) {
      work = copy ? calculateTo(file, copy) : calculateInPlace(file);
    }
  }
  if (!work) {
    console.error(USAGE_WORDS);
    return USAGE;
  }
  return await runPromise(work).catch((error: unknown) => {
    console.error(`cawco office ${verb}: ${failureWords(error)}`);
    return 1;
  });
};
