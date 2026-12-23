/**
 * WHAT A STAGE ANSWERS AT `OWN_PATH` (stage.ts), AS ITS CANVAS PAGE READS
 * IT: the private modules of a states file's stories that run in a module
 * runner of their own, and their code (agent stage-host host.ts makes it, canvas
 * own.ts reads it). The page reads it off `fetch`, so it is JSON until this
 * parse reads it.
 */

import {
  array,
  type InferOutput,
  object,
  record,
  safeParse,
  string,
  union,
} from "valibot";

/** A private module's code as a story's runner evaluates it, or the error Vite's transform of it threw. A place in it is asked of the stage (`OWN_PATH` with `module`, `etag` and code-place.ts `PLACE_PARAM`). */
const OWN_CODE = union([
  object({
    code: string(),
    /** What it imports statically, each as its code names it: the runner takes them one by one, so the page loads those it holds together (agent canvas own.ts). */
    deps: array(string()),
    etag: string(),
  }),
  object({ error: string() }),
]);

/** A private module's code ({@link OWN_CODE}). */
export type OwnCode = InferOutput<typeof OWN_CODE>;

/** Each private module's code, by the address the page's code imports it at: what stands at {@link OwnAnswer} `code`. */
const OWN_MODULES = record(string(), OWN_CODE);

/** Each private module's code ({@link OWN_MODULES}). */
export type OwnModuleCodes = InferOutput<typeof OWN_MODULES>;

const OWN_ANSWER = object({
  /** Where the private modules' code stands, by its content's name ({@link OWN_CODE_PATH}): a browser keeps it across opens. */
  code: string(),
  /** The private modules, by the address the page's code imports each at (the dev server's base in it), the states file's, each runner's entry, first; none where its stories' setup brings none in. */
  urls: array(string()),
});

/** Where a stage serves private modules' code: `/@cawco/own-code/<its content's name>`, kept by a browser for good. */
export const OWN_CODE_PATH = "/@cawco/own-code/";

/** What a states file's stories hold of their own ({@link OWN_ANSWER}). */
export type OwnAnswer = InferOutput<typeof OWN_ANSWER>;

const unread = (file: string, issues: { message: string }[]): Error =>
  new Error(
    `The stage answered ${file}'s own modules in a shape the page does not read: ${issues.map((issue) => issue.message).join("; ")}`
  );

/** The stage's answer at `OWN_PATH` for states file `file`; one in no such shape throws, naming why. */
export const ownAnswer = (file: string, value: unknown): OwnAnswer => {
  const read = safeParse(OWN_ANSWER, value);
  if (!read.success) {
    throw unread(file, read.issues);
  }
  return read.output;
};

/** The private modules' code of states file `file` ({@link OWN_CODE_PATH}); one in no such shape throws, naming why. */
export const ownModuleCodes = (
  file: string,
  value: unknown
): OwnModuleCodes => {
  const read = safeParse(OWN_MODULES, value);
  if (!read.success) {
    throw unread(file, read.issues);
  }
  return read.output;
};
