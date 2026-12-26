<script lang="ts">
  /**
   * A quick look at a session from its row in the sidebar, in the real Shell
   * (shell-screen.svelte) over its own fleet (quick-look-fixture.ts): the
   * pointer resting on the row, so its card stands beside it, or at the
   * window's right (SessionHover). Every row answers a real pointer as it
   * does in the app.
   */
  import type { Attachment } from "svelte/attachments";
  import ShellScreen from "./fixtures/shell-screen.svelte";
  import { LOOKED_AT, looking, standQuickLook } from "./quick-look-fixture";
  import { openInFront } from "./sidebar-fixture";

  let {
    again = 0,
  }: {
    /** Presses of Open again. */
    again?: number;
  } = $props();

  standQuickLook();
  openInFront();

  const row = `[data-hover-session="${LOOKED_AT[looking.at]}"]`;
  /** Longer than the card's own rest before it opens (SessionHover, 350 ms). */
  const RESTED = 400;

  /**
   * A mouse resting on the row: the card opens as it does for a person, and
   * again where the page's own first moves put it away. The person's own
   * pointer takes over the moment it moves here.
   */
  const restsOn: Attachment<HTMLElement> = (frame) => {
    const rest = () => {
      if (frame.querySelector('[data-slot="hover-panel-slot"] [data-side]')) {
        return;
      }
      [...frame.querySelectorAll<HTMLElement>(row)]
        .find((one) => one.checkVisibility())
        ?.dispatchEvent(
          new PointerEvent("pointerover", {
            bubbles: true,
            pointerType: "mouse",
          })
        );
    };
    rest();
    const resting = setInterval(rest, RESTED);
    const lets = () => clearInterval(resting);
    frame.addEventListener("pointermove", lets, { once: true });
    return () => {
      lets();
      frame.removeEventListener("pointermove", lets);
    };
  };
</script>

{#key again}
  <div class="contents" {@attach restsOn}>
    <ShellScreen floatsOver />
  </div>
{/key}
