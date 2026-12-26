<script lang="ts">
  /**
   * One of the shell's cards (ShellCards) opened over a conversation, in the
   * real Shell (side-pane-live.svelte), from the place the story names. It is
   * opened once what it opens from is drawn, as a press or a key opens it.
   */
  import { untrack } from "svelte";
  import SidePaneLive from "#lib/design-board/parts/side-pane-shapes/side-pane-live.svelte";
  import { barGlass, type ShellCard } from "./bar-glass.svelte";

  let {
    card,
    from,
  }: {
    card: ShellCard;
    /** What it opens from: its control in the bar or the sidebar, the composer, or nothing. */
    from: "composer" | "control" | "search" | null;
  } = $props();

  const AT = {
    composer: '[data-slot="composer"]',
    control: '[data-glass-opens="caw"]',
    search: '[data-glass-opens="jump"]',
  } as const;

  /**
   * Opens it from what the story names, as soon as that is drawn; from
   * nothing, once the composer is, so the shell has read its width.
   */
  const opens = (frame: HTMLElement) => {
    const open = () => {
      const at = [
        ...frame.querySelectorAll<HTMLElement>(AT[from ?? "composer"]),
      ].find((one) => one.checkVisibility());
      if (at) {
        // A press or a key, never an effect: `show` reads what it writes, which would have this attachment run again for its own write.
        untrack(() => barGlass.show(card, from === null ? null : at));
      }
      return at !== undefined;
    };
    const mounts = new MutationObserver(() => {
      if (open()) {
        mounts.disconnect();
      }
    });
    if (!open()) {
      mounts.observe(frame, { childList: true, subtree: true });
    }
    return () => {
      mounts.disconnect();
      barGlass.shut();
    };
  };
</script>

<div class="contents" {@attach opens}>
  <SidePaneLive />
</div>
