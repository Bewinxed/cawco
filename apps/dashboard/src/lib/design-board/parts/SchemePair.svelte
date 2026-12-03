<script lang="ts">
  /**
   * The parts page's frame for one part: the part drawn twice, in the light
   * scheme and the dark side by side, as the design board's panes draw the
   * kit (DesignBoard.svelte): each pane says its scheme with `data-scheme`
   * (the palette's tokens) and `color-scheme` (the platform's own controls),
   * so one frame holds both whatever the page's own theme. The two stand
   * abreast while each has a phone tier's half (`grid-cols-fit-80`), and one
   * over the other at a phone's width, where each pane gives the part the
   * screen's whole width. A layer a part portals out of its pane (a menu, a
   * hover card) stands in the page's own scheme. `stacked` puts light over
   * dark at every width.
   */
  import type { Snippet } from "svelte";

  let {
    children,
    stacked = false,
  }: {
    /** The part, given which scheme its pane draws. */
    children: Snippet<[scheme: "light" | "dark"]>;
    /**
     * Light over dark at every width, each pane the frame's whole width: for
     * a part whose layout follows the room it is given (a tab strip), so a
     * desk's frame gives it a desk's room.
     */
    stacked?: boolean;
  } = $props();

  const SCHEMES = [
    { scheme: "light", label: "Light" },
    { scheme: "dark", label: "Dark" },
  ] as const;
</script>

<div class={["grid w-full bg-bg-2", !stacked && "grid-cols-fit-80"]}>
  {#each SCHEMES as one (one.scheme)}
    <section
      aria-label={one.label}
      class={[
        "flex min-w-0 flex-col gap-space-3 bg-bg py-space-4 text-tx ps-space-4 pe-space-4 max-phone:ps-0 max-phone:pe-0",
        one.scheme === "dark" ? "scheme-dark" : "scheme-light",
      ]}
      data-scheme={one.scheme}
    >
      <p class="text-tx-2 type-meta max-phone:ps-space-4">{one.label}</p>
      {@render children(one.scheme)}
    </section>
  {/each}
</div>
