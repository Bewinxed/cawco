<script lang="ts">
  /**
   * One custom view of a project and nothing around it (PRD §5.2): what the
   * app shows in a web view, since OpenUI has no Swift renderer. The root
   * layout draws this route without the app's shell. The kept view of that
   * name, else the draft; a task in it opens the project's page on it, or in
   * the app, the app's own task sheet.
   */
  import type { ProjectView } from "@cawco/core/views";
  import { provideMarkdownFleet } from "#lib/cawco/markdown-fleet.js";
  import { liveMarkdown } from "#lib/cawco/markdown-live.js";
  import { stageLabel } from "#lib/cawco/project-tasks.js";
  import ViewOpenUi from "#lib/cawco/views/ViewOpenUi.svelte";
  import { viewsOf } from "#lib/cawco/views-api.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import { EmptyState } from "#lib/components/ui/empty/index.js";
  import viewsFrameBones from "#lib/components/ui/skeleton/bones/views-frame.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import { failureWords } from "#lib/platform/hub-read.js";
  import { reveal } from "#lib/platform/motion/curves.svelte.js";
  import { browser } from "$app/env";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";

  // The view's markdown draws its references and skill chips from the live
  // store, as the app's does (markdown-fleet.ts).
  provideMarkdownFleet(() => liveMarkdown);

  const projectId = $derived(page.params.id ?? "");
  const name = $derived(page.params.name ?? "");

  let view = $state<ProjectView | null>(null);
  let problem = $state<string | null>(null);
  /** The project has no view of that name: Caw is the one who makes one. */
  let missing = $state(false);
  /** The read the page waits on; an older one that answers late is let go. */
  let latest = 0;

  /** Reads the project's views for `wanted`: on arrival, and on each Retry. */
  function read(id: string, wanted: string) {
    latest += 1;
    const mine = latest;
    view = null;
    problem = null;
    missing = false;
    viewsOf(id)
      .then((views) => {
        if (mine !== latest) {
          return;
        }
        const found =
          views.find((each) => each.name === wanted && !each.draft) ??
          views.find((each) => each.name === wanted);
        if (found) {
          view = found;
        } else {
          problem = `The project has no view called ${wanted}.`;
          missing = true;
        }
      })
      .catch((error: unknown) => {
        if (mine === latest) {
          problem = failureWords(error);
        }
      });
  }

  $effect(() => {
    read(projectId, name);
  });

  /**
   * The Empty Starts Work Rule: a view that isn't there is Caw's to make, so
   * the action opens the project's page with these words in his composer,
   * unsent (`?ask=`); a read that failed is read again.
   */
  const askHref = $derived(
    `/project/${encodeURIComponent(projectId)}?ask=${encodeURIComponent(
      `Make a view called ${stageLabel(name)} for this project.`
    )}`
  );

  const hrefOf = (task: string) =>
    `/project/${encodeURIComponent(projectId)}?task=${encodeURIComponent(task)}`;

  /**
   * The app's web view hears the page here (ProjectViewPane.swift): a task
   * opens the app's own sheet over the project, as a card in its board does.
   * A browser has no such host and opens the project's page on the task.
   */
  const appHost = browser ? window.webkit?.messageHandlers?.cawco : undefined;
  const open = (task: string) => {
    if (appHost) {
      appHost.postMessage({ type: "cawco:open-task", task });
    } else {
      goto(hrefOf(task));
    }
  };
</script>

<!-- Named as the project page's tab names it. -->
<svelte:head><title>{stageLabel(name)} · CawCo</title></svelte:head>

<!-- The page's inset (DESIGN.md, Layout): 25px on the start and 21px on the
     end, as the project page and Usage stand; under the desk line 18px a
     side, as theirs do. Never inside a notch's safe area. -->
<main
  class="min-h-dvh bg-bg-2 pt-space-6 pr-(--pad-right) pb-(--pad-bottom) pl-(--pad-left) max-desk:pr-(--pad-right-narrow) max-desk:pl-(--pad-left-narrow)"
  data-safe-bottom
  data-view-alone={name}
  style:--pad-bottom="max(var(--spacing-space-6), var(--safe-bottom))"
  style:--pad-left="max(var(--spacing-space-6), env(safe-area-inset-left))"
  style:--pad-left-narrow={"max(var(--spacing-space-4), env(safe-area-inset-left))"}
  style:--pad-right="max(var(--spacing-space-6), env(safe-area-inset-right))"
  style:--pad-right-narrow={"max(var(--spacing-space-4), env(safe-area-inset-right))"}
>
  {#if problem}
    <div in:reveal>
      {#if missing}
        <EmptyState
          kind="failed"
          line={problem}
          scene="view-failed"
          title="This view didn't open"
        >
          {#snippet action()}
            <Button
              href={askHref}
              label="Ask Caw for this view"
              variant="outline"
            />
          {/snippet}
        </EmptyState>
      {:else}
        <EmptyState
          kind="failed"
          line={problem}
          retry={() => read(projectId, name)}
          scene="view-failed"
          title="This view didn't open"
        />
      {/if}
    </div>
  {:else}
    <!-- Until the views are read, the view's frame stands as its skeleton. -->
    <div class="data-waiting:h-64" data-waiting={!view || undefined}>
      <SkeletonOf
        bones={viewsFrameBones}
        fill
        loading={!view}
        place="views:alone"
      >
        {#if view}
          <ViewOpenUi {hrefOf} onopen={open} {projectId} {view} />
        {/if}
      </SkeletonOf>
    </div>
  {/if}
</main>
