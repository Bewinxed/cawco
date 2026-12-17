<script lang="ts">
  /**
   * A comment's pin on a previewed page with its thread's card, in one of
   * two looks (PinCardLooks.stories.ts), for the owner's pick:
   * - `poured`: the card as the pane stands it today (PreviewPane): poured
   *   out of its pill as one outline (PinFloat), and on a phone the well's
   *   bottom sheet (ThreadSheet).
   * - `popover`: the pin its own mark, its card the kit's popover on it,
   *   one level above the page, as every card the app opens; on a phone
   *   the same bottom sheet.
   * The card, the pin, the thread and the reply are the product's; the page
   * under them and the thread's words are this file's.
   */
  import type { Pin, ThreadEntry } from "@cawco/core/comments/model";
  import { CLAUDE } from "@cawco/core/harness/claude";
  import { named } from "@cawco/core/named";
  import { untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { Elevated } from "#lib/components/ui/elevated/index.js";
  import * as Popover from "#lib/components/ui/popover/index.js";
  import { PHONE_QUERY } from "#lib/hooks/is-mobile.svelte.js";
  import { frameSize } from "#lib/platform/frame-observer.js";
  import { tokensOn } from "#lib/platform/motion/curves.svelte.js";
  import { track } from "#lib/platform/track.js";
  import { ComposerDraft } from "../transcript/composer-draft.svelte";
  import PinCard from "./PinCard.svelte";
  import PinFloat from "./PinFloat.svelte";
  import PinMark, { markState } from "./PinMark.svelte";
  import type { Box } from "./pin-place.svelte";
  import ThreadSheet from "./ThreadSheet.svelte";

  let {
    look = "poured",
    play = "open",
    reply = "",
    slowed = false,
    again = 0,
  }: {
    /** How the card stands on its pin. */
    look?: "poured" | "popover";
    /** `open` stands open; `opens` and `closes` play that move as the story starts, and again on each press of Play again. */
    play?: "open" | "opens" | "closes";
    /** Words typed in the reply. */
    reply?: string;
    /** The motion clock slowed (`--duration-slow` as `SLOWED`), so a still catches a move early on. */
    slowed?: boolean;
    /** Play again's presses. */
    again?: number;
  } = $props();

  const AT = "2026-12-17T08:40:00.000Z";
  const at = (minutes: number) =>
    new Date(Date.parse(AT) + minutes * 60_000).toISOString();
  const THREAD: ThreadEntry[] = [
    {
      id: "e1",
      by: "person",
      text: "The annual price wraps onto two lines at 1280. Keep it on one line beside the per-month figure.",
      at: at(0),
      sentAt: at(0),
    },
    {
      id: "e2",
      by: "agent",
      text: "The price and its period now share one line down to 1180px, and the period drops under the price below that. The Team card's badge moved up so the three prices stand on one baseline.",
      at: at(6),
    },
    {
      id: "e3",
      by: "person",
      text: "Better. The per-seat line still sits a pixel low next to the price.",
      at: at(11),
      sentAt: at(11),
    },
  ];
  const pin: Pin = {
    anchor: { element: "plan-pro-price" },
    at: AT,
    by: "person",
    elements: [],
    id: "p-4",
    kind: "comment",
    number: 4,
    sentAt: at(11),
    seenAt: "9999",
    thread: THREAD,
  };

  const draft = new ComposerDraft({ byReference: true });
  $effect.pre(() => {
    draft.text = reply;
  });

  /** How long a slow move takes while `slowed`: long enough that a still frame lands early in it. */
  const SLOWED = "40s";
  // The root's motion token, slowed for this frame and given back as it
  // goes, the motion clock told to read its tokens again each time
  // (curves.svelte.ts `tokensOn`), so the pour runs at the new length.
  $effect(() => {
    if (!slowed) {
      return;
    }
    const root = document.documentElement;
    root.style.setProperty("--duration-slow", SLOWED);
    tokensOn(root);
    return () => {
      root.style.removeProperty("--duration-slow");
      tokensOn(root);
    };
  });

  const phone = new MediaQuery(PHONE_QUERY);
  let open = $state(untrack(() => play !== "opens"));

  // The move the story plays, as it starts and on each Play again.
  $effect(() => {
    track(again);
    const move = play;
    if (move === "open") {
      open = true;
      return;
    }
    open = move === "closes";
    const timer = setTimeout(() => {
      open = move === "opens";
    }, 400);
    return () => clearTimeout(timer);
  });

  /** What the thread's controls do here: Close closes it; the rest are the pane's. */
  const unheard = {
    ondelete: () => Promise.resolve(),
    onfind: () => undefined,
    onplace: () => undefined,
    onreply: () => undefined,
    onresolve: () => undefined,
    onretry: () => undefined,
  };

  /** The page the pin stands on, its pill and what it stands on, in the page's own px. */
  let seen = $state<{
    room: { w: number; h: number };
    mark: Box;
    box: Box;
    cardW: number;
  } | null>(null);
  const measure = frameSize(
    (node: HTMLElement) => {
      const page = node.getBoundingClientRect();
      const of = (el: Element | null): Box => {
        const r = el?.getBoundingClientRect() ?? page;
        return {
          x: r.left - page.left,
          y: r.top - page.top,
          w: r.width,
          h: r.height,
        };
      };
      return {
        room: { w: node.clientWidth, h: node.clientHeight },
        cardW:
          node.querySelector<HTMLElement>("[data-card-width]")?.offsetWidth ??
          0,
        mark: of(node.querySelector("[data-pin-at]")),
        box: of(node.querySelector("[data-pin-about]")),
      };
    },
    (next) => {
      seen = next;
    }
  );

  let markEl = $state<HTMLElement | null>(null);

  const PLANS = [
    {
      name: "Starter",
      price: "$12",
      seat: "per seat a month, billed yearly",
      lines: ["3 machines", "Sessions kept 30 days", "Email support"],
    },
    {
      name: "Pro",
      price: "$29",
      seat: "per seat a month, billed yearly",
      lines: [
        "Unlimited machines",
        "Sessions kept a year",
        "Routines and tasks",
      ],
    },
    {
      name: "Team",
      price: "$49",
      seat: "per seat a month, billed yearly",
      lines: ["Everything in Pro", "Shared projects", "SSO and audit log"],
    },
  ];
</script>

{#snippet card(sheet: boolean)}
  <PinCard
    agentName={named(CLAUDE.words.name)}
    {draft}
    link="/artifact/pricing-page#pin-4"
    marked
    name="$29"
    {...unheard}
    onclose={() => {
      open = false;
    }}
    parent="Pro plan"
    {pin}
    problem={null}
    session="s-pricing-page"
    {sheet}
  />
{/snippet}

<div
  class="@container relative min-h-200 w-full ground-here"
  data-slot="pin-room"
  {@attach measure}
>
  <!-- The poured card's width, read for the popover's (`--spacing-float-w`):
       the popover stands in the top layer, outside this size container. -->
  <div aria-hidden="true" class="absolute w-float-w" data-card-width></div>
  <!-- The previewed page: a pricing section, as a session's preview shows it. -->
  <section
    class="mx-auto flex max-w-240 flex-col gap-space-6 px-space-6 pt-space-8 max-phone:px-space-4"
  >
    <header class="flex flex-col gap-space-2">
      <h1 class="m-0 type-title text-tx">Plans for every fleet</h1>
      <p class="m-0 max-w-measure type-body text-tx-2">
        Run agents on your own machines. Pay for the seats that use them.
      </p>
    </header>
    <div class="grid grid-cols-3 gap-space-4 max-phone:grid-cols-1">
      {#each PLANS as plan (plan.name)}
        <Elevated look="panel">
          <div class="flex flex-col gap-space-3">
            <h2 class="m-0 type-label text-tx">{plan.name}</h2>
            <div class="flex flex-col">
              {#if plan.name === "Pro"}
                <!-- What the pin stands on, the one element he pressed (the
                     overlay's anchor): the price. -->
                <span class="relative self-start" data-pin-about>
                  <span class="type-kpi text-tx num">{plan.price}</span>
                  <!-- The pin's pointed corner (its tail, bottom-start) on
                       the point he pressed, as the overlay stands it. -->
                  <button
                    class="absolute start-3/4 bottom-1/2 flex cursor-pointer appearance-none border-0 bg-transparent p-0"
                    aria-expanded={open}
                    aria-label="Comment {pin.number}"
                    data-pin-at
                    onclick={() => {
                      open = !open;
                    }}
                    type="button"
                    bind:this={markEl}
                  >
                    <PinMark number={pin.number} state={markState(pin)} />
                  </button>
                </span>
              {:else}
                <span class="type-kpi text-tx num">{plan.price}</span>
              {/if}
              <span class="type-meta text-tx-2">{plan.seat}</span>
            </div>
            <ul
              class="m-0 flex list-none flex-col gap-space-1 p-0 type-body text-tx-2"
            >
              {#each plan.lines as line (line)}
                <li>{line}</li>
              {/each}
            </ul>
          </div>
        </Elevated>
      {/each}
    </div>
  </section>

  {#if phone.current}
    <ThreadSheet
      flush
      label="Comment {pin.number}"
      onclose={() => {
        open = false;
      }}
      {open}
    >
      {@render card(true)}
    </ThreadSheet>
  {:else if look === "poured" && seen}
    <PinFloat
      box={seen.box}
      label="Comment {pin.number}"
      mark={seen.mark}
      {open}
      pin={pin.number}
      room={seen.room}
      slot="pin-card"
    >
      {@render card(false)}
    </PinFloat>
  {:else if look === "popover" && markEl && seen}
    <Popover.Root bind:open>
      <Popover.Content
        align="start"
        aria-label="Comment {pin.number}"
        customAnchor={markEl}
        height="available"
        onOpenAutoFocus={(event) => event.preventDefault()}
        overflow="scroll"
        side="right"
        sideOffset={8}
        gap="snug"
        pad="column"
        stands="step"
        style="--pop-w: {seen.cardW}px"
        width="room"
      >
        {@render card(false)}
      </Popover.Content>
    </Popover.Root>
  {/if}
</div>
