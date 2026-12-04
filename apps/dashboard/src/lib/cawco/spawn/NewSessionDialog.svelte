<script lang="ts">
  import { commonWords } from "@cawco/core/words/common";
  /**
   * The New Session form on a phone: the kit drawer's bottom sheet under
   * 640px (DESIGN.md, Breakpoints: "dialogs become bottom sheets"). A
   * desk opens the same form as a popover (NewSessionPopover), which hands
   * this its props under 640px. The form inside is NewSessionForm; the
   * sheet's head is the kit's, titled with the form's own name.
   */
  import { untrack } from "svelte";
  import { Drawer, DrawerContent } from "#lib/components/ui/drawer/index.js";
  import type { ContinueSource } from "../continue.svelte";
  import { afterPaint } from "../workspace/warm.svelte";
  import NewSessionForm from "./NewSessionForm.svelte";
  import type { SpawnPrefill } from "./new-session.svelte";

  let {
    open,
    prefill,
    continueFrom,
    anchor = null,
    onclose,
    onexitcontinue,
  }: {
    open: boolean;
    prefill?: SpawnPrefill;
    /**
     * Continue in new session: the form starts a session seeded with a summary
     * of this one. Mutually exclusive with `prefill`: the source says where.
     */
    continueFrom?: ContinueSource;
    /** The trigger it was opened from, which the focus goes back to as it closes. */
    anchor?: HTMLElement | null;
    onclose: () => void;
    /** The operator deleted the source chip: the sheet stays open as a plain New Session. */
    onexitcontinue?: () => void;
  } = $props();

  let card = $state<HTMLElement | null>(null);
  let form = $state<NewSessionForm>();
  /**
   * What held the focus as it opened, which it goes back to as it closes:
   * its anchor, followed while it stays open (a trigger in the phone's sheet
   * hands over to the burger as the sheet goes, Shell), else the focus.
   */
  let opener: HTMLElement | null = null;
  $effect(() => {
    if (open) {
      const from = anchor;
      untrack(() => {
        opener =
          from ??
          (document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null);
      });
    }
  });
  /**
   * Opening, it stands unseen in its place for the frame its prompt takes
   * the keys in (app.css `[data-arriving]`), then slides in. WebKit places a
   * focused field by where it stands in the first frame drawn after the
   * focus, and centres a contenteditable whenever its keyboard comes up: the
   * prompt focused as the sheet began to slide stood below the screen, and
   * the page was panned 396px with the keyboard, the sheet's head and
   * prompt out of view until the shell had followed (iOS 27.2 Simulator,
   * 2026-12-04; standing in place, the same focus panned nothing).
   */
  let arriving = $state(false);
  $effect(() => {
    if (!open) {
      arriving = false;
      return;
    }
    arriving = true;
    return afterPaint(() => {
      arriving = false;
    });
  });
  function dismissed(value: boolean) {
    if (!value) {
      form?.close();
    }
  }
</script>

<Drawer
  noBodyStyles
  onOpenChange={dismissed}
  {open}
  shouldScaleBackground={false}
>
  <!-- Its exit is the house's (--duration-base on --ease-out), set on its closed
       state in app.css by `data-ns-dialog`, never through `style`: a changed
       style attribute is written whole, which wiped the transform vaul writes
       on the node while a finger drags it, and a sheet swiped down jumped
       back up before it slid out. -->
  <!-- It stands at its cap from its first frame (`height="cap"`), the
       visible area less the room under the screen's top, so its head and
       prompt stand where they end while the rest of the form builds in under
       them (NewSessionForm `whole`) and a keyboard rising lifts its foot
       alone. Sized by what it held, it rose with its head and prompt alone,
       then grew up the screen as the rest came, the head moving twice. -->
  <DrawerContent
    data-arriving={arriving || undefined}
    data-session-card
    data-ns-dialog
    height="cap"
    look="new-session"
    onCloseAutoFocus={(event) => {
      event.preventDefault();
      opener?.focus({ preventScroll: true });
    }}
    onEscapeKeydown={(event) => form?.escapeStep(event)}
    onOpenAutoFocus={(event) => {
      event.preventDefault();
      // From a trigger the prompt takes the keys; without one the sheet
      // holds the focus, and the keyboard waits for a tap in the prompt.
      if (anchor) {
        form?.focusPrompt();
      } else {
        card?.focus({ preventScroll: true });
      }
    }}
    style="--drawer-max-height: calc(var(--visible-height, 100dvh) - max(env(safe-area-inset-top), var(--spacing-space-6)))"
    title={form?.title() ?? commonWords.newSession}
    bind:ref={card}
  >
    <NewSessionForm
      {continueFrom}
      {onclose}
      {onexitcontinue}
      {open}
      {prefill}
      sheet
      bind:this={form}
    />
  </DrawerContent>
</Drawer>
