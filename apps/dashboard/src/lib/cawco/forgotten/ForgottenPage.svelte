<script lang="ts">
  import { projectEndWords } from "@cawco/core/words/project-ends";
  /**
   * The Forgotten projects page as it stands under the bar: its title,
   * then the list (ForgottenProjects) on a raised card capped at the house's
   * section width, so its columns stay beside their names on a wide desk. The route (`/project/forgotten`) hands it the hub's list and
   * acts; its preview hands it the hub's records as they were read.
   */
  import type { ComponentProps } from "svelte";
  import { edgePull } from "#lib/cawco/edge-pull.js";
  import { elevatedVariants } from "#lib/components/ui/elevated/index.js";
  import ForgottenProjects from "./ForgottenProjects.svelte";

  let props: ComponentProps<typeof ForgottenProjects> = $props();
</script>

<!-- The pages' one gutter (as Usage stands on it). -->
<div
  class="min-w-0 flex-auto overflow-y-auto px-inset pt-inset fold-room-inset"
  {@attach edgePull}
>
  <div class="flex max-w-245 flex-col gap-groups">
    <h1 class="m-0 type-title text-balance text-tx">
      {projectEndWords.forgottenTitle}
    </h1>
    <div
      class={elevatedVariants({
        look: "panel",
        class: "px-inset py-items",
      })}
    >
      <ForgottenProjects {...props} />
    </div>
  </div>
</div>
