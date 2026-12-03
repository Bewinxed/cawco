<script lang="ts">
  import { bringIntoView } from "@cawco/core/bring-into-view";
  /**
   * The Configure rail: every section, grouped, with how many rows it holds
   * and how many of them are failing somewhere. As `list` it is the whole
   * screen under 900px — the same entries at a touch height.
   */
  import { configureWords as words } from "@cawco/core/words/configure";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import {
    above,
    elevatedVariants,
  } from "#lib/components/ui/elevated/index.js";
  import { highlight } from "#lib/components/ui/highlight/highlight.svelte.js";
  import { IconTile } from "#lib/components/ui/icon-tile/index.js";
  import MorphText from "#lib/components/ui/morph-text/morph-text.svelte";
  import {
    dur,
    easeOut,
    motionOk,
    popScale,
  } from "#lib/platform/motion/curves.svelte.js";
  import { cn } from "#lib/utils.js";
  import { badgeOf, countOf } from "./counts.svelte";
  import { unsavedIn } from "./drafts.svelte";
  import { type SectionSlug, shownGroups } from "./sections";
  import { configStore } from "./store.svelte";

  let {
    current,
    variant = "rail",
  }: { current?: SectionSlug; variant?: "rail" | "list" } = $props();

  const store = configStore();
  /** As a rail it is a panel on the page; as the whole screen, the page itself. */
  const level = above("panel");

  /**
   * One ghost follows the pointer down the rail and one pill sits under the
   * chosen section, gliding to the next when the section changes; a section
   * picked with the pointer turns the ghost under it into the pill
   * (components/ui/highlight). The rail sits outside Configure's keyed pane,
   * so it holds still while the section slides beside it.
   */

  /**
   * A section's fault badge pops in from the pop scale as it fades
   * (--duration-fast) and leaves the same way on the exit tier; its figure ticks
   * over through MorphText. With reduced motion, a fade.
   */
  /**
   * The chosen section stands whole in the rail: a rail shorter than its
   * sections scrolls the chosen row into view when the section changes, by
   * the least it takes (`bringIntoView`), never cut at the rail's foot.
   */
  function shown(rail: HTMLElement) {
    // Read so the attachment runs again when the section changes.
    if (!current) {
      return;
    }
    const row = rail.querySelector('[aria-current="page"]');
    if (row) {
      bringIntoView(row);
    }
  }

  function badge(
    _node: Element,
    _params?: undefined,
    { direction }: { direction?: "in" | "out" | "both" } = {}
  ) {
    const scale = popScale();
    return {
      duration: dur(
        direction === "out" ? "--duration-base" : "--duration-fast"
      ),
      easing: easeOut,
      css: (t: number) =>
        motionOk.current
          ? `opacity: ${t}; scale: ${scale + (1 - scale) * t}`
          : `opacity: ${t}`,
    };
  }
</script>

<nav
  data-slot="rail"
  aria-label={words.title}
  class={cn(
    "group/rail flex flex-col",
    variant === "rail" &&
      cn(elevatedVariants({ look: "panel" }), "w-58 flex-none overflow-y-auto"),
    "px-space-2 pt-0 pb-space-4 variant-list:pb-space-2"
  )}
  data-level={variant === "rail" ? level : undefined}
  data-variant={variant}
  {@attach highlight({
    rows: '[data-slot="row"]',
    selected: '[aria-current="page"]',
  })}
  {@attach shown}
>
  {#each shownGroups() as { group, sections } (group)}
    <div data-slot="group" class="flex flex-col">
      <h2
        data-slot="config-rail-label"
        class="pt-space-4 px-space-3 pb-space-2 type-label text-tx-2"
      >
        {group}
      </h2>
      <ul data-slot="list" class="flex flex-col">
        {#each sections as section (section.slug)}
          {@const count = countOf(store, section.slug)}
          {@const waiting = section.badge === "updates-waiting"}
          {@const faults = badgeOf(store, section)}
          <li>
            <a
              data-slot="row"
              aria-busy={section.counted && count === null ? "true" : undefined}
              aria-current={current === section.slug ? "page" : undefined}
              class="group/row mark-line relative flex items-center gap-space-3 h-row pl-space-2 pr-space-3 rounded-sm text-tx no-underline transition-control aria-current-page:text-accent group-variant-list/rail:h-control-lg focus-inset press-tint"
              href="/config/{section.slug}"
            >
              <IconTile
                data-slot="tile"
                icon={section.icon}
                style="color: {section.hue}"
              />
              <span
                data-slot="name"
                class="flex-auto min-w-0 overflow-clip text-ellipsis whitespace-nowrap type-label"
                >{section.label}</span
              >
              {#if unsavedIn(store, section.slug)}
                <span
                  class="flex-none size-space-2 rounded-pill bg-tx motion-safe:transition-[opacity] motion-safe:duration-(--duration-fast) motion-safe:ease-out motion-safe:starting:opacity-0"
                  data-box
                  title={words.unsaved}
                  ><span class="sr-only">{words.unsaved}</span></span
                >
              {/if}
              {#if faults > 0}
                <span class="flex flex-none" data-box transition:badge
                  ><Badge
                    data-slot="num"
                    size="tally"
                    title={waiting
                      ? words.badgeWaiting(faults)
                      : words.badgeFailing(faults)}
                    variant="attn-count"
                    ><MorphText steady text={String(faults)} />
                    <span class="sr-only">
                      {waiting
                        ? words.badgeWaitingSaid
                        : words.badgeFailingSaid}</span
                    ></Badge
                  ></span
                >
              {/if}
              {#if section.counted}
                <!-- A count stands only once it is read and above 0: until
                     the section is read the row claims nothing (DESIGN.md,
                     The Earned Count Rule; The Claim Of Nothing Rule). -->
                {#if count !== null && count > 0}
                  <span
                    data-slot="count"
                    class="flex-none min-w-ch-3 text-end type-meta num text-tx-2 group-aria-current-page/row:text-accent"
                    >{count}</span
                  >
                {/if}
              {/if}
            </a>
          </li>
        {/each}
      </ul>
    </div>
  {/each}
</nav>
