<script lang="ts">
  import { Collapsible as CollapsiblePrimitive } from "bits-ui";
  import { untrack } from "svelte";
  import { cn } from "#lib/utils.js";
  import { rootOpen } from "./opened";

  let {
    ref = $bindable(null),
    entering = false,
    class: className,
    children,
    ...restProps
  }: Omit<CollapsiblePrimitive.ContentProps, "forceMount" | "child"> & {
    /**
     * Mounted by the opening itself — a disclosure that builds its content
     * only once it is first opened: it grows open from nothing as it
     * mounts, as a mounted one does when it opens.
     */
    entering?: boolean;
  } = $props();

  /**
   * THE BODY IS BUILT THE FIRST TIME IT IS OPENED. bits-ui's Content renders
   * its children while closed and measures itself after every tick it is
   * mounted or toggled (2.20.2: `CollapsibleContentState`, `afterTick` →
   * `measureWithoutAnimation`), so a closed disclosure built its whole body
   * and laid the page out for nobody: a transcript scrolled through a page
   * of notes and Reasoning rows built and measured every one. Under the
   * kit's Root (`opened.ts`), nothing is mounted until the Root is first
   * open; then it stays, so a fold shut plays and a reopen turns back from
   * where it is. A body built by the opening grows open from nothing
   * (`entering`); one open as it mounts is drawn open. Under any other Root
   * it mounts at once, as bits-ui's does.
   */
  const open = rootOpen();
  const openAtMount = untrack(() => open?.() ?? true);
  let ever = openAtMount;
  const built = $derived.by(() => {
    if (!ever && (open?.() ?? true)) {
      ever = true;
    }
    return ever;
  });
  const grows = $derived(entering || !openAtMount);

  /**
   * The fold announces each run with a bubbling `revealstart` / `revealend`,
   * which the transcript uses to keep its bottom pinned while a row grows:
   * the track's own height transition, never one inside the body.
   */
  const announce = (track: HTMLElement) => {
    const tell = (name: string) => (event: TransitionEvent) => {
      if (
        event.target === track &&
        event.propertyName === "grid-template-rows"
      ) {
        track.dispatchEvent(new CustomEvent(name, { bubbles: true }));
      }
    };
    const start = tell("revealstart");
    const end = tell("revealend");
    track.addEventListener("transitionrun", start);
    track.addEventListener("transitionend", end);
    track.addEventListener("transitioncancel", end);
    return () => {
      track.removeEventListener("transitionrun", start);
      track.removeEventListener("transitionend", end);
      track.removeEventListener("transitioncancel", end);
    };
  };
</script>

<!-- The kit's accordion (design.css `fold`; transitions.dev's accordion):
     the track grows its one row from 0fr to 1fr and back, so the body's own
     height is never measured and whatever stands after it moves with it
     frame by frame; the body clips while it moves and fades with it. The
     Content stays mounted (`forceMount`) and lays out as its track alone
     (`contents`), so bits-ui's mount guard, which writes on the Content,
     never holds the track's transition; a closed body is inert. The
     caller's class dresses the body, inside the clip, so its padding and
     margins fold with it and leave no strip when it is shut. -->
{#if built}
  <CollapsiblePrimitive.Content
    data-slot="collapsible-content"
    forceMount
    bind:ref
    {...restProps}
  >
    {#snippet child({ props, open: shown })}
      <div {...props} class="contents">
        <div
          class="fold"
          data-enter={grows || undefined}
          data-open={shown || undefined}
          inert={!shown}
          {@attach announce}
        >
          <div data-slot="collapsible-clip">
            <div class={cn(className)}>
              {@render children?.()}
            </div>
          </div>
        </div>
      </div>
    {/snippet}
  </CollapsiblePrimitive.Content>
{/if}
