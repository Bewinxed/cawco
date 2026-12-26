<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants/lite";
  import { tv } from "#lib/utils.js";

  const markdownVariants = tv({
    variants: {
      /**
       * Prose standing in a surface whose type it takes (a release's notes
       * in a toast, a card or Configure › Updates): the surface's font and
       * ink, its paragraphs flush, its bullets a grid a row-gap apart with
       * muted markers, and long words broken anywhere. Only the structure
       * stays the prose's.
       */
      look: {
        surface:
          "[&_li]:wrap-anywhere font-inherit text-inherit [&_li]:m-0 [&_li]:p-0 [&_li]:marker:text-tx-2 [&_p]:m-0 [&_ul]:m-0 [&_ul]:grid [&_ul]:list-disc [&_ul]:gap-inside [&_ul]:ps-inset",
      },
    },
  });

  type MarkdownLooks = VariantProps<typeof markdownVariants>;
</script>

<script lang="ts">
  import { fencedLines } from "@cawco/core/markdown-code";
  import { untrack } from "svelte";
  import {
    Markdown,
    type MarkdownSnippets,
    type MarkdownWhen,
  } from "svelte-words";
  import { dur, motionOk } from "#lib/platform/motion/curves.svelte.js";
  import { cn } from "#lib/utils.js";
  import { draw, stepping } from "../collapsible/draw";
  import { BREAK, literalHtml } from "./literal-html";
  import { mermaidFor } from "./mermaid.svelte";
  import { PROSE } from "./prose.js";

  let {
    source,
    streaming = false,
    fades = false,
    look,
    class: className,
    marks = (words: string) => words,
    link,
    inlineCode,
    code,
    image,
    when,
  }: MarkdownLooks &
    MarkdownSnippets & {
      source: string;
      streaming?: boolean;
      /** Its prose root's own utilities, over the house prose (a surface whose
        type the prose takes, as the release notes' panel). */
      class?: string;
      /**
       * Fade in what each streamed chunk adds, and the last words a message
       * draws as it settles. Only ever the words a chunk ADDS: the text already
       * on screen when this mounts (a conversation opened mid-answer, a row
       * the virtualiser remounted) is never replayed.
       */
      fades?: boolean;
      /**
       * The words as the host marks them before they are drawn (cawco/Markdown:
       * a mention as a session's reference, a skill as its chip): the source
       * as it is when none is given.
       */
      marks?: (words: string) => string;
      /** Which links, code spans and fences the host's snippets take; the rest are drawn as markdown draws them. */
      when?: MarkdownWhen;
    } = $props();

  /**
   * The link destinations drawn: the web's, mail, phone, a path in the app,
   * and CawCo's rich references (`cawco:`, core references.ts), which the
   * host's `link` snippet draws (cawco/Markdown). Any other scheme is
   * dropped, and its link reads as its text.
   */
  const SCHEMES = new Set(["http", "https", "mailto", "tel", "cawco"]);
  const SCHEME = /^([a-z][a-z0-9+.-]*):/iu;
  const urlTransform = (url: string): string | null => {
    const scheme = SCHEME.exec(url)?.[1]?.toLowerCase();
    return scheme === undefined || SCHEMES.has(scheme) ? url : null;
  };

  /** A link with a destination outside the app opens beside it. */
  const ELSEWHERE = /^<a (?=[^>]*\shref="(?!\/))/u;
  /** Each `<br>` the words wrote, a line break (literal-html.ts). */
  const broken = (html: string): string => html.replaceAll(BREAK, "<br>");
  /** The element an HTML string opens with. */
  const OPENS = /^<[a-z][a-z0-9]*/u;
  /**
   * A block takes its direction from its own words, as GitHub draws each: an
   * Arabic paragraph starts at the right and the English one after it at the
   * left. A list says it once for its items, whose markers stand on its
   * start. What says a direction of its own inside it is no word of it, by
   * `dir="auto"`'s own rule: a code span (`inlineCode`), and a chip
   * (ui/chip `inline`).
   */
  const directed = (html: string): string =>
    html.replace(OPENS, '$& dir="auto"');
  /** Code spans, tags and entities, whose letters are not the words'. */
  const MARKUP = /<code\b.*?<\/code>|<[^>]*>|&[#\w]+;/gsu;
  /** The first letter is one of a script written right to left (Unicode's bidi classes R and AL). */
  const RIGHT_TO_LEFT =
    /^\P{L}*[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF\u{10800}-\u{10FFF}\u{1E800}-\u{1EFFF}]/u;
  /**
   * A table's columns run the way its first words do: an Arabic table's
   * first column stands at the right. Said here since `dir="auto"` on it
   * reads nothing of cells that say their own.
   */
  const columns = (html: string): string =>
    RIGHT_TO_LEFT.test(html.replaceAll(MARKUP, "")) ? ' dir="rtl"' : "";
  /**
   * A table scrolls sideways inside the prose's width, its edge fading
   * while more of it stands past that edge (the house edge fade), so a
   * column cut at the edge reads as more to scroll to. It reaches a pixel
   * past the words either side and gives it back as padding, so the ring
   * of a code chip on the first or last column's edge stands whole inside
   * the scroller's clip.
   */
  const components = {
    a: (html: string) =>
      html.replace(ELSEWHERE, '<a target="_blank" rel="noopener noreferrer" '),
    table: (html: string) =>
      `<div${columns(html)} class="kit-edge-fade -mx-px overflow-x-auto fold-flat px-px">${html}</div>`,
    p: (html: string) => directed(broken(html)),
    li: broken,
    td: (html: string) => directed(broken(html)),
    th: (html: string) => directed(broken(html)),
    h1: directed,
    h2: directed,
    h3: directed,
    h4: directed,
    h5: directed,
    h6: directed,
    ul: directed,
    ol: directed,
    inlineCode: (html: string) => html.replace(OPENS, '$& dir="ltr"'),
  };

  /**
   * The words as drawn: the host's marks, and raw HTML as the text it is
   * (literal-html.ts).
   */
  const written = (words: string): string => literalHtml(marks(words));

  /**
   * What is drawn of a streaming message: everything up to its last whole
   * word. A word still arriving ("crac" → "cracked") grows in place, and a
   * word that grows at the end of a line wraps to the next one — the last
   * word of a line dropping a line on every other chunk — and fades only its
   * first half in. Held back until the whitespace after it lands, a word is
   * drawn once, whole, and never changes width; a word still held when the
   * message settles is drawn then, faded in like one more chunk.
   */
  const drawn = $derived(
    written(streaming ? source.slice(0, source.search(/\S*$/u)) : source)
  );

  /**
   * Where a block can end: after a blank line outside fenced code (core
   * markdown-code.ts), where the next line starts one. Cutting the text
   * there leaves whole blocks, so each prefix renders as the finished
   * message's first blocks do.
   */
  function blockEnds(text: string): number[] {
    const ends: number[] = [];
    const fenced = fencedLines(text);
    let blank = false;
    let offset = 0;
    for (const [at, line] of text.split("\n").entries()) {
      if (blank && line.trim() !== "" && offset > 0) {
        ends.push(offset);
      }
      blank = !fenced[at] && line.trim() === "";
      offset += line.length + 1;
    }
    return ends;
  }

  /**
   * How much of a settled message is drawn. Mounted by a step of something
   * drawn in steps (`draw`), a message draws its first block and then one
   * more per step: Words renders a long reply's HTML in a fraction of a
   * millisecond, but the browser still styles and lays out every block it
   * adds (a page of markdown was 15ms of layout in WebKit), too much for one
   * frame. Anywhere else it is drawn whole.
   */
  const ends = $derived(blockEnds(source));
  /** Whether it draws in steps: settled, and mounted by a step. */
  const steps = untrack(() => !streaming && stepping());
  /** How far it is drawn: a new source starts again from its first block. */
  let upto = $derived(
    steps ? (ends[0] ?? source.length) : Number.POSITIVE_INFINITY
  );
  const content = $derived(
    upto >= source.length ? drawn : written(source.slice(0, upto))
  );
  $effect(() => {
    // Read so a new source steps in again.
    const blocks = ends;
    if (untrack(() => upto >= source.length)) {
      return;
    }
    return draw({
      step: () => {
        const next = blocks.find((end) => end > upto);
        upto = next ?? source.length;
        return upto < source.length;
      },
    });
  });

  /**
   * Whether this message fades what it adds: one that mounted streaming,
   * from then on, its settle included. One that mounted settled draws in
   * steps, and its steps never fade.
   */
  const streamed = untrack(() => streaming);

  /**
   * Each chunk's words fade in together: one short opacity fade per chunk
   * (--duration-fast, --ease-in-out: app.css), no stagger inside it, nothing
   * that moves.
   */
  const animated = $derived(
    streamed && fades && motionOk.current
      ? {
          // Read as the fade runs: the token is the page's.
          get duration() {
            return dur("--duration-fast");
          },
        }
      : false
  );

  /**
   * What a snippet draws (a reference's chip, a fence's well) stands in a
   * placeholder svelte-words writes `display: contents` in its own style,
   * which only an important class replaces. It keeps a box: Safari 26
   * answers no style query below a box whose parent has none, so a chip's
   * tile and a well's ground went at their first restyle
   * (scripts/lint/design/glass-in-box.mjs). Inline in its line, or for a
   * fence a block with no room of its own.
   */
  const PLACEHOLDERS =
    "[&_[data-words-snippet]:not([data-words-snippet=code])]:inline! [&_[data-words-snippet=code]]:block! [&_[data-words-snippet=code]]:my-0!";
  const rootClass = $derived(
    cn(PROSE, PLACEHOLDERS, markdownVariants({ look }), className)
  );
  /** What Words is given to render with. */
  const options = () => ({
    components,
    controls: false,
    lineNumbers: false,
    plugins: { mermaid: mermaidFor(content) },
    urlTransform,
  });
</script>

<Markdown
  data-slot="md"
  class={rootClass}
  {animated}
  {code}
  {image}
  {inlineCode}
  {link}
  options={options()}
  source={content}
  {streaming}
  {when}
/>
