/**
 * The write gate of a calculated workbook (tsk-587 D12): whether the
 * workbook as calculated differs from the workbook as it was only where
 * calculating may change it, read by paper-xlsx's `diff_package` in CawCo's
 * Office tools environment (package-gate.py says what may change, and how
 * it is compared). The gate is what lets `cawco office calculate` replace a
 * file: anything else changed, and the file stays as it was.
 */
import { Duration, Effect, Schema } from "effect";
import { z } from "zod";
import gateScript from "./package-gate.py" with { type: "text" };
import { jsonOf, runProgram } from "./run";
import { type OfficeToolsUnready, pythonEnv, readyPython } from "./tools";

// @limit measured: paper-xlsx compared the 2.8 MB excel-large workbook's parts in seconds in the D12 checks (project folder assets/4bf0781e/calc-checks/report.md); ten minutes is a workbook far past any the checks saw
const GATE_TIMEOUT = Duration.minutes(10);

/** What the gate prints: whether nothing else changed, and each part that did with what in it. */
const GateAnswer = z.object({
  clean: z.boolean(),
  changes: z.array(z.object({ part: z.string(), detail: z.array(z.string()) })),
});
export type GateAnswer = z.output<typeof GateAnswer>;

/** The gate could not read the two workbooks, or answered nothing it could be read by. */
export class GateFailed extends Schema.TaggedError<GateFailed>()("GateFailed", {
  message: Schema.String,
}) {}

/**
 * What changed from the workbook at `before` to the one at `after` besides
 * what calculating may change: `clean` when nothing did.
 */
export const gateCalculated = Effect.fn("gateCalculated")(function* (
  before: string,
  after: string
): Effect.fn.Return<GateAnswer, GateFailed | OfficeToolsUnready> {
  const python = yield* readyPython();
  const ran = yield* runProgram(
    [python, "-I", "-c", gateScript, before, after],
    pythonEnv(),
    GATE_TIMEOUT
  ).pipe(
    Effect.mapError(
      (error) =>
        new GateFailed({
          message: `paper-xlsx could not be run: ${error.message}`,
        })
    )
  );
  const answer =
    ran.code === 0 ? GateAnswer.safeParse(jsonOf(ran.stdout)) : undefined;
  if (!answer?.success) {
    return yield* new GateFailed({
      message: `paper-xlsx's diff_package refused to compare them: ${(ran.stderr || ran.stdout).trim().split("\n").slice(-3).join(" ")}`,
    });
  }
  return answer.data;
});
