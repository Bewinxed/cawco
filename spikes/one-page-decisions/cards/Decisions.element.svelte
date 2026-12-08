<!--
  A decision page's cards as one custom element, `<cawco-decisions>`,
  compiled with Svelte's own `customElement` option (the build turns it on
  for `*.element.svelte` through vite-plugin-svelte's `dynamicCompileOptions`).
  It draws the program with today's host parts unchanged: the one OpenUI
  renderer and the decision library (Decision, Option, Well...), with one
  part swapped: a Preview is a `<slot>` named for its story, so the project's
  real component, a light-DOM child of this element, draws in the option's
  well. The cards stand in the element's shadow root on the house's sheet
  for a shadow root (hub page-css.ts `shadowSheet`, the dials' `dials.css`),
  adopted once and shared by every card on the page, so the project's CSS
  never restyles them; the project's component is styled by the project's
  CSS, being in the light DOM.
-->
<svelte:options
  customElement={{
    tag: "cawco-decisions",
    shadow: "open",
    props: { program: { type: "String" } },
  }}
/>

<script lang="ts">
  import { decisionCardOf } from "$lib/cawco/decisions/host/card-fault";
  import { DECISION_LIBRARY } from "$lib/cawco/decisions/host/library.js";
  import { stillCaw } from "$lib/cawco/decisions/host/StillCaw.svelte";
  import { darkOn } from "$lib/cawco/decisions/host/scheme.svelte.js";
  import OpenUiRenderer from "$lib/cawco/views/openui/OpenUiRenderer.svelte";
  import { TooltipProvider } from "$lib/components/ui/tooltip/index.js";
  import { DIALS_ROOT } from "../../../packages/core/src/dials-root";
  import StoryPreview from "./StoryPreview.svelte";
  import { adoptCardSheet } from "./sheet";

  let { program = "" }: { program?: string } = $props();

  const host = $host();
  if (host.shadowRoot) {
    adoptCardSheet(host.shadowRoot);
  }

  const library = DECISION_LIBRARY.extend({
    components: {
      override: [
        { ...DECISION_LIBRARY.components.Preview, component: StoryPreview },
      ],
    },
  });

  let root = $state<HTMLDivElement>();
  $effect(() => {
    if (root) {
      darkOn(root);
    }
  });
</script>

<div bind:this={root} {...{ [DIALS_ROOT]: "" }} style="display: contents">
  <TooltipProvider>
    <OpenUiRenderer
      cardOf={decisionCardOf}
      caw={stillCaw}
      label="decision page (one page)"
      {library}
      response={program}
    />
  </TooltipProvider>
</div>
