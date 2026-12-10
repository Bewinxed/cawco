<script lang="ts">
  /**
   * Home's grid of what needs him, on a desk and on a phone alike: every
   * thing waiting as its card (NeedCard), grouped by project, the groups in
   * the kit's lanes (Bento), each under the one before it in the shortest
   * lane. What stands beside them on a desk (`aside`: what is moving and
   * what came back) is a column of its own, an ask card wide.
   *
   * The heads stand on the grid's first row, over the columns they head
   * (`head` over the needs, `asideHead` over the aside), on one baseline,
   * so the first group and the aside's first row start together under them
   * (the owner's pin 1 on Home: "Needs you" stood a row over "Moving" and
   * pushed its column down).
   *
   * Each project's needs stand together as one item of the lanes, its name
   * heading them (the owner, 2026-12-07: "micro-bentos for each project that
   * groups all bentos related to it below it"), so a card never says its
   * project. The groups keep the needs' order: the project whose need waited
   * longest among stopped work leads (his pick, ask_08c3487e). A group of
   * one card is a lane wide; a group of more, or one holding a card that
   * shows pictures side by side, spans two lanes where there are two
   * (`data-wide`), its cards in lanes of their own: in one lane, each a
   * lane wide, a group's cards stood a column as tall as the screen beside
   * a lane left empty under it, since a wide group after it waits below
   * both lanes to keep the needs' order.
   */
  import type { ParkedDirection, ParkedPick } from "@cawco/core/parked";
  import type { Snippet } from "svelte";
  import { Bento } from "#lib/components/ui/bento/index.js";
  import { IconFolder } from "#lib/icons.js";
  import { markColour } from "../../mark";
  import CategoryHead from "./CategoryHead.svelte";
  import {
    projectHref,
    roomOf,
    type ShapeNeed,
    type ShapeProject,
    type ShapeVerdict,
  } from "./home-shape";
  import NeedCard from "./NeedCard.svelte";

  let {
    needs,
    drawing,
    onanswer,
    head,
    asideHead,
    aside,
  }: {
    needs: ShapeNeed[];
    drawing: Snippet<[ParkedPick, ParkedDirection]>;
    onanswer: (key: string, verdict: ShapeVerdict) => void;
    /** The needs' head, over their lanes; none where a control names the category (HomeTabs). */
    head?: Snippet;
    /** The aside's head, over its column, on the needs' head's baseline. */
    asideHead?: Snippet;
    /** The grid's quiet column, beside the needs. */
    aside?: Snippet;
  } = $props();

  /** The needs by project, each group where its first need stands in the needs' order. */
  const groups = $derived.by(() => {
    const byProject = new Map<
      string,
      { project: ShapeProject; needs: ShapeNeed[] }
    >();
    for (const need of needs) {
      const group = byProject.get(need.project.id);
      if (group) {
        group.needs.push(need);
      } else {
        byProject.set(need.project.id, {
          project: need.project,
          needs: [need],
        });
      }
    }
    return [...byProject.values()].map((group) => ({
      ...group,
      wide:
        group.needs.length > 1 ||
        group.needs.some((need) => roomOf(need) === 2),
    }));
  });
</script>

<div
  class={[
    "grid min-w-0 items-start gap-space-3",
    aside ? "grid-cols-fluid-card" : "grid-cols-1",
  ]}
>
  {#if head}
    <div class="min-w-0 self-baseline">{@render head()}</div>
  {/if}
  {#if asideHead}
    <div class="min-w-0 self-baseline">{@render asideHead()}</div>
  {/if}
  <Bento class="col-start-1">
    {#each groups as group (group.project.id)}
      <!-- A project's micro-bento: its name over its cards, which stand a
           step over the board (the owner, 2026-12-07). -->
      <section
        aria-labelledby="needs-{group.project.id}"
        class="flex min-w-0 flex-col gap-space-3"
        data-slot="project-needs"
        data-wide={group.wide || undefined}
      >
        <CategoryHead
          count={group.needs.length}
          href={projectHref(group.project)}
          id="needs-{group.project.id}"
          label={group.project.name}
        >
          {#snippet mark()}
            <IconFolder
              aria-hidden="true"
              class="size-icon-16 text-(--c)"
              style="--c: {markColour(group.project.hue)}"
            />
          {/snippet}
        </CategoryHead>
        <Bento>
          {#each group.needs as need (need.key)}
            <NeedCard
              {drawing}
              {need}
              onsettled={(verdict) => onanswer(need.key, verdict)}
            />
          {/each}
        </Bento>
      </section>
    {/each}
  </Bento>
  {#if aside}
    <div class="min-w-0">{@render aside()}</div>
  {/if}
</div>
