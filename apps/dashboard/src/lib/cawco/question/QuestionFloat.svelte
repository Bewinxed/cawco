<script lang="ts">
  /**
   * An agent's question about one element of the screen it is building
   * (tsk-699, shaping), asked on a preview of that screen: the element is
   * lit where it stands (AskedRing), and the question
   * floats beside it pointing at it, as a tour's step points at the element
   * it is about: the kit's float drawn with its arrow (Popover `arrow`),
   * standing on the element by CSS anchor positioning (anchored.svelte.ts),
   * never over it. On a page too narrow for it, it is the kit's bottom
   * sheet. Only his press on Pick answers it.
   *
   * The float holds the one-line question, its options and the pick. The
   * agent lays the options out from what they are (the question's
   * `shape`); he is never handed the arrangement to choose:
   * - pictures (`pictures`): each option the element as it would be, a
   *   small live render in its well (OptionShown), side by side;
   * - in place (`inPlace`): the kit's option chips, each with its digit,
   *   switching the real element on the page at once;
   * - words (`words`): the kit's option rows, each its name and what
   *   picking it does, its digit at its end.
   *
   * Several waiting are a walk: the count stands at the question's end,
   * and Pick opens the next one on its own element. One whose element is
   * gone stands at the place it stood, or at the page's top, and says what
   * it was about.
   */
  import { plainReferences } from "@cawco/core/reference-faces";
  import { decisionsWords } from "@cawco/core/words/decisions";
  import { elementAskWords } from "@cawco/core/words/element-asks";
  import { untrack } from "svelte";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import { BarGlass, BarItem } from "#lib/components/ui/bar-glass/index.js";
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import * as Drawer from "#lib/components/ui/drawer/index.js";
  import { Kbd } from "#lib/components/ui/kbd/index.js";
  import {
    OptionGroup,
    OptionGroupItem,
    OptionShown,
    OptionWords,
    optionDescribedBy,
    tileTracks,
  } from "#lib/components/ui/option-group/index.js";
  import * as Popover from "#lib/components/ui/popover/index.js";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import { IconClose } from "#lib/icons.js";
  import { frameObserver, frameSize } from "#lib/platform/frame-observer.js";
  import { motionOk, numberOf } from "#lib/platform/motion/curves.svelte.js";
  import AskedWords from "../AskedWords.svelte";
  import AskedRing from "./AskedRing.svelte";
  import { fadeAcross } from "./fade-across";
  import type { Question, QuestionWalk } from "./questions.svelte";

  const primary = claimPrimary();

  let {
    walk,
  }: {
    /** The questions waiting on the page, and the page they ask about. */
    walk: QuestionWalk;
  } = $props();

  const uid = $props.id();

  const open = $derived(walk.open);
  /** What he picked for the open question; undefined while it is asked. */
  const answer = $derived(walk.answer);
  const value = $derived(open ? [answer ?? walk.worn[open.about] ?? ""] : []);
  const nameOf = (one: string) =>
    open?.choices.find((choice) => choice.value === one)?.name ?? one;
  function moved(next: string[]) {
    if (next[0] !== undefined) {
      walk.choose(next[0]);
    }
  }

  /** What the float stands on: the element asked about, else the place it asks at. */
  const anchor = $derived(open?.anchor ?? "");
  /**
   * The element's own block (its card, its row), when it has one narrower
   * than the page: the float stands under it first, so it covers none of
   * what is judged with the element, its arrow still on the element; else
   * under the element itself. Where under does not hold it, it stands
   * beside the element (`beside`: its end side, then its start, its top on
   * the element's), and over the block or the element only where neither
   * side holds it.
   */
  const ownBlockAt = $derived(open?.block?.() ?? null);

  /**
   * Whether the question is the bottom sheet: the page it asks about is
   * too narrow for the float to stand beside an element whole (its reading
   * measure and the gutter it keeps each side), read from the page's own
   * width as it changes, at whatever width the preview stands.
   */
  $effect(() => {
    const page = anchor
      ? document.querySelector(anchor)?.closest("[data-ask-page]")
      : null;
    if (!page) {
      return;
    }
    let width = 0;
    const sized = frameObserver(
      () => {
        const least =
          numberOf("--spacing-measure") + 2 * numberOf("--spacing-groups");
        walk.docked = width < least;
      },
      {
        read: () => {
          width = page.clientWidth;
        },
      }
    );
    sized.observe(page);
    return () => sized.disconnect();
  });
  const docked = $derived(walk.docked);

  /** How the pictures stand where each shows the element at its own size: side by side, else one a row; null where neither can. */
  type Fit = "side" | "stacked" | null;

  /**
   * Whether each option's picture can show the element at its own size,
   * from the float's room and the asked element's width on the page: each
   * picture is its tile's share of the float less its frame and its well
   * (option-group `tileTracks`).
   */
  function fitIn(room: number, count: number, element: Element): Fit {
    const gap = numberOf("--spacing-items");
    // The frame's inset and its well's, two rungs of the ladder in the card.
    const inset =
      2 * (numberOf("--spacing-items") + numberOf("--spacing-inside"));
    const share = (room - (count - 1) * gap) / count;
    const { width } = element.getBoundingClientRect();
    if (
      share >= numberOf("--spacing-tile-picture-compact") &&
      width <= share - inset
    ) {
      return "side";
    }
    // One a row only for an element well narrower than the float: one as
    // wide as it is better judged where it stands than as a copy of itself
    // the same size under it.
    return width <= (room - inset) / 2 ? "stacked" : null;
  }

  /**
   * What the open question reads once its float or sheet is laid out: how
   * its pictures fit, and, docked, how far the page scrolls to stand the
   * lit element in the middle of the clear room over the sheet (its top
   * never above that room's).
   */
  function readFor(body: HTMLElement, at: string, count: number) {
    const element = document.querySelector(at);
    if (!element) {
      return null;
    }
    const fit = fitIn(body.clientWidth, count, element);
    const sheet = body.closest<HTMLElement>("[data-slot='drawer-content']");
    const page = element.closest("[data-ask-page]");
    if (!(sheet && page)) {
      return { fit, scroll: 0 };
    }
    const gutter = numberOf("--spacing-items");
    const ring = numberOf("--spacing-inside") + numberOf("--focus-ring-w");
    const frame = page.getBoundingClientRect();
    const box = element.getBoundingClientRect();
    const top = frame.top + gutter;
    const clear = frame.bottom - sheet.offsetHeight - gutter;
    const scroll = Math.min(
      (box.top + box.bottom) / 2 - (top + clear) / 2,
      box.top - ring - top
    );
    return { fit, scroll };
  }

  /** The open question's read, as last laid out. */
  let read = $state<ReturnType<typeof readFor>>(null);
  const pictures = $derived(read?.fit ?? null);

  function readOf(question: Question) {
    return frameSize(
      (body: HTMLElement) =>
        readFor(body, question.anchor, question.choices.length),
      (next) => {
        read = next;
        if (next && Math.abs(next.scroll) >= 1) {
          walk.page.scrollBy(question, next.scroll, motionOk.current);
        }
      }
    );
  }

  /**
   * How the open question's options are laid out: as the agent asked,
   * but a question whose pictures can't each show the element at its own
   * size, side by side or one a row (a headline on a phone), switches the
   * element on the page instead, where it is judged as it really stands.
   */
  const layout = $derived(
    open?.shape === "pictures" && pictures === null ? "inPlace" : open?.shape
  );

  /** How far the float stands off what it asks about: its arrow's tip a step past the lit ring. */
  let sideOffset = $state(0);

  /**
   * With less motion the float does not glide to the next element: a still
   * copy of it fades out at the element it leaves while it fades in at the
   * next (fade-across.ts), copied before the next question is drawn.
   */
  let surface = $state<HTMLElement | null>(null);
  let left = "";
  let leaving: (() => void) | null = null;
  $effect.pre(() => {
    const at = anchor;
    untrack(() => {
      const layer = surface?.parentElement;
      const from = left === "" ? null : document.querySelector(left);
      if (layer && from && left !== at && !motionOk.current && !docked) {
        leaving = fadeAcross(layer, from);
      }
      left = at;
    });
  });
  $effect(() => {
    if (anchor) {
      untrack(() => {
        leaving?.();
        leaving = null;
      });
    }
  });
  $effect(() => {
    sideOffset = numberOf("--spacing-items");
  });

  // Beside the page, each question opens with what it stands on in view, a
  // third of the way down, so its float has the room under it; docked, the
  // sheet's read scrolls it (`readFor`).
  const openKey = $derived(open?.about);
  $effect(() => {
    if (openKey !== undefined && !docked) {
      untrack(() => {
        const question = walk.open;
        if (question) {
          walk.page.show(question);
        }
      });
    }
  });
