<script lang="ts">
  /**
   * A view Caw wrote (`views/<name>.oui`, OpenUI Lang over CawCo's library,
   * PRD §5.2), drawn by the OpenUI binding with the dashboard's components.
   * Its data comes only from its Query() tools, each the hub's route for it
   * (`POST /api/projects/:id/view-tools/<tool>`) with the page's own session:
   * the tool provider is exactly the view tools, nothing else. A component
   * the library does not have is left out and named over the view; a file
   * that doesn't read and a tool that fails say so; anything that throws
   * stays inside this frame.
   */
  import { type ProjectView, VIEW_TOOLS } from "@cawco/core/views";
  import { waitWords } from "@cawco/core/words/waits";
  import type { OpenUIError } from "@openuidev/lang-core";
  import { viewTool } from "#lib/cawco/views-api.js";
  import { Alert, AlertDescription } from "#lib/components/ui/alert/index.js";
  import viewsFrameBones from "#lib/components/ui/skeleton/bones/views-frame.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import { animatedCaw } from "../home/FaultCaw.svelte";
  import RegionBoundary from "../RegionBoundary.svelte";
  import { setViewContext } from "./openui/context";
  import { VIEW_LIBRARY } from "./openui/library";
  import OpenUiRenderer, {
    type OpenUIToolProvider,
  } from "./openui/OpenUiRenderer.svelte";

  let {
    view,
    projectId,
    hrefOf,
    onopen,
  }: {
    view: ProjectView;
    projectId: string;
    hrefOf: (id: string) => string;
    onopen: (id: string) => void;
  } = $props();

  setViewContext({
    hrefOf: (id) => hrefOf(id),
    onopen: (id) => onopen(id),
  });

  /** The view tools, each its hub route, for this project. */
  const tools: OpenUIToolProvider = Object.fromEntries(
    VIEW_TOOLS.map((tool) => [
      tool,
      (args: Record<string, unknown>) => viewTool(projectId, tool, args),
    ])
  );

  /** Tools that failed, by name, with the hub's sentence. */
  let failing = $state<OpenUIError[]>([]);
  function reported(errors: OpenUIError[]) {
    failing = errors.filter((each) => each.source === "query");
  }

  const dropped = $derived(view.dropped.join(", "));
  /** A Query of the view has not answered once yet. */
  let waiting = $state(true);
</script>

<div data-slot="view-frame" class="flex min-w-0 flex-col gap-items">
  {#if view.dropped.length > 0}
    <Alert data-view-dropped={dropped} variant="warning">
      <AlertDescription
        >This view uses {dropped}, which CawCo's views do not have, so
        {view.dropped.length > 1 ? "they are" : "it is"}
        left out.</AlertDescription
      >
    </Alert>
  {/if}
  {#each failing as failure (failure.statementId ?? failure.message)}
    <Alert data-view-tool-failed={failure.toolName} variant="warning">
      <AlertDescription
        >The view's {failure.toolName ?? "data"} could not be read:
        {failure.message}</AlertDescription
      >
    </Alert>
  {/each}
  {#if view.unread}
    <Alert data-view-unread variant="warning">
      <AlertDescription>{view.unread}</AlertDescription>
    </Alert>
  {:else}
    <!-- A view that throws as it is drawn stands as its fault face here; its
       error is the view's, never the route's (RegionBoundary). -->
    <RegionBoundary part="view">
      <!-- Until each Query has answered once, the view's frame stands as its
         skeleton over the program, which stays mounted under it to run
         them: its defaults (a count of 0) are never shown as the
         project's data. -->
      <div class="data-waiting:h-40" data-waiting={waiting || undefined}>
        <SkeletonOf
          label={waitWords.view}
          bones={viewsFrameBones}
          fill
          loading={waiting}
          mounted
          place="views:program"
        >
          <OpenUiRenderer
            caw={animatedCaw}
            class="min-w-0"
            label={`view "${view.name}"`}
            library={VIEW_LIBRARY}
            onError={reported}
            response={view.source}
            toolProvider={tools}
            bind:waiting
          />
        </SkeletonOf>
      </div>
    </RegionBoundary>
  {/if}
</div>
