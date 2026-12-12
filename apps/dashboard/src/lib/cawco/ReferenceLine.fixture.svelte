<script lang="ts">
  import { standInReferences } from "./fixtures/references";
  /**
   * Fixture for ReferenceChips.stories.ts: one line of a reply's markdown as
   * a conversation draws it (MessageBody), its `cawco:` links drawn by the
   * dashboard's own registry (references.ts) over product-shaped records,
   * the hub's answers held in the page (fixtures/references.ts).
   */
  import MessageBody from "./MessageBody.svelte";

  let { source }: { source: string } = $props();

  standInReferences();
</script>

<div class="ps-space-4 pe-space-4 pt-space-4 pb-space-4" data-slot="transcript">
  <MessageBody at="reference-line" {source} />
</div>
