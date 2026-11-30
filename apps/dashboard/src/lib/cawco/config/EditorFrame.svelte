<script lang="ts">
  /**
   * The one editor template: a scrolling raised body on the recess, and the
   * commit row under it. The header holds the name as a title input; the
   * sections below are divided by a line each.
   *
   * An editor whose parts arrive after it opens (`settling`: a document
   * editor still drawing, a history still read) stands at the height it
   * settled at last time (cards) with its sections' captured skeleton over
   * them (SkeletonOf, `views-editor-sections`), and shows them, all at once
   * and in place, when they are all in: nothing in it moves while it
   * assembles.
   *
   * Every editor's sections also stand veiled under the skeleton for the
   * frame after they mount: a textarea fits its text in that frame, and a
   * section drawn before it would move down once it has. The skeleton hands
   * its place to them as they show, in their final places.
   */
  import { configureWords } from "@cawco/core/words/configure";
  import { onMount, type Snippet, untrack } from "svelte";
  import { BarMore } from "#lib/components/ui/bar-glass/index.js";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.js";
  import { IconTile } from "#lib/components/ui/icon-tile/index.js";
  import viewsEditorSectionsBones from "#lib/components/ui/skeleton/bones/views-editor-sections.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import { IconTrash } from "#lib/icons.js";
  import {
    CURVE,
    dur,
    motionOk,
    revealHere,
  } from "#lib/platform/motion/curves.svelte.js";
  import { land } from "#lib/platform/motion/share.svelte.js";
  import { page } from "$app/state";
  import { connectionStore } from "../hub/socket.svelte";

  import { rememberCard } from "./cards";
  import EditorFooter, { type EditorQuestion } from "./EditorFooter.svelte";
  import { hubDown } from "./hub.svelte";
  import { SECTIONS } from "./sections";

  let {
    title,
    tile,
    header,
    children,
    onsubmit,
    oncancel,
    saving,
    saveLabel,
    canSave = true,
    deleteLabel,
    deleting = false,
    failed = false,
    ondelete,
    settling = false,
    result,
    question,
  }: {
    /** The document title. */
    title: string;
    /** What the header's tile holds in place of its section's glyph (a provider's mark), in the same tile. */
    tile?: Snippet;
    header: Snippet;
    children: Snippet;
    onsubmit: () => void;
    oncancel: () => void;
    saving: boolean;
    saveLabel: string;
    canSave?: boolean;
    deleteLabel?: string;
    deleting?: boolean;
    /** The save or delete that just ended failed: its button shows no check. */
    failed?: boolean;
    ondelete?: () => void;
    /** Parts of the editor are still arriving. */
    settling?: boolean;
    /** What the save reaches and where it landed, beside Save (EditorFooter). */
    result?: Snippet;
    /** The editor's own question (its delete's), drawn in its footer. */
    question?: EditorQuestion;
  } = $props();

  /** The fields have taken their size (autosize fits in the next frame). */
  let fitted = $state(false);
  onMount(() => {
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        fitted = true;
      });
    });
    return () => cancelAnimationFrame(frame);
  });
  const veiled = $derived(settling || !fitted);

  /** Held at the kept height from opening until the parts are in. */
  let holding = $state(untrack(() => settling));
  const card = $derived(
    holding ? (page.data.cards?.[page.url.pathname] ?? null) : null
  );
  let body = $state<HTMLElement | null>(null);
  // Let go once everything is in: any difference from the kept height is
  // tweened, not jumped.
  $effect(() => {
    if (settling || !holding || !body) {
      return;
    }
    const from = body.getBoundingClientRect().height;
    holding = false;
    const node = body;
    requestAnimationFrame(() => {
      const to = node.getBoundingClientRect().height;
      if (motionOk.current && Math.abs(to - from) > 0.5) {
        node.animate(
          [
            { height: `${from}px`, overflow: "hidden" },
            { height: `${to}px`, overflow: "hidden" },
          ],
          { duration: dur("--duration-base"), easing: CURVE.drawer }
        );
      }
    });
  });

  const down = $derived(hubDown());
  /** The section this editor belongs to: its tile heads the editor, the same tile its row carries in the list. */
  const section = $derived(
    SECTIONS.find((entry) => entry.slug === page.url.pathname.split("/")[2])
  );
  /** The skeleton's slot under this editor's section. */
  const sectionSlot = $derived(section?.slug ?? "none");
