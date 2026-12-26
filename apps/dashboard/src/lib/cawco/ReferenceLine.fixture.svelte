<script lang="ts">
  import { SESSION, standInReferences } from "./fixtures/references";
  /**
   * Fixture for ReferenceChips.stories.ts: one line of a reply's markdown as
   * a conversation draws it (MessageBody), its `cawco:` links drawn by the
   * dashboard's own registry (references.ts) over product-shaped records,
   * the hub's answers the states file's (fixtures/references.ts).
   */
  import MessageBody from "./MessageBody.svelte";
  import { provideSessionHere } from "./session-here";

  let { source }: { source: string } = $props();

  standInReferences();
  provideSessionHere(() => SESSION);
</script>

<div class="p-inset" data-slot="transcript">
  <MessageBody at="reference-line" {source} />
</div>
