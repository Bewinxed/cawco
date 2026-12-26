/** What a delivery says of a person's marks: where a mark stands and what was written. */

import type { PageAnchor } from "../comments/anchor";
import type { ChangedItem } from "../doc-meta";

/** A chain as a delivery says it: `IconAgent (Who.svelte:82:11) › story Agent (Who.stories.ts:5:14)`. */
export const chainWords = (anchor: PageAnchor): string | null => {
  const { chain, sheet } = anchor;
  if (!chain?.length) {
    return null;
  }
  return chain
    .map((link, i) => {
      const story = sheet && i === chain.length - 1 ? "story " : "";
      return `${story}${link.component} (${link.file}:${link.line}:${link.column})`;
    })
    .join(" › ");
};

/** A comment, reply or answer turned away because the artifact's comments hold `held` of `most` bytes. */
export const commentsFull = (
  held: number,
  most: number,
  what: "reply" | "answer" | "page"
): string =>
  `This page's comments hold ${held.toLocaleString("en-US")} of ${most.toLocaleString("en-US")} bytes, so ${what === "page" ? "they hold no more" : `the ${what} wasn't kept`}. Resolve or delete a comment, then try again.`;

/**
 * The person's own words in a delivery, as they wrote them, after `opens`:
 * a list item, each further line of theirs indented under it. Never quoted
 * as JSON: a skill they name on a line of its own or in quotes would read as
 * `\\n/name`, which no harness takes for one (skill-words.ts).
 */
const saidLine = (opens: string, text: string): string =>
  `${opens}${underItem(text)}`;
/** What a further line of the person's words stands under its item by. */
export const UNDER = "  ";
/** `text` in a list item, each further line of it under the item. */
export const underItem = (text: string): string =>
  text.replaceAll("\n", `\n${UNDER}`);

/** What a delivery's line of the person's note opens with. */
const NOTED = "- My note with these comments: ";

/** A delivery's line for the person's note with the comments they held and sent together. */
export const notedLine = (text: string): string => saidLine(NOTED, text);

/** What stands over the files the person sent with the comments they held, where they wrote no note. */
export const notedFilesLine = "- With all of these comments:";

/** A delivery's line for what an update changed under a comment the agent didn't answer: its element, before and after. */
export const askedAgainLine = (item: ChangedItem): string =>
  `- Your update changed ${item.element ?? "it"}${item.before === undefined ? "" : ` from ${JSON.stringify(item.before)}`} to ${JSON.stringify(item.after ?? item.label)}${item.moved ? ", and moved it" : ""}.`;

/** What a delivery's line of the person's words in a pin's thread opens with. */
const WROTE = "- I wrote: ";

/** A delivery's line for the person's words in a pin's thread. */
export const wroteLine = (text: string): string => saidLine(WROTE, text);

/**
 * What the person wrote in delivery `text`, each item whole ({@link
 * wroteLine}, {@link notedLine}), in order: a send's `personSaid`. Whatever
 * else a delivery quotes (an element's text, a file's name) stands inside
 * a line of its own, so none of it opens as one of these.
 */
export const wroteLinesOf = (text: string): string[] => {
  const items: string[] = [];
  let open = false;
  for (const line of text.split("\n")) {
    if (line.startsWith(WROTE) || line.startsWith(NOTED)) {
      items.push(line);
      open = true;
    } else if (open && line.startsWith(UNDER)) {
      items.push(`${items.pop()}\n${line}`);
    } else {
      open = false;
    }
  }
  return items;
};

/**
 * A delivery's opening section when the marks stand on files in another
 * session's place than the holder's own (hub artifacts/marks.ts
 * `deliverMarks`): where they are, and the one call that routes them to
 * that place's session, warm or cold.
 */
export const elsewhereSection = (place: string, artifact: string): string =>
  `## Where these stand\n- These marks stand on files in ${place}, not in your own workspace. Route them with handoff({ target: "${place}", inputs: [{ pins: "${artifact}" }] }) while its session is warm, or delegate({ from: "${place}", inputs: [{ pins: "${artifact}" }] }) once it is cold or ended.`;

/** A pin's line naming the states file and story it stands on, when those are in another session's place. */
export const statesFileLine = (file: string, story: string): string =>
  `- States file: ${file}, story ${story}`;
