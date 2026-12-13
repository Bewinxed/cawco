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
  import { keysAhead } from "#lib/platform/keys-ahead.js";
  import { motionOk } from "#lib/platform/motion/curves.svelte.js";
  import { MOTION_WAIT_MS } from "#lib/platform/motion/motion-wait.svelte.js";
  import type { ContinueSource } from "../continue.svelte";
  import NewSessionForm from "./NewSessionForm.svelte";
  import { type SpawnPrefill, spawning } from "./new-session.svelte";

  let {
    open,
    prefill,
    continueFrom,
    anchor = null,
    onclose,
    onexitcontinue,
    look,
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
    /** The composer chips' layout while both are drawn for a pick (NewSessionForm `look`). */
    look?: "address" | "split";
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
   * How long the prompt waits for the sheet to rise, ms: the longest its
   * entrance waits for frames in time (DrawerFrame), then vaul's half second
   * entrance and as long again for a slow phone's frames. Our call.
   */
  const RISE_MS = MOTION_WAIT_MS + 1000;
  /**
   * Where the prompt will stand once the sheet rests, in the viewport: the
   * sheet hangs from the window's foot (app.css `data-placed`), and
   * the prompt stands in it where it stands now, whatever the entrance has
   * moved them both by.
   */
  const promptAtRest = (): { top: number; left: number } => {
    const sheet = document.querySelector<HTMLElement>("[data-ns-dialog]");
    const prompt = sheet?.querySelector<HTMLElement>('[data-slot="editor"]');
    if (!(sheet && prompt)) {
      return { top: 0, left: 0 };
    }
    const box = sheet.getBoundingClientRect();
    const field = prompt.getBoundingClientRect();
    const foot = document.documentElement.clientHeight;
    return { top: foot - box.height + (field.top - box.top), left: field.left };
  };
  /** vaul's entrance for a bottom sheet (vaul-svelte drawer.svelte). */
  const ENTRANCE = "slideFromBottom";
  /** The keys held for the prompt while the sheet rises (platform/keys-ahead): its call off. */
  let keys: (() => void) | null = null;
  /**
   * The sheet's entrance (vaul's `slideFromBottom`) run to its end, heard as
   * its `animationend` reaches the document. It starts a frame or more after
   * the press focuses (bits-ui's autofocus comes as the content mounts,
   * before vaul marks it open), so nothing read before then says where the
   * sheet will stand: looked at, it stood untransformed with no animation
   * yet, and the prompt took the keys below the screen. With less motion it
   * fades in place and has risen at once. Given up on after `RISE_MS`.
   */
  const risen = (): Promise<unknown> =>
    new Promise((done) => {
      if (!motionOk.current) {
        done(undefined);
        return;
      }
      // Heard on the document: the sheet's element is not yet bound
      // (`card`) as the press focuses.
      const ended = (event: AnimationEvent) => {
        if (
          event.animationName === ENTRANCE &&
          event.target instanceof HTMLElement &&
          event.target.hasAttribute("data-ns-dialog")
        ) {
          finish();
        }
      };
      const finish = () => {
        clearTimeout(late);
        document.removeEventListener("animationend", ended);
        done(undefined);
      };
      document.addEventListener("animationend", ended);
      const late = setTimeout(finish, RISE_MS);
    });
  $effect(() => {
    if (!open) {
      keys?.();
      keys = null;
    }
  });
  function dismissed(value: boolean) {
    if (!value) {
      onclose();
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
  <!-- It stands at its cap from its first frame (`height="visible"`), the
       window less the room under the screen's top, so its head and
       prompt stand where they end and a keyboard that resizes the window
       (app.html `interactive-widget`) lifts its foot alone. -->
  <DrawerContent
    data-session-card
    data-ns-dialog
    height="visible"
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
      // The press raises the keyboard, the prompt taking the keys once the
      // sheet has risen (platform/keys-ahead). The prompt's place is read
      // and the focus placed once the sheet stands in the top layer
      // (ui/top-layer places it in the microtask its open queued first): a
      // read or a focus brings the page's style up to date, and taken first
      // they styled the opening sheet once, then its show styled it again
      // (277 and 464 elements, 82ms of the open at 4x CPU in Chromium).
      // After the show the page is up to date, and they cost no style of
      // their own. Still inside the press's task, so iOS raises its keyboard
      // for it.
      queueMicrotask(() => {
        if (!open) {
          return;
        }
        if (anchor) {
          keys?.();
          keys = keysAhead(promptAtRest(), risen(), (typed) =>
            form?.focusPrompt({ typed })
          );
        } else {
          card?.focus({ preventScroll: true });
        }
      });
    }}
    title={form?.title() ?? commonWords.newSession}
    bind:ref={card}
  >
    <!-- Each opening a new form: what it opens on is read as it is made. -->
    {#key spawning.opening}
      <NewSessionForm
        {continueFrom}
        {look}
        {onclose}
        {onexitcontinue}
        {open}
        {prefill}
        sheet
        bind:this={form}
      />
    {/key}
  </DrawerContent>
</Drawer>
