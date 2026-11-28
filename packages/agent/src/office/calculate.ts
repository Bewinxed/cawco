/**
 * THE ONE CALCULATION OF A WORKBOOK (tsk-587 D12): a workbook's bytes
 * worked out again from its formulas by BetterOffice's engine
 * (`@betteroffice/xlsx`, Apache-2.0, Rust compiled to WebAssembly), headless,
 * inside CawCo's own process. Its lean core is embedded in the binary as a
 * file (`with { type: "file" }`, as scripts/build-binary.ts embeds the
 * daemon's other assets) and loaded with `{ png: false }`; `initWasm` and
 * `openWorkbook` come from the package root (its `/headless` export holds
 * grid geometry only).
 *
 * The workbook is opened with `recalculate: 'stale'` and a clock, and saved
 * after an explicit `recalculate()`: a save without one returns the source
 * unchanged, however stale its results (the D12 checks, project folder
 * assets/4bf0781e/calc-checks/report.md, check 1). No call tells a
 * workbook's stored results current from stale (check 9), so every caller
 * calculates. The save rewrites only formula values, chart caches and the
 * calc chain, patching each sheet in place (check 4). A formula the engine
 * cannot evaluate keeps the value the file stored, and is named in
 * {@link Calculated.unevaluated}.
 *
 * Its two uses run it in a process of their own (office/command.ts), since
 * a large workbook holds the thread for seconds and hundreds of MB: `cawco
 * office calculate` in place, behind the write gate (package-gate.ts), and
 * the calculated copy the daemon and the hub serve (core office-calculated.ts).
 */
import {
  initWasm,
  openWorkbook,
  type SaveWarning,
  type UnevaluatedCellStatus,
} from "@betteroffice/xlsx";
import { Clock, Effect, Schema } from "effect";
import wasmPath from "../../node_modules/@betteroffice/xlsx/dist/generated/xlsx_wasm_lean_bg.wasm" with { type: "file" };
import { fromPromise } from "../rejected";

/** A workbook's bytes worked out again, and what the engine could not do. */
export interface Calculated {
  /** The engine ran out of its budget: the cells it did not reach keep their stored values. */
  readonly budgetExhausted: boolean;
  /** The workbook as calculated. */
  readonly bytes: Uint8Array;
  /** Whether the bytes differ from the workbook's own. */
  readonly changed: boolean;
  /** Cells whose calculation hit the engine's limits. */
  readonly limited: readonly string[];
  /** Formula cells the engine could not compute (an add-in's function, an unknown name): each keeps the value the file stored. */
  readonly unevaluated: readonly UnevaluatedCellStatus[];
  /** Parts the save wrote differently from what the workbook holds, each with why. */
  readonly warnings: readonly SaveWarning[];
}

/** The bytes are no workbook the engine can read, or the engine could not load. */
export class WorkbookUncalculated extends Schema.TaggedError<WorkbookUncalculated>()(
  "WorkbookUncalculated",
  { message: Schema.String }
) {}

/** Ms in a day. */
const DAY_MS = 86_400_000;
/** The 1900 date system's serial of 1970-01-01 (days since 1899-12-30). */
const EPOCH_SERIAL = 25_569;

/**
 * Now in this machine's local time as a 1900 date-system serial, the clock
 * the engine reads for TODAY() and NOW() (WorkbookCalculationContext
 * `nowSerial`: "Current local date and time").
 */
const localNowSerial = Effect.map(Clock.currentTimeMillis, (ms) => {
  const offsetMinutes = new Date(ms).getTimezoneOffset();
  return ms / DAY_MS + EPOCH_SERIAL - offsetMinutes / 1440;
});

/** The engine loaded; a second call shares the first's load. */
const engine = fromPromise(async () =>
  initWasm(await Bun.file(wasmPath).bytes(), { png: false })
).pipe(
  Effect.mapError(
    (error) =>
      new WorkbookUncalculated({
        message: `BetterOffice's engine could not load: ${error.message}`,
      })
  )
);

/**
 * `source`, a workbook's bytes, calculated at this machine's local time.
 * RAND() draws from one fixed seed, so the same bytes at the same time
 * calculate to the same bytes.
 */
export const calculateWorkbook = Effect.fn("calculateWorkbook")(function* (
  source: Uint8Array
): Effect.fn.Return<Calculated, WorkbookUncalculated> {
  yield* engine;
  const nowSerial = yield* localNowSerial;
  return yield* Effect.acquireUseRelease(
    Effect.try({
      try: () =>
        openWorkbook(source, {
          recalculate: "stale",
          calculation: { nowSerial, randSeed: 1 },
        }),
      catch: (error) =>
        new WorkbookUncalculated({
          message: `BetterOffice could not open it as a workbook: ${error instanceof Error ? error.message : String(error)}`,
        }),
    }),
    (handle) =>
      Effect.try({
        try: (): Calculated => {
          const status = handle.recalculate();
          const saved = handle.saveWithWarnings();
          return {
            bytes: saved.bytes,
            budgetExhausted: status.budgetExhausted ?? false,
            changed: !Buffer.from(source).equals(saved.bytes),
            limited: status.limitedCells,
            unevaluated: status.unevaluatedCells ?? [],
            warnings: saved.warnings,
          };
        },
        catch: (error) =>
          new WorkbookUncalculated({
            message: `BetterOffice could not calculate it: ${error instanceof Error ? error.message : String(error)}`,
          }),
      }),
    (handle) => Effect.sync(() => handle.dispose())
  );
});
