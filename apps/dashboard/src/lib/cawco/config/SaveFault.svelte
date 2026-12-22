<script lang="ts">
  import { bringIntoView } from "@cawco/core/bring-into-view";
  /**
   * Why a setting's pick didn't hold, under the options it was made in,
   * unfolding and brought into view once it has. Models › Images and
   * Helpers & step lists draw it.
   */
  import { Unfold } from "#lib/components/ui/collapsible/index.js";
  import { motionOk } from "#lib/platform/motion/curves.svelte.js";

  let { fault }: { fault: string | null } = $props();
</script>

{#if fault}
  <Unfold
    onintroend={(event) =>
      bringIntoView(event.currentTarget, {
        behavior: motionOk.current ? "smooth" : "auto",
      })}
    ><p class="m-0 type-meta text-pretty text-danger" role="alert">
      {fault}
    </p></Unfold
  >
{/if}
