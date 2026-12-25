<script lang="ts">
  /**
   * A turn's words — plain running text at 74ch, no card, no bubble. Markdown
   * so a fenced block or a list reads as one, and the `.msg` frame carries the
   * mock's inline-code and measure.
   *
   * The type and rhythm rules (`[data-slot="msg"]` in app.css) reach into
   * the Markdown's own DOM on purpose. The markdown puts the `prose prose-sm
   * …` class (`#lib/components/ui/markdown/prose.js`) on its own root div,
   * whose size and leading are the body role's (typography.config.ts), and
   * whose rules stand in the utilities layer, over the kit's.
   */
  import { untrack } from "svelte";
  import Markdown from "#lib/cawco/Markdown.svelte";
  import { REPLY_FRAME } from "./transcript/reply-frame";

  let {
    source,
    streaming = false,
    fades = false,
    said = false,
    personSaid,
    at,
  }: {
    source: string;
    streaming?: boolean;
    /** Mounted streaming: each chunk's words fade in as they land. */
    fades?: boolean;
    /** The person's own words: a skill they name is its chip, and so is every session they mention. */
    said?: boolean;
    /** With `said`, what of these words they wrote, where CawCo wrote the rest (Markdown). */
    personSaid?: string[];
    /** The agent's reply these words are, in a transcript: its named `openui` fences are its blocks (markdown-blocks.ts). */
    at?: string;
  } = $props();

  /**
   * How its lines break, read once as it mounts: words mounted still
   * landing keep `stable` (no line moves as the next words come, nor when
   * the last one lands); words mounted settled (a past turn, a comment's
   * thread) break `pretty`, no word alone on a last line (the owner's
   * /better-typography pin on the board's transcript: "rings." stood alone).
   */
  const settled = untrack(() => !streaming);
</script>

<div
  data-slot="msg"
  data-wrap={settled ? "pretty" : undefined}
  class={[REPLY_FRAME, "type-body text-tx"]}
>
  <Markdown blocksAt={at} {fades} {personSaid} {said} {source} {streaming} />
</div>
