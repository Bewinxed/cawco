<script lang="ts">
  /**
   * Fixture for the design board: the return's recap line at the foot of a
   * conversation, where the person meets it as they come back, on the
   * transcript's own columns.
   */
  import type { Message } from "../types";
  import ConversationFrame from "./conversation-frame.svelte";
  import SystemLine from "./SystemLine.svelte";

  let {
    message,
    open = false,
  }: {
    /** The recap's line, as the transcript builds it. */
    message: Message;
    /** Whether the line is open. */
    open?: boolean;
  } = $props();

  const turns = [
    {
      you: true,
      words:
        "Land the scroll fix tonight, I'm off until the morning. Hold anything that needs me.",
    },
    {
      you: false,
      words:
        "Will do. I handed the scroll fix to a delegate and will keep the rest of the plan moving while you're away.",
    },
  ];
</script>

<ConversationFrame {turns} />
<div
  class="tx-columns ps-space-6 pe-space-6 pb-space-6 max-desk:ps-space-4 max-desk:pe-space-4"
>
  <SystemLine disclosed={{ get: () => open, set: () => undefined }} {message} />
</div>