</script>

{#snippet keycap(digit: number)}
  <Kbd aria-hidden="true" data-box look="keycap" reach="keyboard">{digit}</Kbd>
{/snippet}

{#snippet head(question: Question)}
  <div class="flex min-w-0 flex-col gap-inside">
    <!-- The head's end holds Answer later, as a sheet's head ends on its
         Close: the questions go away unanswered and wait. -->
    <div class="flex min-w-0 items-center gap-items">
      <div class="flex min-w-0 grow items-baseline justify-between gap-items">
        <p class="m-0 type-label text-balance text-tx" id="{uid}-question">
          <AskedWords text={question.question} />
        </p>
        {#if walk.walk.length > 1}
          <span
            class="flex-none type-meta text-tx-2 tabular-nums"
            data-slot="question-count"
            >{elementAskWords.count(walk.at + 1, walk.walk.length)}</span
          >
        {/if}
      </div>
      <BarGlass form="group">
        <BarItem
          data-slot="question-away"
          icon={IconClose}
          label={elementAskWords.answerLater}
          onclick={() => walk.page.away()}
        />
      </BarGlass>
    </div>
    {#if question.gone}
      <p class="m-0 type-meta text-pretty text-tx-2" data-slot="question-gone">
        {question.gone}
      </p>
    {/if}
  </div>
{/snippet}

{#snippet recommendedBadge()}
  <Badge variant="brand"><span>{decisionsWords.recommended}</span></Badge>
{/snippet}

{#snippet options(question: Question)}
  {#if layout === "pictures"}
    <OptionGroup
      aria-labelledby="{uid}-question"
      class="w-full"
      layout="tiles"
      readonly={answer !== undefined}
      rows="shown"
      style="--tiles-cols: {tileTracks(
        pictures === 'stacked' ? 1 : question.choices.length,
        'var(--spacing-tile-picture-compact)'
      )}; --tiles-cols-phone: var(--tiles-cols)"
      bind:value={() => value, moved}
    >
      {#each question.choices as one, at (one.value)}
        <OptionShown digit={at + 1} value={one.value}>
          {#snippet picture()}
            <div class={wellVariants({ class: "grid place-items-center" })}>
              {@render question.picture?.(one.value)}
            </div>
          {/snippet}
          <span class="flex min-w-0 items-baseline gap-x-items type-label">
            {@render keycap(at + 1)}<span class="min-w-0">{one.name}</span
            >{#if one.recommended}{@render recommendedBadge()}{/if}
          </span>
        </OptionShown>
      {/each}
    </OptionGroup>
  {:else if layout === "inPlace"}
    <!-- The keycap ends each chip as the second of its marks, as an ask's
         option chips wear it (Prompt.svelte). -->
    <OptionGroup
      aria-labelledby="{uid}-question"
      class="min-w-0 grow basis-0"
      readonly={answer !== undefined}
      bind:value={() => value, moved}
    >
      {#each question.choices as one, at (one.value)}
        <OptionGroupItem digit={at + 1} value={one.value}>
          <span class="min-w-0">{one.name}</span
          >{#if one.recommended}{@render recommendedBadge()}{/if}<span
            class="mark-icon coarse:hidden"
            data-box>{@render keycap(at + 1)}</span
          >
        </OptionGroupItem>
      {/each}
    </OptionGroup>
  {:else}
    <OptionGroup
      aria-labelledby="{uid}-question"
      layout="list"
      readonly={answer !== undefined}
      bind:value={() => value, moved}
    >
      {#each question.choices as one, at (one.value)}
        <OptionGroupItem
          aria-describedby={optionDescribedBy(`${uid}-${at}`, one)}
          aria-labelledby="{uid}-{at}-label"
          digit={at + 1}
          value={one.value}
        >
          <OptionWords
            id="{uid}-{at}"
            label={one.name}
            line={one.line}
            recommended={one.recommended}
          /><span class="mark-cell coarse:hidden" data-slot="option-end"
            >{@render keycap(at + 1)}</span
          >
        </OptionGroupItem>
      {/each}
    </OptionGroup>
  {/if}
{/snippet}

{#snippet pickButton()}
  <Button
    class="ms-auto flex-none"
    label={elementAskWords.pick}
    onclick={() => walk.pick()}
    size="sm"
    {primary}
  />
{/snippet}

{#snippet foot(question: Question)}
  <!-- A line that can't stand beside Pick at a reading width takes its own
       row over it; Pick keeps the row's end. -->
  <div class="flex min-w-0 flex-wrap items-baseline gap-items">
    {#if answer !== undefined}
      <span class="type-meta text-tx-2" role="status"
        >{elementAskWords.picked(nameOf(answer))}</span
      >
    {:else}
      {#if question.line}
        <span class="min-w-0 grow basis-1/2 type-meta text-pretty text-tx-2"
          >{question.line}</span
        >
      {/if}
      {@render pickButton()}
    {/if}
  </div>
{/snippet}

{#snippet body(question: Question)}
  <div
    class="flex min-w-0 flex-col gap-items"
    data-slot="question"
    {@attach readOf(question)}
  >
    {@render head(question)}
    {#if layout === "inPlace" && !question.line && answer === undefined}
      <!-- Pick stands at the chips' end, on their last line, so no row
           holds it alone. -->
      <div class="flex min-w-0 items-end gap-items">
        {@render options(question)}
        {@render pickButton()}
      </div>
    {:else}
      {@render options(question)}
      {@render foot(question)}
    {/if}
  </div>
{/snippet}

{#if open && answer === undefined && open.gone === undefined && !open.whole}
  <!-- The lit ring on what it asks about, travelling with the walk. -->
  <AskedRing at={anchor} />
{/if}

{#if open && docked}
  <!-- On a page too narrow for the float it is the kit's bottom sheet, docked to the
       screen's foot and not modal, so the page above stays live: the page
       scrolls the lit element into the clear room over it, its ring alone
       marking it, as phone sheets do. Only Pick answers the question, so
       the sheet stays until then. Its own bar is the question's head. -->
  <Drawer.Root dismissible={false} open>
    <Drawer.Content
      fixed
      modal={false}
      onOpenAutoFocus={(event: Event) => event.preventDefault()}
      ownHead
      title={plainReferences(open.question)}
      trapFocus={false}
    >
      {@render body(open)}
    </Drawer.Content>
  </Drawer.Root>
{:else if open}
  <!-- It points at what it asks about, as a tour's step does: the kit's
       float drawn with its arrow (Popover `arrow`), standing under the
       element by CSS anchor positioning (anchored.svelte.ts), its start on
       the element's, its arrow's tip a step past the lit ring; where there
       is no room under it, the platform's own fallbacks turn it over or to
       a side, whole inside the page. Its width by what it holds: the
       reading measure, the kit panel for rows of words. -->
  <Popover.Root open>
    <Popover.Content
      bind:ref={surface}
      align="start"
      arrow
      class={open.shape === "words" ? undefined : "w-measure max-w-layer-room"}
      customAnchor={ownBlockAt ?? anchor}
      pointsAt={ownBlockAt ? anchor : undefined}
      beside
      escapeKeydownBehavior="ignore"
      forceMount
      interactOutsideBehavior="ignore"
      onOpenAutoFocus={(event) => event.preventDefault()}
      glides
      side="bottom"
      {sideOffset}
      trapFocus={false}
      width={open.shape === "words" ? "panel" : undefined}
    >
      {@render body(open)}
    </Popover.Content>
  </Popover.Root>
{/if}
