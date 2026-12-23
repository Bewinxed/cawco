/**
 * What a stage answers for a place in code it made of its modules, a pack's
 * (stage.ts `PACKS_PATH`) or a story runner's (`OWN_PATH`), as its canvas
 * page reads it: the module, and the place in the code Vite serves of it.
 * JSON until this parse reads it.
 */
import {
  type InferOutput,
  nullable,
  number,
  object,
  safeParse,
  string,
} from "valibot";

const CODE_PLACE = object({
  /** From 1. */
  column: number(),
  /** From 1. */
  line: number(),
  /** The module's address on the stage. */
  path: string(),
});

/** A place in the code Vite serves of one module ({@link CODE_PLACE}). */
export type CodePlace = InferOutput<typeof CODE_PLACE>;

/** The place in `text`, the stage's answer; null where it knows of none. */
export const codePlaceOf = (text: string): CodePlace | null => {
  const read = safeParse(nullable(CODE_PLACE), JSON.parse(text));
  return read.success ? read.output : null;
};

/** A place asked of a stage as `<line>:<column>`, both from 1, in the query `at`. */
export const PLACE_PARAM = "at";
const ASKED = /^(\d+):(\d+)$/u;

/** The place `query` asks for ({@link PLACE_PARAM}); null for none. */
export const placeAskedIn = (
  query: URLSearchParams
): { column: number; line: number } | null => {
  const at = query.get(PLACE_PARAM)?.match(ASKED);
  return at ? { line: Number(at[1]), column: Number(at[2]) } : null;
};
