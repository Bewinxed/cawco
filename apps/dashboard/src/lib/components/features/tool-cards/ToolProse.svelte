<script lang="ts">
  /**
   * Markdown a tool carried — a memory document, a skill's arguments — at the
   * transcript's small scale. Settled text, so it renders static: no stream,
   * no word reveal. Its look is Typography's own modifiers (`prose-p:`,
   * `prose-ul:`, …) and the theme's `prose-*` variants on this element, which
   * reach the `.prose` root Markdown renders below it, set in the body's
   * size and leading as every markdown root is (typography.config.ts).
   */
  import Markdown from "#lib/cawco/Markdown.svelte";

  let {
    source,
    quiet = false,
  }: {
    source: string;
    /** In the second ink: words beside the row's own. */
    quiet?: boolean;
  } = $props();
</script>

<div
  data-slot="tprose"
  data-quiet={quiet || undefined}
  class="type-body text-tx data-quiet:text-tx-2 prose-close prose-root:font-normal prose-root:text-inherit prose-p:my-0 prose-ul:my-0 prose-ol:my-0 prose-blockquote:my-0 prose-ul:ps-inset prose-ol:ps-inset prose-li:my-0 prose-item:mt-inside prose-heading:type-label prose-heading:text-tx prose-block-heading:mt-groups"
>
  <Markdown {source} />
</div>
