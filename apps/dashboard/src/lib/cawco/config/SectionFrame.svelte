<script lang="ts">
  import { detach } from "@cawco/core/detach";
  /**
   * The one section template: a recessed ground holding one raised body. The
   * header carries the title, the section's purpose in one line, and its
   * actions; an optional toolbar row, above the rows, holds the controls
   * that act on them. An error sits above whatever rows were last read.
   *
   * Loading stands the card at the height it settled at last time (cards),
   * with the section rows' captured skeleton in it (SkeletonOf,
   * `views-config-rows`), which hands its place to the rows as they land,
   * in the same place: the card does not move.
   */
  import { configureWords } from "@cawco/core/words/configure";
  import { waitWords } from "@cawco/core/words/waits";
  import { type Snippet, untrack } from "svelte";
  import * as Alert from "#lib/components/ui/alert/index.js";
  import { provideSeat } from "#lib/components/ui/button/index.js";
  import { elevatedVariants, rise } from "#lib/components/ui/elevated/index.js";
  import viewsConfigRowsBones from "#lib/components/ui/skeleton/bones/views-config-rows.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import { frameObserver } from "#lib/platform/frame-observer.js";
  import { morph } from "#lib/platform/motion/morph.svelte.js";
  import { page } from "$app/state";
  import { connectionStore } from "../hub/socket.svelte";

  import RowFault from "../RowFault.svelte";
  import { refusals } from "../refusals.svelte";
  import { rememberCard } from "./cards";
  import { hubDown } from "./hub.svelte";
  import type { ConfigSection } from "./sections";
  import { configStore } from "./store.svelte";
  import { unrestoredOn } from "./unrestored.svelte";

  let {
    section,
    ready = true,
    problem = null,
    actions,
    toolbar,
    children,
    settling = false,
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
    /** Receives why writes are blocked, or null: the primary is disabled on it
        and says it as its title; and the look the section's prominent action
        takes: the primary, or the neutral while a panel's empty under it
        holds the primary (ui/button primary-seat). */
    actions?: Snippet<[string | null, "primary" | "neutral"]>;
    toolbar?: Snippet;
    children: Snippet;
    /** Rows are read, and more are still arriving (each machine's, say). */
    settling?: boolean;
  } = $props();

  /** The card's step on the surface ladder: one panel above the page. */
  const level = rise("panel");
  const down = $derived(hubDown());
  /** The section's one primary: its head's prominent action, or its empty's way on while that stands. */
  const seat = provideSeat();
  /**
   * The card holds the height it settled at last time from the moment the
   * page loads until its rows have stopped arriving (a section can read in
   * two steps: its own rows, then each machine's), so the card does not dip
   * to a half-built size and grow back. A page whose rows are already there
   * holds nothing.
   */
  let holding = $state(untrack(() => !ready));
  const card = $derived(
    holding && !problem ? (page.data.cards?.[page.url.pathname] ?? null) : null
  );
  /** Attachment on the arrived rows, once nothing more is on its way: lets go once they keep still for 300ms. */
  const settleThen = (node: HTMLElement) => {
    const release = () => {
      holding = false;
    };
    let timer = setTimeout(release, 300);
    const sizes = frameObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(release, 300);
    });
    sizes.observe(node);
    return () => {
      clearTimeout(timer);
      sizes.disconnect();
    };
  };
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
  /** This section's skeleton slot: its path, the shape its rows last landed in kept under it. */
  const rowsSlot = $derived(
    `views:config-rows:${page.url.pathname.replace(/[^\w:./-]/gu, "-")}`
  );
  /** Rows read, nothing wrong, the hub up: the size worth keeping. */
  const settled = $derived(
    ready && !problem && connectionStore.hub === "connected"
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
  class="flex min-h-0 min-w-0 flex-auto flex-col overflow-y-auto bg-bg-2 px-space-4 py-space-2"
>
  <div
    data-slot="body"
    class={elevatedVariants({
      look: "panel",
      class:
        "flex max-w-245 min-h-(--card-h) shrink-0 grow basis-auto flex-col gap-space-6 p-space-6",
    })}
    data-level={level}
    style:--card-h={card === null ? undefined : `${card}px`}
    {@attach morph()}
    {@attach settled ? rememberCard(page.url.pathname) : undefined}
  >
    <!-- No head of its own (DESIGN.md, Layout: "A page has no head under
         the bar"; The Title Bars Follow Liquid Glass Rule): the
         rail names the section on a desk and the phone's bar names it beside
         Back, so the page opens on its purpose, a line of content, with the
         actions on the rows beside it; the line wraps first, and only
         actions wider than its 9rem leave go under it. -->
    <div
      data-slot="lead"
      class="flex flex-wrap items-center justify-between gap-space-3"
    >
      <div class="flex min-w-36 grow basis-0 flex-col gap-space-1">
        {#if section.purpose}
          <p class="flex flex-wrap items-center gap-space-2 text-pretty">
            {section.purpose}
          </p>
        {/if}
      </div>
      {#if actions}
        <div
          data-slot="actions"
          class="flex flex-wrap items-center gap-space-2"
        >
          {@render actions(down, seat.look)}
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
        <div
          data-slot="slot"
          class="flex min-w-0 flex-col gap-space-4"
          {@attach holding && !settling ? settleThen : undefined}
        >
          {#if toolbar}
            <div class="flex flex-wrap items-center gap-space-2">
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
