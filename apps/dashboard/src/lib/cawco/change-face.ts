/**
 * The two ends of a changed spot's chip (core references.ts `changeLink`),
 * read off its own link: its mark, the kind of thing that changed, and its
 * status, what happened to it. A link from before the hub wrote either has
 * the mark of the artifact it is on and no status: that is all it knows.
 */
import type { ReferenceFace } from "@cawco/core/reference-faces";
import { changeReference } from "@cawco/core/references";
import { commentWords } from "@cawco/core/words/comments";
import { artifactNamed } from "./artifact-names.svelte";

export function changeFace(id: string): {
  mark: Extract<ReferenceFace["mark"], { of: "change" }>;
  standing: ReferenceFace["standing"];
} {
  const named = changeReference(id);
  const changed = named?.changed ?? null;
  return {
    mark: {
      of: "change",
      kind: (named && artifactNamed(named.artifact)?.kind) || "page",
      thing: changed?.thing ?? null,
    },
    standing: changed && {
      as: "change",
      how: changed.how,
      words: commentWords.changedHow(changed.how),
    },
  };
}
