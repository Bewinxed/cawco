/**
 * What an artifact owes its session (marks.ts delivers it), read from its
 * doc, one rule for the delivery and for what the row keeps of it
 * (schema.ts `artifacts.marksOwed`, written with each update: docs.ts
 * `keep`).
 */
import { withoutHeld } from "@cawco/core/comments/deliver";
import {
  type Pin,
  pinReady,
  pinSaid,
  pinUnsent,
  unheardEntries,
} from "@cawco/core/comments/model";
import { docMeta, getMeta } from "@cawco/core/doc-meta";
import { artifactToolWords } from "@cawco/core/words/artifact-tools";
import type { Doc } from "yjs";
import type { ArtifactRow } from "../db/artifacts";
import { sheetOf } from "./served";
import {
  heardFromBuild,
  type OwedError,
  storyErrorsOwed,
} from "./story-errors";

/** A section's problem as a delivery has heard it: the same one again is not news. */
export const errorKey = (error: OwedError): string =>
  error.previewed ??
  `${error.kind}:${error.file}:${error.line}:${error.column}:${error.message}`;

/**
 * The person's marks the session has not heard: each pin ready to go (core
 * `pinReady`, which holds back an apps' tap pin until its words are written;
 * until tsk-59), by number, what the person holds left out (core
 * `withoutHeld`). Ink goes only with its comment: a group no pin stands on
 * is never owed (the owner's pick, 2026-11-11: "Only when you comment on
 * it").
 */
export const pinsOwed = (pins: Iterable<Pin>): Pin[] =>
  [...pins]
    .map(withoutHeld)
    .filter((pin) => pinUnsent(pin) && pinReady(pin))
    .sort((a, b) => a.number - b.number);

/** The build's failure its session has yet to hear: a design's that waits on its first (unbuilt.ts), where no call of its heard it, or one's whose last build stands. */
const unbuiltOwed = (row: ArtifactRow, doc: Doc): OwedError[] => {
  const unbuilt = getMeta(doc, "unbuilt");
  const unbuildable = getMeta(doc, "unbuildable");
  let message: string | undefined;
  if (unbuilt) {
    message =
      unbuilt.why === undefined || unbuilt.heard
        ? undefined
        : artifactToolWords.unbuiltTold(unbuilt.why);
  } else if (unbuildable !== undefined) {
    message = artifactToolWords.unbuildableTold(unbuildable);
  }
  const file = sheetOf(row)?.files[0] ?? "";
  return message === undefined
    ? []
    : [
        {
          column: null,
          file,
          frame: null,
          kind: "page",
          line: null,
          message,
          sheets: [file],
        },
      ];
};
/** The sheet's errors the session has not heard: its stage's, its build's ({@link unbuiltOwed}), and those its stories threw where a Preview shows them (story-errors.ts). */
export const errorsOwed = (row: ArtifactRow, doc: Doc): OwedError[] => {
  if (row.kind !== "component") {
    return [];
  }
  const meta = docMeta(doc);
  const stage = meta.get("stage");
  const already = new Set(meta.get("errorsHeard") ?? []);
  const staged = stage?.errors ?? [];
  return [
    ...[...staged, ...unbuiltOwed(row, doc)].filter(
      (error) =>
        !(already.has(errorKey(error)) || heardFromBuild(error, already))
    ),
    ...storyErrorsOwed(row.id, meta.get("faults"), staged, already),
  ];
};
/** What the person saved from a sheet's inspector, or kept with Tune on a sheet's stage or a served preview, that the session has not heard: one section each. */
export const savesOwed = (row: ArtifactRow, doc: Doc): string[] =>
  row.kind === "component" || row.kind === "preview"
    ? (getMeta(doc, "saves") ?? [])
    : [];

/**
 * A short name for the set artifact `row` owes its session, null when it
 * owes nothing: it changes when what is owed does (a new or edited word, a
 * resolve, another error or save), so a set no one took is told apart from
 * one not tried yet.
 */
export const marksDigest = (
  row: ArtifactRow,
  doc: Doc,
  pins: Iterable<Pin>
): string | null => {
  const owed = pinsOwed(pins).map((pin) => [
    pin.id,
    pinSaid(pin),
    unheardEntries(pin).map((entry) => entry.id),
  ]);
  const errors = errorsOwed(row, doc).map(errorKey);
  const saves = savesOwed(row, doc);
  return owed.length + errors.length + saves.length === 0
    ? null
    : Bun.hash(JSON.stringify([owed, errors, saves])).toString(36);
};
