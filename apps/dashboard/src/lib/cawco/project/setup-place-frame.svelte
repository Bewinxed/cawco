<script lang="ts">
  /**
   * A project's board while Caw drafts it, with where its work runs asked
   * beside his questions (states files only): SetupBoard with the question's
   * form in its place, over a hub that answers as the story says.
   */
  import type { ComponentProps } from "svelte";
  import PlaceAsk from "./PlaceAsk.svelte";
  import SetupBoard from "./SetupBoard.svelte";

  let {
    ask,
    ...board
  }: ComponentProps<typeof SetupBoard> & {
    ask: ComponentProps<typeof PlaceAsk>;
  } = $props();
</script>

<SetupBoard {...board}>
  {#snippet place()}
    <PlaceAsk card {...ask} />
  {/snippet}
</SetupBoard>
