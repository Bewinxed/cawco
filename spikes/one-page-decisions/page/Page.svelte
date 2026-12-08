<!--
  The one page: the cards (`<cawco-decisions>`, CawCo's, in their shadow
  root) and, as their light-DOM children, each option's real component,
  slotted into its option's well by name. Each option is contained where it
  could reach the page: its own boundary (Live.svelte), `contain: layout
  paint` (its fixed and absolute boxes stand in it, its paint stays in it)
  and its portals aimed into it.
-->
<script lang="ts">
  import Live from "./Live.svelte";
  import type { Shown } from "./story";

  let { program, shown }: { program: string; shown: Shown[] } = $props();

  /**
   * A link or a form in an option leaves nothing: the page is the decision,
   * and a press that navigated took the whole page away (the Sidebar's rows
   * are links). It says what it would have opened, as the stage's stand-ins
   * do (agent stage-host host.ts `SAYS`).
   */
  const stay = (event: Event) => {
    const link =
      event.target instanceof Element ? event.target.closest("a[href]") : null;
    if (event.type === "submit" || link) {
      event.preventDefault();
      console.info(
        `[cawco] ${event.type === "submit" ? "a form's submit" : `a link to ${link?.getAttribute("href")}`} on a decision page does nothing`
      );
    }
  };

  /** The guard on an option's root, for its clicks and its submits. */
  const staying = (root: HTMLElement) => {
    root.addEventListener("click", stay);
    root.addEventListener("submit", stay);
    return () => {
      root.removeEventListener("click", stay);
      root.removeEventListener("submit", stay);
    };
  };
</script>

<cawco-decisions {program}>
  {#each shown as option, at (option.slot)}
    <div
      data-cawco-live={option.slot}
      slot={option.slot}
      style:width={option.width ? `${option.width}px` : undefined}
      style="contain: layout paint; position: relative; max-width: 100%"
      {@attach staying}
    >
      <Live layers={option.layers} portal={`#cawco-portal-${at}`} />
      <div data-cawco-portal id="cawco-portal-{at}"></div>
    </div>
  {/each}
</cawco-decisions>
