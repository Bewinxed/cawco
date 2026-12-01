<script lang="ts">
  import { projectEndWords } from "@cawco/core/words/project-ends";
  /**
   * The Forgotten projects page as it stands under the bar: its title,
   * then the list (ForgottenProjects) on a raised card capped at the house's
   * section width, so its columns stay beside their names on a wide desk. The route (`/project/forgotten`) hands it the hub's list and
   * acts; its preview hands it the hub's records as they were read.
   */
  import type { ComponentProps } from "svelte";
  import {
    above,
    elevatedVariants,
  } from "#lib/components/ui/elevated/index.js";
  import ForgottenProjects from "./ForgottenProjects.svelte";

  let props: ComponentProps<typeof ForgottenProjects> = $props();

  /** Its step on the surface ladder (ui/elevated). */
  const panelLevel = above("panel");
</script>

<!-- The pages' one gutter (as Usage stands on it). -->
<div
  class="min-w-0 flex-auto overflow-y-auto pt-space-6 pr-space-6 pb-space-6 pl-space-6 max-desk:px-space-4 max-phone:px-space-4 max-phone:py-space-4"
>
  <div class="flex max-w-245 flex-col gap-space-4">
    <h1 class="m-0 type-title text-balance text-tx">
      {projectEndWords.forgottenTitle}
    </h1>
    <div
      data-level={panelLevel}
      class={elevatedVariants({
        look: "panel",
        class: "px-space-4 py-space-2",
      })}
    >
      <ForgottenProjects {...props} />
    </div>
  </div>
</div>
