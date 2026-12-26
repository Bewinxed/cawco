<script lang="ts">
  /**
   * A Configure page's commit row: the page's own foot, on its ground, held
   * at the window's foot (sticky) while what it commits runs on under it, with the house edge fade above it so that passes under it
   * (the update notice's footer, UpdateCard.svelte: "on the panel's surface with the
   * house edge fade above it"), at every width. Its page scrolls a field the
   * focus takes into view clear of it (the page's `scroll-pb-sticky-foot-room`
   * while it holds one, `data-sticky-foot`); a software keyboard makes room
   * for it as it does for the page (app.html `interactive-widget`).
   *
   * Its scroller is the page (SectionFrame's, EditorFrame's), padded
   * `items` at its foot: the row stands that far past the padding's edge,
   * on the scroller's own, and its ground runs on over what more a phone
   * keeps there, and an edge's width past the fields either side, so
   * nothing shows under it or beside it.
   */
  import type { Snippet } from "svelte";
  import { frameObserver } from "#lib/platform/frame-observer.js";

  let {
    children,
    onPadding = false,
    "data-slot": slot,
  }: {
    children: Snippet;
    /**
     * It ends a body that keeps its own foot padding (SectionFrame's): it
     * stands over that padding, so the body's foot is the row's own.
     */
    onPadding?: boolean;
    "data-slot"?: string;
  } = $props();

  /** An overflow that scrolls. */
  const SCROLLS = /(auto|scroll)/u;
  /** The nearest ancestor that scrolls up and down: the page. */
  const scrollerOf = (node: HTMLElement): HTMLElement | null => {
    let at = node.parentElement;
    while (at && !SCROLLS.test(getComputedStyle(at).overflowY)) {
      at = at.parentElement;
    }
    return at;
  };

  /**
   * Whether what the row commits runs on under it (`data-stuck`): the page
   * can scroll further down. Read in the next frame (frameObserver) as the
   * page scrolls or changes size.
   */
  function stuck(node: HTMLElement) {
    const page = scrollerOf(node);
    if (!page) {
      return;
    }
    const read = () => {
      node.toggleAttribute(
        "data-stuck",
        page.scrollTop + page.clientHeight < page.scrollHeight - 0.5
      );
    };
    const sizes = frameObserver(read);
    const soon = () => sizes.request();
    page.addEventListener("scroll", soon, { passive: true });
    sizes.observe(page);
    if (page.firstElementChild) {
      sizes.observe(page.firstElementChild);
    }
    soon();
    return () => {
      page.removeEventListener("scroll", soon);
      sizes.disconnect();
    };
  }
</script>

<footer
  data-slot={slot}
  data-on-padding={onPadding || undefined}
  class="sticky -bottom-2 z-1 -mx-inside mt-auto flex flex-none flex-col gap-items ground-here px-inside pt-items pb-safe-inset after:pointer-events-none after:absolute after:inset-x-0 after:top-full after:h-2 after:ground-here data-on-padding:-mb-groups before:pointer-events-none before:absolute before:inset-x-0 before:bottom-full before:h-10 before:bg-linear-to-b/srgb before:from-ground-clear before:to-ground-here before:opacity-0 before:transition-[opacity] before:duration-(--duration-fast) before:ease-out data-stuck:before:opacity-100 max-phone:before:h-4"
  data-safe-bottom
  data-sticky-foot
  {@attach stuck}
>
  {@render children()}
</footer>
