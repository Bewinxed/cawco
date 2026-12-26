/**
 * All a conversation's composer is handed (Composer `fleet`): its parts
 * (composer-parts.ts) and the two cards an ask stands as on its stack. Every
 * composer in the app is handed it, so each part is in its first frame.
 * Composer knows it by its type alone, so a comment's reply (the artifact
 * page's comment kit, a comment card) loads none of it.
 */
import { type ComposerFleet, composerParts } from "./composer-parts";
import ParkedPrompt from "./ParkedPromptLater.svelte";
import Prompt from "./Prompt.svelte";

export const composerFleet: ComposerFleet = {
  ...composerParts,
  ParkedPrompt,
  Prompt,
};
