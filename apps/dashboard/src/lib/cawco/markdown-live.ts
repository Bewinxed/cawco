/**
 * The live fleet markdown reads (markdown-fleet.ts): references drawn by
 * the dashboard's registry (references.ts), whose chips read the store, the
 * comment and skill chips, and a written path's file. The app's hosts provide it: the app's layout, a project
 * view's page, and an artifact's pane once its comment kit has loaded.
 */
import CommentChip from "./CommentChip.svelte";
import type { MarkdownFleet } from "./markdown-fleet";
import { writtenBytes } from "./reference-things.svelte";
import { referenceOf } from "./references";
import SkillChip from "./SkillChip.svelte";

export const liveMarkdown: MarkdownFleet = {
  CommentChip,
  referenceOf,
  SkillChip,
  writtenBytes,
};
