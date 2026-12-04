/**
 * Markdown as the server draws it whole, for a region the browser never
 * takes (served-root `drawsStill`): the words as svelte-words renders them
 * (`renderMarkdown`), and each element a snippet takes drawn by that
 * snippet in its placeholder, where the browser's `markdown` attachment
 * would mount it after the page has loaded. Rendered elsewhere, a fence is
 * the plain `<pre>` Words writes until the snippet mounts its code well.
 */
import type { Snippet } from "svelte";
import {
  type MarkdownInput,
  type MarkdownSnippets,
  renderMarkdown,
} from "svelte-words";
import { serverRender } from "#lib/platform/served-root/server-render.js";
import StillSlot from "./still-slot.svelte";

/** A placeholder svelte-words writes: its tag, the snippet's kind, its value as escaped JSON. */
const PLACEHOLDER =
  /<(div|span) data-words-snippet="([A-Za-z]+)" data-words-value="([^"]*)" style="display:contents">/gu;

const ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&#x27;": "'",
};
const ENTITY = /&(?:amp|lt|gt|quot|#39|#x27);/gu;
const unescaped = (value: string) =>
  value.replace(ENTITY, (entity) => ENTITIES[entity] ?? entity);

/** Where the element of `tag` opened before `from` closes, counting the same tag nested in it; -1 unclosed. */
function closeOf(html: string, tag: string, from: number): number {
  const edge = new RegExp(`<${tag}[\\s>]|</${tag}>`, "gu");
  edge.lastIndex = from;
  let depth = 1;
  for (let found = edge.exec(html); found; found = edge.exec(html)) {
    depth += found[0].startsWith("</") ? -1 : 1;
    if (depth === 0) {
      return found.index;
    }
  }
  return -1;
}

/** `snippet` drawn with `value`, as HTML; null when it cannot be drawn whole at once. */
function drawn(
  snippet: unknown,
  value: unknown,
  context: Map<unknown, unknown> | undefined
): string | null {
  if (!(serverRender && typeof snippet === "function")) {
    return null;
  }
  try {
    return serverRender(StillSlot, {
      context,
      props: { snippet: snippet as Snippet<[unknown]>, value },
    }).body;
  } catch {
    return null;
  }
}

/** `input`'s HTML with each placeholder holding its snippet's drawing, the words' own where none draws. */
export function stillMarkdown(input: MarkdownInput): string {
  const html = renderMarkdown(input);
  const snippets: MarkdownSnippets = input;
  let out = "";
  let at = 0;
  PLACEHOLDER.lastIndex = 0;
  for (
    let found = PLACEHOLDER.exec(html);
    found;
    found = PLACEHOLDER.exec(html)
  ) {
    const [open, tag = "div", kind = "", raw = ""] = found;
    const start = found.index + open.length;
    const end = closeOf(html, tag, start);
    if (end < 0) {
      break;
    }
    const snippet = snippets[kind as keyof MarkdownSnippets];
    const value: unknown = JSON.parse(unescaped(raw));
    out +=
      html.slice(at, start) +
      (drawn(snippet, value, input.context) ?? html.slice(start, end));
    at = end;
    PLACEHOLDER.lastIndex = end;
  }
  return out + html.slice(at);
}
