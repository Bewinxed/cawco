<script lang="ts">
  import { detach } from "@cawco/core/detach";
  import { untrack } from "svelte";
  import type { Attachment } from "svelte/attachments";
  import { MediaQuery } from "svelte/reactivity";
  import * as Drawer from "#lib/components/ui/drawer/index.js";
  import { elevatedVariants } from "#lib/components/ui/elevated/index.js";
  /**
   * Caw's panel (ProjectConversation) on the project's page. One panel for the page,
   * opened from whichever seat stands (CawSeat, its `lead.anchor`), the
   * same whether the board is empty or full, so it never jumps between the
   * two and never covers a column of the board or the head.
   *
   * Wider than a phone it is docked: a column of its own beside the page,
   * a conversation's width (--panel-w), where the page has the room for
   * both; a row of its own under the page, the column's width, where it has
   * not (the page's frame places it, design.css `caw-dock`). The page yields it that
   * room, so whatever Caw files lands on a board that stays in sight. It is
   * the card recipe (DESIGN.md, Cards: 12px radius, raised surface, the tile
   * shadow, no border). Drawn, it puts the caret in its composer where a
   * keyboard is at hand. Escape inside it, or a press on his seat, puts it
   * away; a press elsewhere on the page is the page's.
   *
   * On a phone it is the kit's bottom sheet (DESIGN.md, Drawer): full-bleed,
   * flush on the screen's foot, its grabber, then the panel. It holds
   * nothing: no scrim, and the page above it stays live, since nothing he
   * asks goes wrong while the reader acts elsewhere (DESIGN.md, The Open
   * Page Rule). Escape, his seat or a drag down puts it away. Another page
   * over the workspace (Settings, the board) takes it off the screen, still
   * open, and coming back to the project brings it up again; a docked panel
   * is parked with its page and stays as it stands. Being part of
   * the page, it stands at the page's sheet layer (`--layer-sheet`), under
   * the floating surfaces: a menu opened from the page (the project's ⋯)
   * and his settings sheet stand over it, never under its composer.
   *
   * On Preview (`lead.tab`, ProjectConversation's switch) the panel widens
   * to hold what he shows: docked beside the page, the page's grid gives
   * its column more of the width (the project page); under the page, its
   * row more of the height; on a phone the sheet stands at the screen's
   * full height under its top inset, as New session's sheet does. Back on Assistant it narrows again.
   */
  import { PHONE_QUERY } from "#lib/hooks/is-mobile.svelte.js";
  import { dur, motionOk } from "#lib/platform/motion/curves.svelte.js";
  import { stopWork } from "../stop-work.svelte";
  import type { PendingPermission } from "../stores/sessions.svelte";
  import { workspaceOnScreen } from "../workspace/on-screen";
  import type { CawLead } from "./caw-lead.svelte";
  import ProjectConversation from "./ProjectConversation.svelte";
  import type { SetupProgress } from "./setup-progress";

  let {
    front,
    lead,
    projectId,
    projectName,
    setup = null,
    asksElsewhere,
    switchAt,
  }: {
    /**
     * Its page's tab is the one in front. A page drawn beside it (a phone's
     * swipe neighbour) keeps its panel's state but draws none: the sheet is
     * portaled over the whole screen, so another project's would stand over
     * this one's page.
     */
    front: boolean;
    lead: CawLead;
    projectId: string;
    projectName: string;
    /** ProjectConversation's `setup`: his setup element while he drafts it. */
    setup?: SetupProgress | null;
    /** ProjectConversation's `asksElsewhere`: the questions the board draws. */
    asksElsewhere?: (request: PendingPermission) => boolean;
    /** ProjectConversation's `switchAt`: where Assistant | Preview stands. */
    switchAt?: "start" | "end";
  } = $props();

  /** A phone: the page is one scroller with the views bar at its foot (ViewBar's line). */
  const phone = new MediaQuery(PHONE_QUERY);
  const fine = new MediaQuery("(hover: hover) and (pointer: fine)");
  const open = $derived(front && lead.open && lead.anchor !== null);
  const onScreen = workspaceOnScreen();
  /**
   * The project's stops stand (a forget's or Caw off's tray, or their line
   * parked under the head): on a phone, where his sheet covers the page
   * under the head, it gives way once so the tray and then its line stay
   * one press away (The Work Outlives Its Surface Rule). His seat brings
   * it back whenever the reader wants it.
   */
  const stopsStand = $derived(
    stopWork
      .on(projectId)
      .some(
        (job) =>
          job.open ||
          job.phase === "stopping" ||
          job.phase === "fail" ||
          job.phase === "ending"
      )
  );
  $effect(() => {
    if (phone.current && stopsStand) {
      untrack(() => {
        lead.open = false;
      });
    }
  });
  // A sheet that closes because its page left the front, or the screen, was not put away.
  const setOpen = (next: boolean) => {
    if (!(front && onScreen())) {
      return;
    }
    lead.open = next;
  };

  /**
   * Closing, he stays on the page while his track slides shut
   * (design.css `caw-dock`): CSS moves nothing Svelte has taken away. A
   * window gone phone-narrow has no track, and with less motion none slides.
   */
  const slidOut = (_node: Element) => ({
    duration: motionOk.current && !phone.current ? dur("--duration-slow") : 0,
  });

  /**
   * Docked: drawn, the person lands on his question while he asks one,
   * else the caret goes to his composer (on touch it would raise the
   * screen's keyboard over the page; CawLead `landInPanel`); an Escape that nothing inside it
   * took puts it away, the focus back on his seat without the ring (a ring
   * left on him at rest reads as a state he is in).
   */
  const dock: Attachment<HTMLElement> = (node) => {
    // Read, so he lands again when opened while he was still sliding out.
    if (!open) {
      return;
    }
    detach(lead.landInPanel(fine.current), "land in Caw's panel");
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) {
        return;
      }
      event.preventDefault();
      lead.open = false;
      lead.anchor?.focus({ focusVisible: false });
    };
    node.addEventListener("keydown", onEscape);
    return () => node.removeEventListener("keydown", onEscape);
  };
