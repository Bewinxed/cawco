/**
 * What a session hands another as files in its `$TMPDIR/inputs/`: one entry
 * of `delegate`'s and `handoff`'s `inputs`. A path string is a file or a
 * folder on the caller's machine, admitted file by file and copied there, a
 * folder as its tree (agent inputs.ts); every other entry names
 * something the hub already holds, or carries its bytes, and the hub writes
 * it as a file itself (hub handed-inputs.ts `createHandedInputs`), refused in
 * words when the caller may not read it or it names nothing.
 *
 * An id an entry names is read as every tool reads one (hub handles.ts):
 * whole, by its short id, or by a handle like `cockpit#5a167bde`.
 *
 * - `report`: a work item's report, by its item id or its session's;
 * - `artifact`: a page or decision page with its picks and notes, a preview
 *   with a pass into it for the receiver's browser and its latest picture, a
 *   canvas as its scene and picture, a design graph as its states files,
 *   stories and frames as its stage drew them;
 * - `pins`: an artifact's pins, each with its thread;
 * - `find`: a `find` hit's ref, as the turns around it;
 * - `attachment`: a file or picture a session's messages carried, by its id
 *   or its name as Files lists it ("Picture 2"), or a picture the hub sent
 *   it by the name its turn's line gave it (attachments.ts
 *   `attachedPictureLine`), the caller's own session's unless `session`
 *   names another of its tree;
 * - `assets`: the files an item's `outputs` put in its project's folder, at
 *   any depth and landing with their folders, by its item id or its
 *   session's;
 * - `files` with `at`: text files at the place `at` names (hub places.ts: a
 *   workspace, a session, a work item, an artifact drawn from one), by
 *   their paths from its root, read where they are, when the caller
 *   reaches it to see (hub reach.ts);
 * - `text`: words the caller writes, under `name`;
 * - `blob`: bytes the caller holds, base64, under `name`.
 */
import { cutShort } from "@cawco/core/words/helpers";
import { z } from "zod";

/** An id, ref or path an entry points at: a path runs to Linux PATH_MAX, 4,096. */
// @limit external: Linux PATH_MAX, 4,096 bytes (limits.h)
const ref = z.string().min(1).max(4096);

/** One path component: not `.` or `..`, no slash. */
const ONE_COMPONENT = /^(?!\.\.?$)[^/\\]+$/u;
const SEPARATORS = /[/\\]+/gu;
const UNSAFE = /[^\w.@+-]+/gu;
const LEADING_DOTS = /^[.-]+/u;

/** A file name an entry lands under: one path component, to Linux NAME_MAX, 255. */
const fileName = z
  .string()
  .min(1)
  // @limit external: Linux NAME_MAX, 255 bytes (limits.h)
  .max(255)
  .regex(ONE_COMPONENT, "a file name, with no folder");

/**
 * One entry of `inputs`, every kind the hub resolves; an object with a key
 * it does not name is refused. The one check every caller's entries meet
 * ({@link handedInputs}).
 */
const HANDED_INPUT = z.union([
  z.string().min(1),
  z.strictObject({ report: ref }),
  z.strictObject({ artifact: ref }),
  z.strictObject({ pins: ref }),
  z.strictObject({ find: ref }),
  z.strictObject({ attachment: ref, session: ref.optional() }),
  z.strictObject({ assets: ref }),
  z.strictObject({ files: z.union([ref, z.array(ref).min(1)]), at: ref }),
  z.strictObject({ text: z.string(), name: fileName }),
  z.strictObject({ blob: z.string(), name: fileName }),
]);

/**
 * `inputs` as a tool lists it to a harness: a path, or an object of string
 * fields, its kinds said in the tool's words. Open and small, as every
 * session's handoff lists it: the nine shapes of {@link HANDED_INPUT} as
 * JSON schema cost a leaf's toolset some 300 tokens, and OpenCode's input
 * repair deletes the keys a schema with `additionalProperties: false` does
 * not name (hub delegation-tools.ts `tool`). The hub checks each entry
 * against {@link HANDED_INPUT} ({@link handedInputs}).
 */
export const handedInputsListed = z.array(
  z.union([
    z.string().min(1),
    z.object({}).catchall(z.union([z.string(), z.array(z.string())])),
  ])
);

export type HandedInput = z.infer<typeof HANDED_INPUT>;

/** An entry that names something the hub holds or carries its bytes: every kind but a path. */
export type HeldInput = Exclude<HandedInput, string>;

/** Every entry's shape, in the words a refusal shows. */
const HANDED_SHAPES =
  "an absolute path to a file or folder, or one of { report: id }, { artifact: id }, { pins: artifact id }, { find: ref }, { attachment: id, name, picture-<hash>.<ext> or a task comment's /api/files/<hash>, session?: id }, { assets: item id }, { files: path or paths from its root, at: workspace, session, item or artifact }, { text, name }, { blob: base64, name }";

/**
 * `value` as {@link HandedInput}s, or why it is none: each entry's place
 * and the shapes it may take. The one check every caller's `inputs` meets.
 */
export const handedInputs = (
  value: unknown
): { inputs: HandedInput[] } | { refused: string } => {
  if (!Array.isArray(value)) {
    return { refused: `inputs is a list: each entry ${HANDED_SHAPES}` };
  }
  const inputs: HandedInput[] = [];
  for (const [at, entry] of value.entries()) {
    const parsed = HANDED_INPUT.safeParse(entry);
    if (!parsed.success) {
      return {
        refused: `inputs[${at}] (${cutShort(String(JSON.stringify(entry)), 120)}) is none of the shapes it takes: ${HANDED_SHAPES}`,
      };
    }
    inputs.push(parsed.data);
  }
  return { inputs };
};

/** The most bytes a file name holds. */
// @limit external: a file name holds 255 bytes on Linux (NAME_MAX, limits.h)
const NAME_MAX = 255;

const ENCODER = new TextEncoder();

/** `text` cut to the most whole characters that weigh `room` bytes or less. */
const withinBytes = (text: string, room: number): string => {
  let kept = "";
  let weight = 0;
  for (const character of text) {
    weight += ENCODER.encode(character).length;
    if (weight > room) {
      break;
    }
    kept += character;
  }
  return kept;
};

/**
 * A name, made one path component an input may land under in `inputs/`:
 * cut to what the file name's other parts (`around`, their bytes: the
 * prefix and the extension the caller puts round it) leave of
 * {@link NAME_MAX}.
 */
export const inputFileName = (raw: string, around: string): string => {
  const name = withinBytes(
    raw.replace(SEPARATORS, "-").replace(UNSAFE, "-").replace(LEADING_DOTS, ""),
    NAME_MAX - ENCODER.encode(around).length
  );
  return name || "input";
};
