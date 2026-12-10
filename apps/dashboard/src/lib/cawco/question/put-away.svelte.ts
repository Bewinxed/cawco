/**
 * The artifacts whose questions he put away in this tab (QuestionFloat's
 * Answer later): their questions stay waiting on the hub, unanswered, as
 * any ask he has not answered does, and are drawn on the page again once
 * he opens the artifact again, or presses its question's Answer on the
 * screen in the composer.
 */
import { SvelteSet } from "svelte/reactivity";

export const putAway = new SvelteSet<string>();
