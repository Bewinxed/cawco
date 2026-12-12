<script lang="ts">
  /**
   * Fixture for the design board: a conversation as the transcript draws it
   * (MessageRow's parts: Turn, Who, Well, MessageBody), on the transcript
   * pane's own ground. The agent's turns stand bare on the pane; the
   * reader's run of turns is one surface with a hairline between its
   * messages, and every `cawco:` link in either is the dashboard's inline
   * chip, read from records held in the page (fixtures/references.ts).
   */
  import { LadderRoot } from "#lib/components/ui/ladder-root/index.js";
  import { standInReferences } from "../fixtures/references";
  import MessageBody from "../MessageBody.svelte";
  import Turn from "../turn/Turn.svelte";
  import Well from "../turn/Well.svelte";
  import Who from "../turn/Who.svelte";

  let {
    turns,
  }: {
    /** The conversation, oldest first: whose turn it is and its words. */
    turns: { you: boolean; words: string }[];
  } = $props();

  standInReferences();

  const uid = $props.id();
  const shown = $derived(
    turns.map((turn, at) => ({
      ...turn,
      id: `${uid}-${at}`,
      timestamp: new Date(Date.UTC(2026, 10, 11, 14, at * 3)).toISOString(),
      grouped: at > 0 && turns[at - 1]?.you === turn.you,
      runsOn: turn.you && turns[at + 1]?.you === true,
    }))
  );
</script>

<LadderRoot>
  <div
    data-slot="transcript"
    class="tx-columns min-h-0 ps-space-6 pe-space-6 pt-space-2 pb-space-6 max-desk:ps-space-4 max-desk:pe-space-4"
  >
    {#each shown as turn (turn.id)}
      {#if turn.you}
        <Turn grouped={turn.grouped} runsOn={turn.runsOn} you>
          {#if !turn.grouped}
            <Who name="You" timestamp={turn.timestamp} you />
          {/if}
          <Well
            grouped={turn.grouped}
            headed={turn.grouped}
            runsOn={turn.runsOn}
          >
            <div data-slot="words" class="flow-root">
              {#if turn.grouped}
                <div data-slot="part-line" class="mb-space-2 flex justify-end">
                  <Who grouped name="You" timestamp={turn.timestamp} you />
                </div>
              {/if}
              <MessageBody said source={turn.words} />
            </div>
          </Well>
        </Turn>
      {:else}
        <Turn grouped={turn.grouped}>
          {#if !turn.grouped}
            <Who name="Claude" timestamp={turn.timestamp} />
          {/if}
          <MessageBody at={turn.id} source={turn.words} />
        </Turn>
      {/if}
    {/each}
  </div>
</LadderRoot>
