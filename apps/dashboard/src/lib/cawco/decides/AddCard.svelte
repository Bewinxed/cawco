<script lang="ts">
  /**
   * Add a member, the roster's last card: dashed until its settings stand
   * open from it, then edged in coral. With a new member's draft closed
   * before adding, it offers it back ("Resume Release checker"). The whole
   * card is the press that opens it.
   */
  import { decidesWords } from "@cawco/core/words/decides";
  import { Button } from "#lib/components/ui/button/index.js";
  import { IconTile } from "#lib/components/ui/icon-tile/index.js";
  import { IconPlus } from "#lib/icons.js";

  let {
    open,
    resume,
    card = $bindable(null),
    props,
  }: {
    /** Its settings stand open, hung from it. */
    open: boolean;
    /** A parked new member's name ("" for none yet); null with no draft parked. */
    resume: string | null;
    card?: HTMLElement | null;
    /** The popover trigger's props. */
    props: Record<string, unknown>;
  } = $props();
</script>

<!-- mark-line: the plus stands over its words, a column, not beside them -->
<Button
  look="add-card"
  {...props}
  aria-expanded={open}
  bind:ref={card}
  class="row-span-3 min-w-0"
  data-add-member
>
  <IconTile elevation="recess" icon={IconPlus} size="lg" tone="muted" />
  <span class="type-body font-medium text-tx wrap-anywhere">
    {resume === null ? decidesWords.addMember : decidesWords.resume(resume)}
  </span>
  <span class="max-w-measure type-meta text-tx-2 text-pretty">
    {decidesWords.addMemberNote}
  </span>
</Button>
