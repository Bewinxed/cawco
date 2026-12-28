<!--
  The page (the root): the panel's height, in two rows. The first scrolls
  one centred column on the recessed ground (DESIGN.md, The Frame Recesses
  Rule), 21px in at a desk and 14px under a finger, its groups 18px apart
  (Layout: "the groups of a page … stand 18px apart"): the room's width up
  to `--decision-page-max` (three option columns at the label measure),
  so the cards grow with the window; or on a
  pictured page (media that knows its own width: a Preview's `width`, a
  drawing, a picture, a diagram) as wide as the most options abreast its
  room holds with each at 1:1, never under that cap, or the room's whole
  width where none fits. A page holding a Preview of a page-sized design
  that names no width (a whole screen that lays itself out to its frame,
  its well's `data-fills`) stands at the room's whole width, its foot's
  edges with it, so that design grows with the window (the owner, of a
  live timeline in a 1348px column on his 2529px window: "it's not
  growing"); its words keep their reading measure (`max-w-measure` on a
  card's question, its advice and its options' words). Its head is
  the page head: Caw as the title's mark (The Mark Line Rule) and the title.
  Then the offline notice when CawCo does not show the page, and every
  decision and piece of media the program puts on it. The second row is the
  foot, the panel's full width, "never a scroll away" and never over a
  card, clear of a host's docked composer (the page's bottom padding) and
  the screen's bottom inset: the count answered and its bar (the kit's Progress) at the column's
  start, Send at its end. It is a bar (DESIGN.md, The Title Bars Follow
  Liquid Glass Rule: "A bar draws no fill, hairline or shadow of its own",
  Send on a page of picks its one prominent action), so it stands on the
  page's recessed ground with no ground of its own, and the cards part from
  it by the scroll edge effect: they fade out at its edge while more of
  them stands below (the house edge fade, `kit-edge-fade-block`), sharp at
  rest at the page's end.

  Send is spent ("Sent", its check, a state and no button) while the hub's record says the person
  sent and has written nothing since (core `unsentChoices` over the doc's
  `meta.sentAt`, which the bridge's "sent" tells), so a reload keeps it;
  while its project holds that Send (core held-sends.ts) "Not sent", with what
  it waits for, stands in the count's place and Send is unseen, until a
  session has it. A
  setup page's never is: its Send carries the Setup whole every time (hub
  artifacts/service.ts `sendOwes`), so it says Set up whenever it stands.

  The count is the cards answered, by a pick or a note (core `answerMade`):
  once every one is, the hub sends them by itself when his changes stand
  quiet (hub artifacts/service.ts `sendAnswered`), and Send turns Sent; until
  then Send sends what is answered now. The count and Send's label ("Send 3
  answers": what goes) change in place
  through MorphText (DESIGN.md, The Steady Swap Rule), the count's digit
  rolling. ⌘/Ctrl+Enter sends from anywhere on the page; Send wears the keys
  on its keycaps. Sending, Send runs the kit's pending: its label stays, the
  spinner stands over its start and a check holds once the hub has it
  (Buttons, Pending). The page's one polite live region says what a card's
  pick did (Decision.svelte). Send is the page's one coral action: a card
  has no Continue (the owner: "The done and continue are useless buttons
  that break the flow of how this form should work"), and it is the page's
  only Send, the panel's head and Needs you standing none for a decision
  page (his pick, "Only the page's own Send").
-->
<script lang="ts">
  import { unsentChoices } from "@cawco/core/choices";
  import { answerMade, readProgram } from "@cawco/core/decisions";
  import { decisionsWords } from "@cawco/core/words/decisions";
  import { notSent } from "@cawco/core/words/held-sends";
  import { setupPageWords } from "@cawco/core/words/onboarding";
  import { pageWritesWords } from "@cawco/core/words/page-writes";
  import { setContext } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { Alert, AlertDescription } from "#lib/components/ui/alert/index.js";
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import PendingContent from "#lib/components/ui/button/pending-content.svelte";
  import { Kbd, KbdGroup } from "#lib/components/ui/kbd/index.js";
  import MorphText from "#lib/components/ui/morph-text/morph-text.svelte";
  import { Progress } from "#lib/components/ui/progress/index.js";
  import { IconSend, IconTick } from "#lib/icons.js";
  import { lengthOf } from "#lib/platform/css-px.js";
  import { frameObserver } from "#lib/platform/frame-observer.js";
  import { houseRoot } from "#lib/platform/motion/curves.svelte.js";
  import { morph } from "#lib/platform/motion/morph.svelte.js";
  import cawDark from "../../../../../../../packages/hub/skills/decision-page/kit/caw/dark-ready.webp";
  import cawLight from "../../../../../../../packages/hub/skills/decision-page/kit/caw/light-ready.webp";
  import RowFault from "../../RowFault.svelte";
  import type { OpenUIRenderProps } from "../../views/openui/OpenUiRenderer.svelte";
  import {
    bridge,
    hearWidths,
    MEDIA_WIDTHS,
    picks,
    refusal,
    refusedOn,
    sent,
  } from "./page.svelte.js";
  import { fromProject } from "./project-code.js";
  import SetupTitle from "./SetupTitle.svelte";
  import { scheme } from "./scheme.svelte.js";
  import { setupName } from "./setup-name.svelte.js";

  const primary = claimPrimary();

  let {
    props,
    renderNode,
  }: OpenUIRenderProps<{
    title: unknown;
    children: ({ typeName?: unknown } | null)[];
  }> = $props();

  const program = $derived(
    readProgram({
      type: "element",
      typeName: "Decisions",
      props,
      partial: false,
      hasDynamicProps: false,
    })
  );
  const cards = $derived(program.cards);
  /**
   * A project's setup page (one `Setup`): no picks to count, and its Send
   * sets the project up.
   */
  const setupPage = $derived(
    (Array.isArray(props.children) ? props.children : []).some(
      (child) => child?.typeName === "Setup"
    )
  );
  /**
   * The widest piece of media on the page at its real size, px, as its well
   * says it (Well.svelte `picture`, through its card); 0 on a page with no
   * pictures, whose column is the room up to `--decision-page-max`.
   */
  const widths = hearWidths();
  setContext(MEDIA_WIDTHS, widths.hear);
  const storyWidth = $derived(widths.widest());
  let scroller = $state<HTMLDivElement>();
  /**
   * A pictured page's column: as many options abreast as its room holds,
   * each its picture at 1:1 (`12px` between them), inside the card's
   * and the page's insets; the largest such step that fits, never under `--decision-page-max`; the room's
   * whole width where not one fits, so a picture wider than the room shows
   * as much of itself as it can, scrolling sideways in its well. Read from the
   * scroller's own room (its gutter kept, so a scrollbar coming never moves
   * it), as it mounts and as the panel resizes.
   */
  let pageWidth = $state<number | null>(null);
  $effect(() => {
    const box = scroller;
    const story = storyWidth;
    if (!(box && story > 0)) {
      pageWidth = null;
      return;
    }
    const read = () => {
      const px = (name: string) => lengthOf(box, name);
      const gap = px("--spacing-items");
      const insets = 2 * (px("--page-in") + px("--card-in"));
      const abreast = Math.floor(
        (box.clientWidth - insets + gap) / (story + gap)
      );
      const step =
        abreast > 0 ? abreast * (story + gap) - gap + insets : box.clientWidth;
      pageWidth = Math.max(337 * px("--spacing"), step);
    };
    read();
    const sizes = frameObserver(read);
    sizes.observe(box);
    return () => sizes.disconnect();
  });
  /**
   * The scroller's room, px: the window's width less a scrollbar's gutter
   * (none under the phone's line, so a story as wide as the screen stands
   * whole), what a well on a phone reaches across (design.css `well-bleed`). The
   * window's own width (`100vi`) counts the gutter, so a well bled to it
   * stood a scrollbar's width past the page and scrolled it sideways.
   */
  let pageRoom = $state<number | null>(null);
  $effect(() => {
    const box = scroller;
    if (!box) {
      return;
    }
    const read = () => {
      pageRoom = box.clientWidth;
    };
    read();
    const sizes = frameObserver(read);
    sizes.observe(box);
    return () => sizes.disconnect();
  });
  const ids = $derived(cards.map((card) => card.id));
  /** Cards answered, by a pick or a note (core `answerMade`): once every one is, the hub sends them by itself. */
  const count = $derived(
    cards.filter((card) => answerMade(card, picks.now[card.id])).length
  );
  /** What Send takes holds a pick that can't be undone, so it is not prominent (HIG, Buttons: Role). */
  const permanent = $derived(
    cards.some((card) =>
      card.options.some(
        (option) =>
          option.irreversible && picks.now[card.id]?.options.includes(option.id)
      )
    )
  );
  let sending = $state(false);
  /** The hub's record says the person sent, and has written nothing since (core `unsentChoices`, as artifact_read reads it): Send is spent, across reloads. Never a setup page's, whose Send carries its Setup every time. */
  const spent = $derived(
    !setupPage && sent.at !== null && unsentChoices(picks.now, sent.at) === 0
  );
  /** What the spent Send waits for while its project holds it (core held-sends.ts), in words; null once a session has it. */
  const waits = $derived(spent ? sent.waits : null);
  /** Send's label: what goes (morphing through the same MorphText as its count). */
  const sendLabel = $derived(
    setupPage
      ? setupPageWords.send(setupName.now || String(props.title ?? ""))
      : decisionsWords.sendAnswers(count)
  );
  /** What the page's live region says now. */
  let said = $state("");
  setContext("decision-page", {
    say: (words: string) => {
      said = words;
    },
  });

  /** Under a finger: Send is the large button (DESIGN.md, The 44 Touch Rule). */
  const coarse = new MediaQuery("pointer: coarse");
  /** The send key's modifier as this keyboard names it. */
  const modifier =
    typeof navigator !== "undefined" &&
    /Mac|iPhone|iPad/u.test(navigator.platform)
      ? "⌘"
      : "Ctrl";

  /** ⌘/Ctrl+Enter sends, wherever focus is on the page but in a component an option shows. Heard where the cards stand, past which no key of theirs goes (core house-edge.ts), and with nothing focused on the window, ahead of any component's own keys. */
  function sendKey(event: KeyboardEvent) {
    if (
      event.key === "Enter" &&
      (event.metaKey || event.ctrlKey) &&
      !event.altKey &&
      !event.defaultPrevented &&
      !fromProject(event)
    ) {
      event.preventDefault();
      send("page-key");
    }
  }

  $effect(() => {
    const root = houseRoot();
    root.addEventListener("keydown", sendKey);
    return () => root.removeEventListener("keydown", sendKey);
  });
  function sendUnfocused(event: KeyboardEvent) {
    if (event.target === document.body) {
      sendKey(event);
    }
  }

  async function send(control: "page-send" | "page-key") {
    const cawco = bridge();
    if (!cawco || sending) {
      return;
    }
    sending = true;
    try {
      await cawco.send(undefined, control);
    } catch (error) {
      console.error("[decision-page] send failed:", error);
      // Every other failure the pane says itself (its line for a Send that didn't go).
      if (
        error instanceof Error &&
        error.message === pageWritesWords.notPressed
      ) {
        refusedOn(null, pageWritesWords.notSent);
      }
    } finally {
      sending = false;
    }
  }
</script>

<svelte:window onkeydowncapture={sendUnfocused} />

<!-- The page is the panel's height: its cards scroll in the first row and the foot stands in the second, the panel's full width, its parts on the column's edges, so the foot never stands over a card. A host's docked composer is the page's own bottom padding (its inset). The column and the foot's row stand at one width (`--column-w`, design.css `decision-page-insets`) and the scroller and the foot keep the same gutter for a scrollbar, so the column and the foot's parts share their edges. The column clips (`overflow-clip`, which no script can scroll), so the scroller has nothing to scroll sideways: a frame wider than its well for the frame before its well clips it (a window narrowed), with anything scrolled into view meanwhile, scrolled the column off the foot's edges, the foot standing outside the scroller; under the phone's line, and in the artifact panel (overlay `data-cawco-bare-scroll`, whose page and rail draw no scrollbar beside the glass), neither keeps one and its bar is drawn by nothing (`no-scrollbar`), as a phone draws none in the page's room: a window's scrollbar took 20px of it, so a 390 story stood in a 370 well and lost its last 20px. -->
<main
  class="group/page decision-page-insets ground-below grid h-dvh min-w-0 grid-rows-page-foot pb-page-inset-bottom"
  data-pictured={storyWidth > 0 ? "" : undefined}
  data-slot="decision-page"
  style:--page-w={pageWidth === null ? undefined : `${pageWidth}px`}
  style:--page-room={pageRoom === null ? undefined : `${pageRoom}px`}
>
  <div
    bind:this={scroller}
    class="kit-edge-fade-block min-h-0 overflow-y-auto pt-page-inset-top fold-room-page-inset-foot scroll-pb-page-inset-foot scrollbar-gutter-stable max-phone:no-scrollbar in-data-cawco-bare-scroll:no-scrollbar"
    data-slot="page-scroll"
  >
    <div
      class="mx-auto flex w-full min-w-0 max-w-column-w flex-col gap-groups overflow-clip px-page-in pt-page-in fold-room-groups"
      data-slot="page-column"
    >
      <!-- The page's title: under a panel's head, which names the page by
           this same title (the overlay's `data-cawco-headed`), it is left
           out, so it is never read twice; a setup page keeps its own, which
           is the project's name renamed in place. -->
      <header
        class={[
          "mark-line type-title flex min-w-0 items-start gap-items py-items",
          !setupPage && "in-data-cawco-headed:hidden",
        ]}
        data-slot="page-head"
        dir="auto"
      >
        <span class="mark-cell">
          <img
            alt="Caw"
            height="40"
            src={scheme.now === "dark" ? cawDark : cawLight}
            width="40"
          />
        </span>
        {#if setupPage}
          <!-- A setup page's title is the project's name, renamed in place. -->
          <h1 class="m-0 flex min-w-0 flex-auto type-title text-tx" data-box>
            <SetupTitle drafted={String(props.title ?? "")} />
          </h1>
        {:else}
          <h1
            class="type-title mark-text min-w-0 text-balance text-tx wrap-anywhere"
          >
            {String(props.title ?? "")}
          </h1>
        {/if}
      </header>
      <!-- A write the hub or the bounds refused with no card pressed (a setup's field, a dial): said here, under the title. A card's own is said on the card (Decision.svelte). -->
      <RowFault
        data-slot="page-refused"
        reason={refusal.card === null ? refusal.reason : null}
      />
      {#if !bridge()}
        <Alert variant="warning">
          <AlertDescription>
            Picks are kept only when CawCo shows this page: publish it with <code
              class="type-code wrap-anywhere">artifact_create</code
            >.
          </AlertDescription>
        </Alert>
      {/if}
      {@render renderNode(props.children)}
    </div>
  </div>
  <!-- Its words and Send on one row at a desk; under a finger the count's bar gives way first, then Send wraps under the count. -->
  <footer
    {@attach morph()}
    class="min-w-0 overflow-hidden pt-items fold-room-safe-inset scrollbar-gutter-stable max-phone:no-scrollbar in-data-cawco-bare-scroll:no-scrollbar"
    data-safe-bottom
    data-slot="page-foot"
  >
    <div
      class="mx-auto flex w-full min-w-0 max-w-column-w flex-wrap items-center justify-between gap-items px-page-in"
    >
      <p
        class={[
          "mark-line type-meta num flex min-w-0 grow items-center gap-items text-tx-2",
          setupPage && "invisible",
        ]}
        data-slot="meter"
      >
        {#if waits}
          <!-- Every answer is in and no session has them yet: said, with what they wait for, in the count's place. -->
          <span
            class="min-w-0 text-pretty text-tx"
            data-slot="waits"
            role="status">{notSent(waits)}</span
          >
        {:else if spent}
          <!-- Done is a state, told as one, in the count's place: all is answered and sent, so the count has nothing left to say. -->
          <span
            class="mark-line type-label flex items-center mark-inside"
            data-box
            data-slot="sent"
            role="status"
          >
            <IconTick />{decisionsWords.sent}
          </span>
        {:else}
          <span class="shrink-0"
            ><MorphText steady text={String(count)} /> of {ids.length} picked</span
          >
          <span class="w-0 max-w-30 grow" data-box data-slot="meter-bar">
            <Progress aria-hidden="true" max={ids.length || 1} value={count} />
          </span>
        {/if}
      </p>
      <!-- Spent, Send keeps its room, unseen, until a pick changes: nothing moves, and on a phone the page's next act stands there (DecisionFoot). -->
      <span class={spent ? "invisible" : undefined} data-box data-slot="send">
        <Button
          primary={permanent ? undefined : primary}
          aria-keyshortcuts="Meta+Enter Control+Enter"
          data-cawco-send
          data-send
          disabled={!bridge()}
          onclick={() => send("page-send")}
          pending={sending}
          size={coarse.current ? "lg" : "default"}
          ><PendingContent
            icon={IconSend}
            label={sendLabel}
            pending={sending}
          /><KbdGroup aria-hidden="true" data-box
            ><Kbd name={modifier} reach="keyboard" /><Kbd
              name="↵"
              reach="keyboard"
            /></KbdGroup
          ></Button
        >
      </span>
    </div>
  </footer>
  <p aria-live="polite" class="sr-only" data-slot="page-said">{said}</p>
</main>
