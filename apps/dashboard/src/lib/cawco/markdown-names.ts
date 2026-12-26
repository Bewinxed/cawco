/**
 * What markdown draws of CawCo where no store is held to open a thing from
 * (an artifact's own tab): each reference and each skill as its chip, named
 * and not pressed.
 */
import { isOneOf } from "@cawco/core/one-of";
import { parseReference, REFERENCE_KINDS } from "@cawco/core/references";
import { type MarkdownFleet, plainReferenceOf } from "./markdown-fleet";
import ReferenceName from "./ReferenceName.svelte";
import SkillName from "./SkillName.svelte";

export const namedMarkdown: MarkdownFleet = {
  referenceOf: (href) => {
    const reference = parseReference(href);
    if (!(reference && isOneOf(REFERENCE_KINDS, reference.kind))) {
      return plainReferenceOf(href);
    }
    const { id, kind } = reference;
    return { draw: "element", element: ReferenceName, id, kind };
  },
  SkillChip: SkillName,
  // No store to ask the hub from: the picture stands as its words.
  writtenBytes: () => null,
};
