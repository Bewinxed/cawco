<script lang="ts">
  /**
   * What an agent's update changed, where a person meets it
   * (ChangedChips.stories.ts): their message, the agent's words and the call
   * that made the update (ToolGroup), its chips under its row.
   */
  import { LadderRoot } from "#lib/components/ui/ladder-root/index.js";
  import { standInReferences } from "../fixtures/references";
  import MessageBody from "../MessageBody.svelte";
  import Turn from "../turn/Turn.svelte";
  import Well from "../turn/Well.svelte";
  import Who from "../turn/Who.svelte";
  import { UPDATES } from "./changed-chips-fixture";
  import ToolGroup from "./ToolGroup.svelte";

  let {
    update = "page",
    asked = "The headline undersells it, and nobody reads the known issues. Can I hold the release from here?",
    said = "The headline says it outright now, the known issues are out, and you can hold the release from the page.",
  }: {
    /** Which update the agent made. */
    update?: keyof typeof UPDATES;
    /** What the person asked. */
    asked?: string;
    /** What the agent says under its call. */
    said?: string;
  } = $props();

  standInReferences();
</script>

<LadderRoot>
  <div
    data-slot="transcript"
    class="tx-columns mx-auto w-full max-w-measure min-w-0 px-inset pt-items pb-inset"
  >
    <Turn you>
      <Who name="You" you />
      <Well>
        <div data-slot="words" class="flow-root">
          <MessageBody said source={asked} />
        </div>
      </Well>
    </Turn>
    <Turn>
      <Who name="Claude Code" />
      <ToolGroup messages={[UPDATES[update]]} />
      <MessageBody at="changed-said" source={said} />
    </Turn>
  </div>
</LadderRoot>
