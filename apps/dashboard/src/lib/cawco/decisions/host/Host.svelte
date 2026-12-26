<!--
  The decision page's host: its program drawn with the decision library on
  the one OpenUI renderer (the dashboard's OpenUiRenderer.svelte). A
  revision (artifact_update's statements) reaches the overlay as the doc's
  new page hash; the overlay hands it here as `cawco:revision`, and this
  draws the new program in place, never swapping the page's DOM, then says
  `cawco:hmr` with the program's hash, so the overlay re-reads its pins and
  marks every option again from the stored picks. A piece it shows moved to
  another version (hub artifacts service `versionMoved`) comes the same way:
  its program is the same, so only that piece's media is taken again.

  A page whose program is an agent's block kept as an artifact (its root a
  Column, core inline-blocks.ts `programLibraryOf`, tsk-330) is drawn with
  the block library in the page's own scroller and column, as a decision
  page lays its cards: no title of its own (the panel's head names it), no
  Send, nothing to pick.
-->
<script lang="ts">
  import { programLibraryOf } from "@cawco/core/inline-blocks";
  import { onMount, tick } from "svelte";
  import { fileAt } from "#lib/platform/hub-file.js";
  import {
    describeShots,
    loadPhotoSwipe,
    slideOf,
  } from "../../lightbox/photoswipe";
  import { watchOpeners } from "../../openers.js";
  import { provideBlockMedia } from "../../views/openui/block-media";
  import OpenUiRenderer from "../../views/openui/OpenUiRenderer.svelte";
  import { decisionCardOf } from "./card-fault";
  import { DECISION_LIBRARY, HOST_BLOCK_LIBRARY } from "./library.js";
  import {
    bridge,
    overlayTag,
    programIn,
    served,
    takeServed,
  } from "./page.svelte.js";
  import { stillCaw } from "./StillCaw.svelte";

  let program = $state(programIn(document));
  // A kept block's pictures, clips and sounds are the files the hub copied
  // beside the page; its pictures open full size in the house's PhotoSwipe,
  // each its caption under it.
  provideBlockMedia({
    src: (file) => {
      const href = served.files[file];
      return href ? fileAt(href) : null;
    },
    open: async (shots, index) => {
      const photoSwipe = await loadPhotoSwipe();
      const opened = photoSwipe({
        dataSource: shots.map(slideOf),
        index,
        imageClickAction: "close",
        tapAction: "close",
      });
      describeShots(opened, shots);
      opened.init();
    },
    still: false,
  });
  const block = $derived(programLibraryOf(program) === "block");
  const SERVED_HASH = /data-page-hash="([0-9a-f]{64})"/u;

  /** Tells the overlay the page drew `hash`'s program. */
  const drawn = async (hash: string) => {
    await tick();
    dispatchEvent(new CustomEvent("cawco:hmr", { detail: { pageHash: hash } }));
  };

  // Its host wakes the stage of what the person comes to here, before they open it.
  onMount(() => watchOpeners(document, (id) => bridge()?.near(id)));

  let asked = 0;
  /** The page as it is served now; null when it was asked again meanwhile. */
  const servedNow = async (): Promise<string | null> => {
    asked += 1;
    const mine = asked;
    const response = await fetch(location.pathname, { cache: "no-store" });
    if (!response.ok) {
      throw new Error(`The revision did not load (${response.status}).`);
    }
    const html = await response.text();
    return mine === asked ? html : null;
  };
  const read = (html: string) =>
    new DOMParser().parseFromString(html, "text/html");

  /** How often a piece no preview port was free for is asked for again, ms: as a frame that waits for one is (preview/page-source.ts `untilOpen`). */
  const PORT_ASKS_MS = 3000;
  /** A piece waits for a preview port. */
  const waiting = $derived(
    Object.values(served.media).some((piece) => piece?.unopened)
  );
  // It opens by itself once one is free: its media alone taken again, the cards as they stand.
  $effect(() => {
    if (!waiting) {
      return;
    }
    const again = setInterval(async () => {
      if (document.visibilityState !== "visible") {
        return;
      }
      try {
        const html = await servedNow();
        if (html !== null) {
          takeServed(read(html));
        }
      } catch (error) {
        console.error("[decision-page]", error);
      }
    }, PORT_ASKS_MS);
    return () => clearInterval(again);
  });

  onMount(() => {
    drawn(overlayTag().hash);
    const revised = async (event: Event) => {
      event.preventDefault();
      try {
        const html = await servedNow();
        if (html === null) {
          return;
        }
        const doc = read(html);
        takeServed(doc);
        program = programIn(doc);
        await drawn(html.match(SERVED_HASH)?.[1] ?? "");
      } catch (error) {
        console.error("[decision-page]", error);
      }
    };
    addEventListener("cawco:revision", revised);
    return () => removeEventListener("cawco:revision", revised);
  });
</script>

<!-- A part that throws stands as its fault face in its place: a Decision
     as its card, its question named, anything else as a line; the page's
     other cards and Send go on working. The page's ground is a step down
     and its cards stand raised on it (DESIGN.md, The Frame Recesses Rule). -->
{#if block}
  <main
    class="decision-page-insets ground-below grid h-dvh min-w-0 pb-page-inset-bottom"
    data-slot="block-page"
  >
    <div
      class="kit-edge-fade-block min-h-0 overflow-y-auto pt-page-inset-top fold-room-page-inset-foot scroll-pb-page-inset-foot scrollbar-gutter-stable max-phone:no-scrollbar in-data-cawco-bare-scroll:no-scrollbar"
      data-slot="page-scroll"
    >
      <div
        class="mx-auto flex w-full min-w-0 max-w-column-w flex-col overflow-clip px-page-in pt-page-in fold-room-page-in @container"
        data-block-gallery
        data-slot="page-column"
      >
        <OpenUiRenderer
          caw={stillCaw}
          class="min-w-0"
          library={HOST_BLOCK_LIBRARY}
          label={`kept block "${document.title}" (${location.pathname})`}
          response={program}
        />
      </div>
    </div>
  </main>
{:else}
  <OpenUiRenderer
    cardOf={decisionCardOf}
    caw={stillCaw}
    library={DECISION_LIBRARY}
    label={`decision page "${document.title}" (${location.pathname})`}
    response={program}
  />
{/if}
