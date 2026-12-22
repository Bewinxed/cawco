<!-- An artifact in a tab of its own: the artifact panel's pane, its head and
     its tools (the screen sizes, Reload, the modes, Tune, the comments and
     their pins), filling the tab. The panel's Open in new tab opens it. It
     is the same component the panel draws, joined to the same document, so
     a comment here is a comment there. It shows its own artifact whatever
     the session's panel shows, and opening it moves no panel.

     It loads the pane and what the pane reads, and nothing of the app
     around it: no shell, no fleet socket, no store. The pane reads its
     artifact, its session and the machines off the artifact's own socket
     (artifact-session.svelte.ts), its page through the address and ticket
     the hub names, and its comments on its doc's socket, as the panel
     does. What only the app holds is not here: Close (nothing stands
     beside it), Open in new tab (it is that tab), Undock (no composer
     takes a canvas back), the questions an agent's replies carry (its
     reply box answers them in words), and the faces of a page's links,
     which a press opens from the dashboard. A browser's stream reaches only
     its session's panel, so a browser opens there.

     scripts/preview-tab-check.ts holds the route to that: none of the
     app's stores, its socket or its shell is in what it loads. -->
<script lang="ts">
  import { resolveSessionTitle } from "@cawco/core/title";
  import { UNSENT_ASKED } from "@cawco/core/unsent-words";
  import { previewWords } from "@cawco/core/words/preview";
  import { sideWords } from "@cawco/core/words/side";
  import { waitWords } from "@cawco/core/words/waits";
  import { onDestroy, onMount, untrack } from "svelte";
  import CanvasStages from "#lib/cawco/canvas/CanvasStages.svelte";
  import Overlays from "#lib/cawco/Overlays.svelte";
  import { ArtifactSession } from "#lib/cawco/preview/artifact-session.svelte.js";
  import PreviewPane from "#lib/cawco/preview/PreviewPane.svelte";
  import { setPaneFleet } from "#lib/cawco/preview/pane-fleet.js";
  import { previewTabHref } from "#lib/cawco/preview/tab-href.js";
  import {
    startHandedOver,
    startUnsentMove,
  } from "#lib/cawco/preview/unsent-start.js";
  import { startTabs } from "#lib/cawco/tabs.js";
  import { EmptyState } from "#lib/components/ui/empty/index.js";
  import tabBones from "#lib/components/ui/skeleton/bones/files-preview-tab.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import { reveal } from "#lib/platform/arrives.js";
  import { browser } from "$app/env";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";

  // This tab says it is open, so the words half-written in it stay its own
  // (tabs.ts): before the pane reads any.
  if (browser) {
    onDestroy(startTabs());
  }

  const id = $derived(page.params.id ?? "");

  // What pages kept unsent before an update, moved here once
  // (preview/unsent-words.ts); a page's own tab that kept some brings them.
  onMount(startUnsentMove);
  onMount(() => {
    if (page.url.searchParams.has(UNSENT_ASKED)) {
      startHandedOver(id);
    }
  });

  /**
   * The one session the tab follows, the pane's store: the pane reads it,
   * never the fleet's. Its socket opens by the artifact alone as the tab
   * starts, and its first frame names the session.
   */
  const session = new ArtifactSession({
    composers: false,
    links: {
      // An artifact one of the page's pieces shows opens in this tab, as
      // a chip of it moves the panel to it.
      openArtifact: async (artifactId) => {
        await goto(previewTabHref(artifactId));
        return null;
      },
      follow: () => Promise.resolve(previewWords.tabLinkElsewhere),
    },
  });
  setPaneFleet(session);

  $effect(() => {
    const wanted = id;
    untrack(() => session.follow(wanted));
    return () => session.end();
  });

  /** The session the hub's first frame named; null until then. */
  const instanceId = $derived(session.instanceId);
  /** The tab's artifact as the hub last said: undefined until its first frame, while the card waits as its bones. */
  const preview = $derived(
    instanceId ? session.preview(instanceId) : undefined
  );
  const owner = $derived(instanceId ? session.session(instanceId) : undefined);
  /** The session by its title, for the way to it; the unnamed words while it isn't known. */
  const ownerName = $derived(
    owner
      ? resolveSessionTitle({
          title: owner.title,
          cwd: owner.cwd,
          id: owner.id,
        })
      : previewWords.unnamed.session.mid
  );
</script>

<svelte:head
  ><title>{preview?.artifact.title || sideWords.preview}</title></svelte:head
>

<!-- The lightbox a thread's picture opens into (Overlays), round the card,
     and the stage a canvas stands on over the pane's slot. -->
<Overlays>
  <!-- The panel's card at the tab's whole width and height, on the page's
       ground, with the gap the card keeps from its column beside a
       conversation. -->
  <div
    data-slot="preview-tab"
    class="flex h-dvh flex-col overflow-hidden fold-flat p-items"
  >
    {#if session.refused}
      <div class="flex min-h-0 flex-1 flex-col" in:reveal>
        <EmptyState
          kind="failed"
          line={session.refused}
          primary={{ href: "/session", label: previewWords.tabBack }}
          scene="artifact-failed"
          title={previewWords.tabNotOpened}
        />
      </div>
    {:else if instanceId && preview?.artifact.kind === "browser"}
      <div class="flex min-h-0 flex-1 flex-col" in:reveal>
        <EmptyState
          kind="failed"
          line={previewWords.tabBrowserLine}
          primary={{
            href: session.sessionHref(instanceId),
            label: previewWords.openSession(ownerName),
          }}
          scene="artifact-failed"
          title={previewWords.tabBrowserTitle}
        />
      </div>
    {:else}
      <SkeletonOf
        label={waitWords.artifact}
        bones={tabBones}
        class="flex-1"
        column
        fill
        loading={!(instanceId && preview?.state === "open")}
        place="files:preview-tab"
      >
        {#if instanceId}
          <PreviewPane {instanceId} tab />
        {/if}
      </SkeletonOf>
    {/if}
  </div>
</Overlays>
<CanvasStages />