</script>

{#if phone.current}
  <Drawer.Root onOpenChange={setOpen} open={open && onScreen()}>
    <!-- The kit's bottom sheet as its recipe draws it (ui/drawer): full-bleed
         and flush on the screen's foot, its top corners rounded, its hairline
         along the top edge. The panel runs edge to edge inside it, from under
         the grabber to the foot, which keeps the safe area clear itself
         (SessionPane's docked composer). His head is the sheet's one header,
         his name right under the grabber and Close at its trailing edge. -->
    <Drawer.Content
      class="z-(--layer-sheet)"
      data-caw-float-sheet
      data-caw-preview={lead.tab === "preview" || undefined}
      height={lead.tab === "preview" ? "visible" : "cap"}
      modal={false}
      onOpenAutoFocus={(event: Event) => {
        // The sheet takes the focus itself, not its first button: a
        // programmatic focus on "Caw" drew the ring on him as the sheet
        // opened, a selected chip to the eye (cold review 78bedc47). A
        // screen reader still lands in the sheet; Tab goes on from there.
        event.preventDefault();
        if (event.currentTarget instanceof HTMLElement) {
          event.currentTarget.focus({ focusVisible: false });
        }
        // Then on his question while he asks one (CawLead `landInPanel`); no
        // caret, which would raise the keyboard over the sheet.
        detach(lead.landInPanel(false), "land in Caw's panel");
      }}
      ownHead
      pad="none"
      title={`Caw, ${projectName}`}
    >
      <div class="flex min-h-0 flex-auto flex-col overflow-hidden fold-flat">
        {#key projectId}
          <ProjectConversation
            {asksElsewhere}
            {lead}
            {projectId}
            {projectName}
            {setup}
            {switchAt}
            sheet
          />
        {/key}
      </div>
    </Drawer.Content>
  </Drawer.Root>
{:else if open}
  <!-- The card recipe, its content edge to edge and clipped by its radius, at
       the size its track lands at. The frame's track slides it in from its
       own side and out again (design.css `caw-dock`); with less motion it
       fades in where it stands and goes at once. -->
  <aside
    class={elevatedVariants({
      look: "panel",
      flush: true,
      class:
        "caw-dock-panel flex min-h-0 min-w-0 flex-col motion-reduce:animate-fade-in motion-reduce:anim-dur-slow",
    })}
    aria-label="Caw, {projectName}"
    data-caw-dock
    {@attach dock}
    out:slidOut
  >
    {#key projectId}
      <ProjectConversation
        {asksElsewhere}
        {lead}
        {projectId}
        {projectName}
        {setup}
        {switchAt}
      />
    {/key}
  </aside>
{/if}