</script>

<svelte:head><title>{configureWords.documentTitle(title)}</title></svelte:head>

<form
  data-slot="editor"
  class="flex flex-auto flex-col min-w-0 min-h-0 bg-bg-2"
  onsubmit={(event) => {
    event.preventDefault();
    onsubmit();
  }}
>
  <!-- The page scrolls as a section's does (SectionFrame): one raised card
       on the recess, filling the page, so the card stands at the same
       height on a list and in its editor. The commit row is the card's own
       foot, held at the page's foot while the fields run on under it. -->
  <div
    class="flex flex-auto flex-col min-h-0 overflow-y-auto px-space-4 py-space-2"
  >
    <div
      data-slot="body"
      class="flex grow shrink-0 basis-auto flex-col gap-space-6 max-w-245 pt-space-6 px-space-6 rounded-lg bg-bg"
      bind:this={body}
      style:min-height={card === null ? undefined : `${card}px`}
      {@attach connectionStore.hub === "connected" && !settling
        ? rememberCard(page.url.pathname)
        : undefined}
    >
      <header data-slot="head" class="flex items-start gap-space-2">
        {#if tile}
          <IconTile
            class="mt-space-1"
            data-share="icon:{page.url.pathname}"
            data-slot="tile"
            {@attach land(() => `icon:${page.url.pathname}`)}
          >
            {@render tile()}
          </IconTile>
        {:else if section}
          <IconTile
            class="mt-space-1"
            data-share="icon:{page.url.pathname}"
            data-slot="tile"
            icon={section.icon}
            style="color: {section.hue}"
            {@attach land(() => `icon:${page.url.pathname}`)}
          />
        {/if}
        <div
          data-slot="lead"
          class="flex flex-auto flex-col gap-space-2 min-w-0"
        >
          {@render header()}
        </div>
        {#if ondelete && deleteLabel}
          <span class="hidden max-phone:inline-flex">
            <!-- More in a glass of its own, its menu hung from that glass as
                 one shape with it (BarMenu), as a head's menus hang. -->
            <BarMore label={configureWords.more}>
              <DropdownMenu.Item
                disabled={down !== null || deleting || saving}
                onSelect={ondelete}
                title={down ?? undefined}
                variant="destructive"
              >
                <IconTrash />
                <span>{deleteLabel}</span>
              </DropdownMenu.Item>
            </BarMore>
          </span>
        {/if}
      </header>
      <div
        data-fill={(veiled && card !== null) || undefined}
        data-is-fill={(veiled && card !== null) || undefined}
        class="grid min-w-0 data-is-fill:grow data-is-fill:shrink data-is-fill:basis-0 data-is-fill:min-h-0 data-is-fill:grid-rows-(--fill-rows)"
        style:--fill-rows="minmax(0, 1fr)"
      >
        <div
          data-slot="slot"
          class="col-start-1 row-start-1 flex flex-col gap-space-4 min-w-0 data-veiled:invisible data-veiled:opacity-0"
          data-veiled={veiled || undefined}
          {@attach (node) => {
            if (!veiled) {
              revealHere(node);
            }
          }}
        >
          {@render children()}
        </div>
        <!-- The sections' captured skeleton over them while they are
             veiled: it holds no content of its own, since the sections
             under it must be drawn for them to settle. -->
        <div
          aria-hidden="true"
          class="pointer-events-none col-start-1 row-start-1 min-w-0"
        >
          <SkeletonOf
            loading={veiled}
            bones={viewsEditorSectionsBones}
            place="views:editor-sections:{sectionSlot}"
          />
        </div>
      </div>
      <EditorFooter
        {canSave}
        {deleteLabel}
        {deleting}
        {down}
        {failed}
        {oncancel}
        {ondelete}
        {question}
        {result}
        {saveLabel}
        {saving}
      />
    </div>
  </div>
</form>
