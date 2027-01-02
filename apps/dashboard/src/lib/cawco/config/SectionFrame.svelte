<script lang="ts">
  import { detach } from "@cawco/core/detach";
  /**
   * The one section template: the section on the page's own ground, in no
   * box of its own (the owner, 2026-12-26, on the card it stood in: "no need
   * for the container to begin with"). The
   * header carries the title, the section's purpose in one line, and its
   * actions; an optional toolbar row, above the rows, holds the controls
   * that act on them. An error sits above whatever rows were last read.
   *
   * It fills the page from its first paint, loading or not, with the
   * section rows' captured skeleton in it while they load (SkeletonOf,
   * `views-config-rows`), which hands its place to the rows as they land,
   * in the same place.
   */
  import { configureWords } from "@cawco/core/words/configure";
  import { waitWords } from "@cawco/core/words/waits";
  import { type Snippet, untrack } from "svelte";
  import { edgePull } from "#lib/cawco/edge-pull.js";
  import * as Alert from "#lib/components/ui/alert/index.js";
  import {
    claimPrimary,
    type PrimaryClaim,
  } from "#lib/components/ui/button/index.js";
  import viewsConfigRowsBones from "#lib/components/ui/skeleton/bones/views-config-rows.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import { morph } from "#lib/platform/motion/morph.svelte.js";
  import { page } from "$app/state";
  import RowFault from "../RowFault.svelte";
  import { refusals } from "../refusals.svelte";
  import { hubDown } from "./hub.svelte";
  import type { ConfigSection } from "./sections";
  import { configStore } from "./store.svelte";
  import { unrestoredOn } from "./unrestored.svelte";

  let {
    section,
    ready = true,
    problem = null,
    actBelow = false,
    actions,
    toolbar,
    children,
  }: {
    /**
     * The section it frames (sections.ts): its label is the title, its
     * purpose the one line under it, absent or null where the rows say it.
     */
    section: Pick<ConfigSection, "label"> &
      Partial<Pick<ConfigSection, "purpose">>;
    /** False until the section's rows have been read once. */
    ready?: boolean;
    problem?: string | null;
    /**
     * The section's act stands under its head while true: its rows' empty,
     * a panel's scene whose way on holds the primary (DESIGN.md, Empty
     * states), or a form opened in its rows. Its head's action is the
     * neutral meanwhile.
     */
    actBelow?: boolean;
    /** Receives why writes are blocked, or null: the primary is disabled on it
        and says it as its title; and the section's claim on the primary for
        its prominent action, none while its act stands below (`actBelow`). */
    actions?: Snippet<[string | null, PrimaryClaim | undefined]>;
    toolbar?: Snippet;
    children: Snippet;
  } = $props();

  const down = $derived(hubDown());
  /** The section's one primary: its head's prominent action, or what stands below it while `actBelow`. */
  const claim = claimPrimary();
  const headPrimary = $derived(actBelow ? undefined : claim);
  /** The section this page is: `/config/<section>`, its list or an editor under it. */
  const sectionOf = (path: string) => `/config/${path.split("/")[2] ?? ""}`;
  const store = configStore();
  /**
   * This section's refused Undos (unrestored.svelte.ts), kept through a
   * reload. Try again after a reload reads the section's lists again, the
   * Configure store's and a page's own (`cawco:config-restored`).
   */
  const refusedUndos = $derived(
    unrestoredOn(sectionOf(page.url.pathname), () => {
      detach(store.loadAll(), "loadAll");
      window.dispatchEvent(new CustomEvent("cawco:config-restored"));
    })
  );
  // Leaving the section for another page is acting on what it said; a
  // reload is not, and keeps it. A teardown runs in the browser only: on
  // the server there is no leaving, and no page to read after the render.
  $effect(() => {
    const here = untrack(() => sectionOf(page.url.pathname));
    return () =>
      untrack(() => {
        if (sectionOf(page.url.pathname) === here) {
          return;
        }
        for (const said of unrestoredOn(here, () => undefined)) {
          refusals.delete(said.key);
        }
      });
  });
  /** This section's skeleton slot: its path. */
  const rowsSlot = $derived(
    `views:config-rows:${page.url.pathname.replace(/[^\w:./-]/gu, "-")}`
  );
</script>

<svelte:head
  ><title>{configureWords.documentTitle(section.label)}</title></svelte:head
>

{#snippet fault(text: string)}
  <Alert.Root variant="destructive">
    <Alert.Description>{text}</Alert.Description>
  </Alert.Root>
{/snippet}

<div
  class="flex min-h-0 min-w-0 flex-auto flex-col overflow-y-auto px-inset pt-items fold-room-items has-data-sticky-foot:scroll-pb-sticky-foot-room"
  {@attach edgePull}
>
  <div
    data-slot="body"
    class="flex max-w-245 shrink-0 grow basis-auto flex-col gap-groups py-groups"
    {@attach morph()}
  >
    <!-- No head of its own (DESIGN.md, Layout: "A page has no head under
         the bar"; The Title Bars Follow Liquid Glass Rule): the
         rail names the section on a desk and the phone's bar names it beside
         Back, so the page opens on its purpose, a line of content, with the
         actions on the rows beside it; the line wraps first, and only
         actions wider than its 9rem leave go under it. -->
    <div
      data-slot="lead"
      class="flex flex-wrap items-center justify-between gap-items"
    >
      <div class="flex min-w-36 grow basis-0 flex-col gap-inside">
        {#if section.purpose}
          <p class="flex flex-wrap items-center gap-items text-pretty">
            {section.purpose}
          </p>
        {/if}
      </div>
      {#if actions}
        <div data-slot="actions" class="flex flex-wrap items-center gap-items">
          {@render actions(down, headPrimary)}
        </div>
      {/if}
    </div>
    {#if !ready && problem}
      {@render fault(problem)}
    {:else}
      <!-- The toolbar acts on the rows, so it arrives with them. -->
      <SkeletonOf
        label={waitWords.section(section.label)}
        loading={!ready}
        bones={viewsConfigRowsBones}
        place={rowsSlot}
      >
        <div data-slot="slot" class="flex min-w-0 flex-col gap-groups">
          {#if toolbar}
            <div class="flex flex-wrap items-center gap-items">
              {@render toolbar()}
            </div>
          {/if}
          {#if problem}
            {@render fault(problem)}
          {/if}
          {#each refusedUndos as said (said.key)}
            <RowFault
              again={said.again}
              data-unrestored={said.key}
              reason={said.reason}
            />
          {/each}
          {@render children()}
        </div>
      </SkeletonOf>
    {/if}
  </div>
</div>
