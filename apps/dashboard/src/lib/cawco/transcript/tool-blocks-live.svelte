<script lang="ts" module>
  import { seedToolBlocks } from "./tool-blocks-fixture";

  // The blocks' delegates and asks, once a page.
  seedToolBlocks();
</script>

<script lang="ts">
  /**
   * An orchestrator's blocks at the transcript's column, each the real
   * component on the pane's ground: its delegates' cards (Delegate), the
   * turn thinking under them (LiveRow), what its delegates told it (Peer),
   * and the calls it made (ToolGroup).
   */
  import { provideMarkdownFleet } from "#lib/cawco/markdown-fleet.js";
  import { liveMarkdown } from "#lib/cawco/markdown-live.js";
  import { LadderRoot } from "#lib/components/ui/ladder-root/index.js";
  import Delegate from "./Delegate.svelte";
  import LiveRow from "./LiveRow.svelte";
  import Peer from "./Peer.svelte";
  import ToolGroup from "./ToolGroup.svelte";
  import { DELEGATED, MESSAGED, PEERS } from "./tool-blocks-fixture";

  let {
    delegates = [],
    messages = [],
    peers = [],
    thinking = false,
  }: {
    delegates?: (keyof typeof DELEGATED)[];
    messages?: (keyof typeof MESSAGED)[];
    peers?: (keyof typeof PEERS)[];
    /** The orchestrator thinks on, under its newest call. */
    thinking?: boolean;
  } = $props();

  provideMarkdownFleet(() => liveMarkdown);
</script>

<LadderRoot>
  <div
    data-slot="transcript"
    class="tx-columns flex min-w-0 flex-col px-inset pb-inset"
  >
    {#each delegates as one (one)}
      <Delegate message={DELEGATED[one]} />
    {/each}
    {#each peers as one (one)}
      <Peer message={PEERS[one]} />
    {/each}
    {#if messages.length > 0}
      <ToolGroup messages={messages.map((one) => MESSAGED[one])} />
    {/if}
    {#if thinking}
      <LiveRow
        agentName="Claude Code"
        announce={false}
        row={{
          kind: "live",
          key: "live:1",
          grouped: false,
          text: "",
          thinking: null,
          thinkingLive: false,
          indicating: true,
        }}
      />
    {/if}
  </div>
</LadderRoot>
