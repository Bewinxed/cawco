<script lang="ts" module>
  import { seedSidebar } from "./sidebar-fixture";

  // The fleet the sidebar reads; the story then holds its own machines and folds.
  seedSidebar();
</script>

<script lang="ts">
  /**
   * The real sidebar (Sidebar) at its own width, with what a decision about
   * it would change laid over it: where machine problems show, and when a
   * folded section shows its arrow. On a phone it stands in its sheet. What
   * no option has shipped yet stands here alone, off the app's path.
   *
   * `problems`: `foot`, one line over the usage meter that opens the
   * machines card, a desk's Machines section gone; `heading`, the count in
   * the section's heading; none, the sidebar as it is.
   */
  import { detach } from "@cawco/core/detach";
  import { BitsConfig } from "bits-ui";
  import { mount, unmount } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import * as Sheet from "#lib/components/ui/sheet/index.js";
  import { DRAWER_QUERY } from "#lib/hooks/is-mobile.svelte.js";
  import { pressShown } from "./fixtures/press-shown";
  import MachineOptionsCard from "./MachineOptionsCard.svelte";
  import MachineOptionsCount from "./MachineOptionsCount.svelte";
  import MachineOptionsLine from "./MachineOptionsLine.svelte";
  import Sidebar from "./Sidebar.svelte";

  let {
    problems = null,
    arrow = "hover",
    opened = false,
    folded = false,
  }: {
    problems?: "foot" | "heading" | null;
    /** A folded section's arrow: always shown, or on hover alone, as it is now. */
    arrow?: "folded" | "hover";
    /** The machines card pressed open. */
    opened?: boolean;
    /** The sections folded, their headings close together. */
    folded?: boolean;
  } = $props();

  const drawer = new MediaQuery(DRAWER_QUERY);
  let layer = $state<HTMLElement | null>(null);

  const PIECE = { foot: MachineOptionsLine, heading: MachineOptionsCount };
  const PLACE = {
    foot: '[data-slot="sidebar-foot"] > :first-child',
    heading: '[aria-label="Machines"] [data-slot="sidebar-head"] .num',
  };

  /** What the option changes on the sidebar's own parts, each written onto it as it is drawn. */
  const changes = $derived.by(() => {
    const said: [selector: string, style: Partial<CSSStyleDeclaration>][] = [];
    if (problems) {
      said.push([
        '[data-slot="sidebar-content"] [data-machine-problems]',
        { display: "none" },
      ]);
    }
    if (problems === "heading") {
      said.push(["[data-problems-open] + .num", { display: "none" }]);
    }
    if (problems === "foot" && !drawer.current) {
      said.push([
        '[data-slot="sidebar-content"] [aria-label="Machines"]',
        { display: "none" },
      ]);
    }
    if (folded) {
      said.push(['[data-slot="sidebar-content"]', { gap: "0" }]);
    }
    if (arrow === "folded") {
      said.push(
        ['[data-slot="sidebar-head"] [aria-expanded] svg', { opacity: "" }],
        [
          '[data-slot="sidebar-head"] [aria-expanded="false"] svg',
          { opacity: "1" },
        ]
      );
    }
    return said;
  });

  /** The option drawn onto the real sidebar as its parts come, and the sidebar scrolled to its foot once. */
  const drawn = (box: HTMLElement) => {
    let piece: Record<string, unknown> | undefined;
    const draw = () => {
      const place = problems && box.querySelector(PLACE[problems]);
      if (problems && !piece && place?.parentElement) {
        piece = mount(PIECE[problems], {
          anchor: place,
          target: place.parentElement,
        });
      }
      for (const [selector, style] of changes) {
        for (const part of box.querySelectorAll<HTMLElement>(selector)) {
          Object.assign(part.style, style);
        }
      }
    };
    const toFoot = () => {
      const list = box.querySelector('[data-slot="sidebar-content"]');
      list?.scrollTo({ top: list.scrollHeight });
    };
    // Until the person acts on it: from then on where it stands is theirs.
    let settled = false;
    const act = () => {
      settled = true;
    };
    const mounts = new MutationObserver(() => {
      draw();
      if (!settled) {
        toFoot();
      }
    });
    box.addEventListener("pointerdown", act);
    box.addEventListener("wheel", act, { passive: true });
    // A fold pressed open or shut changes its attribute alone.
    const folds = new MutationObserver(draw);
    mounts.observe(box, { childList: true, subtree: true });
    folds.observe(box, {
      attributeFilter: ["aria-expanded"],
      attributes: true,
      subtree: true,
    });
    draw();
    toFoot();
    return () => {
      box.removeEventListener("pointerdown", act);
      box.removeEventListener("wheel", act);
      mounts.disconnect();
      folds.disconnect();
      if (piece) {
        detach(unmount(piece), "unmount");
      }
    };
  };
</script>

<div
  data-layer-frame
  class={[
    "relative overflow-clip ground-here fold-flat contain-strict",
    opened ? "h-160" : "h-110",
    drawer.current && "w-dvw",
    !drawer.current && (opened ? "w-90" : "w-rail"),
  ]}
  {@attach drawn}
  {@attach opened && pressShown("[data-problems-open]", { pointer: true })}
>
  {#if layer}
    <BitsConfig defaultPortalTo={layer}>
      {#if drawer.current}
        <Sheet.Root open>
          <Sheet.Content
            class="w-rail-sheet"
            escapeKeydownBehavior="ignore"
            interactOutsideBehavior="ignore"
            onOpenAutoFocus={(event) => event.preventDefault()}
            side="left"
            title="Navigation"
            titleHidden
            trapFocus={false}
          >
            <Sidebar narrow sheet />
          </Sheet.Content>
        </Sheet.Root>
      {:else}
        <div class="flex h-full w-rail">
          <Sidebar narrow={false} />
        </div>
      {/if}
      <MachineOptionsCard phone={drawer.current} room={opened} />
    </BitsConfig>
  {/if}
  <div bind:this={layer}></div>
</div>
