<script lang="ts">
  /**
   * The usage strip, in the rail's footer and, always, under the phone
   * home's status line, drawn as Rings (the owner's double dial): a cell for
   * Claude, then one for opencode, then one per Antigravity model group.
   * Claude's cell is its mark, one ring per account in carrying order (who
   * carries you now first), the time until
   * nothing can carry your new sessions ("3h 10m", "5h+"), and under it who
   * takes over next ("then Work"), or when you're back ("back in 2h 10m").
   * A ring's inner disc is what is left of the account's 5-hour window, its
   * rim what is left of its week, in the account's colour. When the carrying
   * order changes the rings slide to their new places.
   *
   * The whole strip is one control. It opens the relay: the time until
   * Claude stops, who carries you across the next five hours as one bar,
   * and every account as a cell of the dial wall, two across (grouped by
   * organization where one has more than two): its 32px double dial, its
   * name, the time that matters and its week, so one glance says which
   * accounts still have room in the next five hours and this week. Then
   * the way to the Usage page: a popover by the strip
   * with a fine pointer, the house bottom sheet on touch. The
   * strip is 44px in the rail (56px on the phone home) in every state, so
   * nothing around it moves when a reading lands or changes.
   *
   * `lines`: the same control drawn as one line per account on the rows'
   * grid (ui/row's lead column, words, figures): its dial, its name, the
   * share used of the window that binds it, and on a rail wide enough,
   * when that window resets.
   * While the limits are on their way it is the kit's skeleton of rows,
   * never a sentence.
   *
   * Live: the forecast is read whenever the hub says an account moved
   * (usage/forecast.svelte.ts), and the words move on once a minute.
   */
  import { waitWords } from "@cawco/core/words/waits";
  import {
    LogoClaude as ClaudeIcon,
    LogoAntigravity,
  } from "@cawco/icons/marks";
  import { type Component, untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import type { AnchorPair } from "#lib/components/ui/anchored.svelte.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import * as Drawer from "#lib/components/ui/drawer/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import * as Popover from "#lib/components/ui/popover/index.js";
  import rowsBones from "#lib/components/ui/skeleton/bones/kit-rows.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  import { IconKey, IconRefresh, IconSubagents } from "#lib/icons.js";
  import { frameObserver } from "#lib/platform/frame-observer.js";
  import { dur, motionOk } from "#lib/platform/motion/curves.svelte.js";
  import { morph } from "#lib/platform/motion/morph.svelte.js";
  import { reflow } from "#lib/platform/motion/rows.svelte.js";

  import OpenCodeLogo from "./OpenCodeLogo.svelte";
  import { usageStore } from "./stores/usage.svelte";
  import { claudeGap } from "./usage";
  import Figure from "./usage/Figure.svelte";
  import { startForecast, usage } from "./usage/forecast.svelte";
  import Relay from "./usage/Relay.svelte";
  import Rings from "./usage/Rings.svelte";
  import {
    type CellTime,
    type ClaudeRings,
    caption,
    cellTime,
    delegateTip,
    dialTip,
    fmt,
    orgGroups,
    plain,
    type RingAccount,
    shownNames,
    stopFigure,
    stopOf,
    weekLeft,
  } from "./usage/rings";
  import SessionsChip from "./usage/SessionsChip.svelte";
  import WeekMark from "./usage/WeekMark.svelte";
  import Words from "./usage/Words.svelte";

  let {
    variant = "rail",
  }: {
    /**
     * The phone home's strip stands on its own raised card, a size up;
     * `lines` draws a line per account on the rows' grid.
     */
    variant?: "rail" | "home" | "lines";
  } = $props();

  $effect(() => {
    startForecast();
  });

  /** The popover or the sheet stands open. */
  let open = $state(false);
  /**
   * The strip was last pressed with a pointer, not a key. A pointer's open
   * leaves focus on the strip, so no ring lands on the first thing inside
   * (the house ring is for the keyboard); a key's open moves focus in.
   */
  let byPointer = false;
  const pressed = () => {
    byPointer = true;
  };
  const keyed = () => {
    byPointer = false;
  };
  const keepFocus = (event: Event) => {
    if (byPointer) {
      event.preventDefault();
    }
  };
  /** A session was opened from it: it goes away, as a menu does. */
  const putAway = () => {
    open = false;
  };

  const claude = $derived(usage.claude);
  const openCode = $derived(usage.openCode);
  const antigravity = $derived(usage.antigravity);
  const now = $derived(usage.now);

  /**
   * The plans beside Claude's accounts, by provider, each a cell of the Go
   * plan's recipe led by its provider's mark: opencode Go's plan, then each
   * Antigravity model group, named by its scope. `said`: its name read out.
   */
  interface PlanCell {
    mark: Component<{ class?: string }>;
    name: string;
    ring: RingAccount;
    said: string;
  }
  const planGroups = $derived<{ id: string; plans: PlanCell[] }[]>([
    ...(openCode
      ? [
          {
            id: "opencode",
            plans: [
              {
                ring: openCode,
                name: "opencode Go",
                said: "opencode Go",
                mark: OpenCodeLogo,
              },
            ],
          },
        ]
      : []),
    ...(antigravity.length > 0
      ? [
          {
            id: "antigravity",
            plans: antigravity.map((ring) => ({
              ring,
              name: ring.name,
              said: `Antigravity · ${ring.name}`,
              mark: LogoAntigravity,
            })),
          },
        ]
      : []),
  ]);
  const plans = $derived(planGroups.flatMap((group) => group.plans));
  /** A plan's cell by its ring's id; none for a Claude account. */
  const planOf = (id: string) => plans.find((plan) => plan.ring.id === id);
  const shown = $derived(Boolean(claude || plans.length > 0));

  /** The lines' rows (`lines`): Claude's accounts in carrying order, then each plan. */
  const lineRings = $derived([
    ...(claude?.accounts ?? []).map((ring) => ({ ring, name: nameOf(ring) })),
    ...plans.map((plan) => ({ ring: plan.ring, name: plan.name })),
  ]);
  /** The strip trigger's look in each variant. */
  const LOOKS = {
    rail: "strip",
    home: "strip-home",
    lines: "strip-lines",
  } as const;
  /** The share used of the window that binds an account, in whole percent. */
  const usedOf = (ring: RingAccount): number =>
    ring.state === "limit" ? 100 : Math.round(100 - (ring.binds?.left ?? 100));
  /** How long until that window resets; at its limit, until it is back. */
  const resetOf = (ring: RingAccount): string | null => {
    const at =
      ring.state === "limit" ? ring.backAt : (ring.binds?.resetsAt ?? null);
    return at === null ? null : fmt(Math.max(0, at - now));
  };

  /** Touch, or a phone's width: the limits open in the house bottom sheet. */
  const touch = new MediaQuery(
    "(hover: none), (pointer: coarse), (max-width: 640px)"
  );

  // ── the dial wall ──
  /** An organization's cells under its name, or (null) the ungrouped ones. */
  interface WallBlock {
    cells: RingAccount[];
    /** Its head: the organization's name, "Other" under groups, or none. */
    head: string | null;
    org: string | null;
  }
  /** The ungrouped accounts' head, where a group's head stands above. */
  const OTHER = "Other";
  /**
   * The moment the wall ranks at: the last reading's, so the minute moving
   * on, which shortens every running account's time but no idle one's,
   * never reorders the cells.
   */
  let rankedAt = $state(untrack(() => usage.now));
  $effect.pre(() => {
    if (usage.cause === "data") {
      rankedAt = usage.now;
    }
  });
  /** What is left of the window that binds an account: the tie-break. */
  const roomOf = (ring: RingAccount): number =>
    (ring.bind === "week" ? ring.week?.left : ring.w5?.left) ?? 0;
  /**
   * The time each cell says first: the latest forecast stop first ("5h+
   * left" before any time), ties to the most room; accounts at their limit
   * last, the one back soonest first; then the carrying order. Read across
   * a row, the times run down.
   */
  const ranked = (accounts: RingAccount[], c: ClaudeRings): RingAccount[] => {
    const stop = (ring: RingAccount) =>
      stopOf(ring, c, rankedAt) ?? Number.POSITIVE_INFINITY;
    return [...accounts].sort((a, b) => {
      const limitA = a.state === "limit";
      const limitB = b.state === "limit";
      if (limitA !== limitB) {
        return limitA ? 1 : -1;
      }
      if (limitA) {
        return (
          (a.backAt ?? Number.POSITIVE_INFINITY) -
          (b.backAt ?? Number.POSITIVE_INFINITY)
        );
      }
      return stop(b) - stop(a) || roomOf(b) - roomOf(a);
    });
  };
  /**
   * Claude's accounts as blocks, each ranked by its time and starting its
   * own row: an organization's under its name, then the ungrouped ones,
   * under "Other" where a group stands above them.
   */
  const wall = $derived.by((): WallBlock[] => {
    if (!claude) {
      return [];
    }
    const groups = orgGroups(claude.accounts);
    return groups.map((group, i) => ({
      org: group.org,
      head: group.org ?? (i > 0 ? OTHER : null),
      cells: ranked(group.accounts, claude),
    }));
  });

  /** The cell a relay band stands for, while the band is hovered or open. */
  let lit = $state<string | null>(null);
  /** The ground a cell's reserve notch takes: the hover wash while lit,
      else the limit wash at its limit (lit wins, as its background does). */
  function groundOf(ring: RingAccount): string | undefined {
    if (ring.id === lit) {
      return "var(--color-ui)";
    }
    if (ring.state === "limit") {
      return "light-dark(color-mix(in oklch, var(--color-red) 6%, transparent), color-mix(in oklch, var(--color-red) 10%, transparent))";
    }
    return undefined;
  }
  /** Where a cell's tooltips open. */
  type TipSide = "top" | "right";
  /**
   * A cell's tooltips cover no cell: with a fine pointer they stand beside
   * the cell's whole row, outside the popover's free edge (its right); in
   * the sheet, which has no free edge, over its head, above the accounts.
   * Their first line names whose they are.
   */
  const sideFor = (): TipSide => (touch.current ? "top" : "right");
  /**
   * The box a cell's tooltips stand on: across the cell's whole wall, along
   * the cell's row; in the sheet, along the accounts' list, whose head it
   * stands over (Tip `anchor`, a pair: kit anchored.svelte.ts).
   */
  const rowOf = (id: string): AnchorPair => {
    const cell = `[data-usage-cell][data-account="${CSS.escape(id)}"]`;
    const wallOf = `[data-slot="wall"]:has(${cell})`;
    return {
      x: wallOf,
      y: touch.current ? `[data-accounts]:has(${cell})` : cell,
    };
  };

  /** Every account by the one name the strip and the popover show it by. */
  const names = $derived(shownNames(claude?.accounts ?? [], openCode));
  const nameOf = (ring: RingAccount): string => {
    const name = names.get(ring.id);
    return name ? `${name.local}${name.domain}` : ring.name;
  };
  /**
   * A cell read out whole, with the words its figures and marks stand for:
   * "design · 5h+ left · week 62% left · 2 sessions · new sessions start
   * here".
   */
  const cellLabel = (
    ring: RingAccount,
    c: ClaudeRings | null,
    name = nameOf(ring)
  ): string => {
    const time = cellTime(ring, c, now);
    const week = weekLeft(ring);
    const sessions = ring.sessions.length;
    let said: string;
    if (time.kind === "back") {
      said =
        time.figure === null
          ? "at its limit"
          : `at its limit, back in ${time.figure}`;
    } else {
      said = `${time.guess ? "about " : ""}${time.figure} left`;
    }
    return [
      name,
      said,
      week === null ? null : `week ${week}% left`,
      sessions > 0
        ? `${sessions} ${sessions === 1 ? "session" : "sessions"}`
        : null,
      c && ring.id === c.delegate?.id ? "delegates start here" : null,
      c && ring.id === c.carry?.id ? "new sessions start here" : null,
    ]
      .filter((part) => part !== null)
      .join(" · ");
  };

  /** One mark's room in the strip: 16px and the 4px between marks. */
  const SLOT = 20;
  /**
   * Where the i-th of n marks starts: a slot apart while they fit, closer
   * (evenly, overlapping if they must) when the strip is narrower than all
   * of them and the digits, so the digits are never the part cut.
   */
  const slotAt = (i: number, n: number): string =>
    n < 2 ? "0px" : `min(${i * SLOT}px, (100% - 16px) * ${i / (n - 1)})`;
  /** The room the marks have in the strip, as laid out (`roomFor`). */
  let marksRoom = $state(Number.POSITIVE_INFINITY);
  /** How many marks stand a slot apart in that room. */
  const marksFit = $derived(Math.max(1, Math.floor((marksRoom + 4) / SLOT)));
  /**
   * The strip's marks: every account while they stand a slot apart, else
   * as many as do, less one place for a "+N" count of the rest. The
   * popover shows them all.
   */
  const stripMarks = $derived.by(() => {
    const all = claude?.accounts ?? [];
    return all.length > marksFit ? all.slice(0, marksFit - 1) : all;
  });
  const stripMore = $derived(
    (claude?.accounts.length ?? 0) - stripMarks.length
  );
  /**
   * The accounts, when they scroll, end on a whole cell or section, never a
   * sliver of one, with the edge fade over that fold: their height is the
   * deepest cell or section foot that fits the room the popover or sheet
   * gives them. When everything fits they take their own height.
   */
  const wholeRows = (node: HTMLElement) => {
    // Folded in the next frame (frameObserver), whatever asked: a resize,
    // rows arriving, the window. The fold is the list's height.
    const foldNow = () => {
      node.style.maxBlockSize = "";
      const room = node.clientHeight;
      if (node.scrollHeight <= room + 1) {
        return;
      }
      // Layout offsets, not drawn boxes: the popover is still scaling in
      // from 0.92 when this first runs, and a transform moves no foot.
      const footOf = (one: HTMLElement) => {
        let top = 0;
        for (
          let at: HTMLElement | null = one;
          at && at !== node;
          at = at.offsetParent instanceof HTMLElement ? at.offsetParent : null
        ) {
          top += at.offsetTop;
        }
        return top + one.offsetHeight;
      };
      const feet = [
        ...node.querySelectorAll<HTMLElement>(
          "[data-flyover-anchor], [data-flyover-edge], .group"
        ),
      ]
        .map(footOf)
        .filter((foot) => foot <= room + 0.5);
      const deepest = Math.max(0, ...feet);
      if (deepest > 0) {
        node.style.maxBlockSize = `${deepest}px`;
      }
    };
    const sizes = frameObserver(foldNow);
    const fold = () => sizes.request();
    const watch = () => {
      sizes.disconnect();
      for (const child of node.children) {
        sizes.observe(child);
      }
    };
    watch();
    const children = new MutationObserver(() => {
      watch();
      fold();
    });
    children.observe(node, { childList: true });
    window.addEventListener("resize", fold);
    return () => {
      sizes.disconnect();
      children.disconnect();
      window.removeEventListener("resize", fold);
    };
  };
  /** Reads the room the marks span is given (it asks for every account's). */
  const roomFor = (node: HTMLElement) => {
    // Read now, and a change in the next frame (frameObserver): the marks
    // that fit are counted from it. Its content box, as laid out.
    const read = () => {
      const style = getComputedStyle(node);
      marksRoom =
        (Number.parseFloat(style.inlineSize) || 0) -
        (Number.parseFloat(style.paddingInlineStart) || 0) -
        (Number.parseFloat(style.paddingInlineEnd) || 0);
    };
    read();
    const sizes = frameObserver(read);
    sizes.observe(node);
    return () => sizes.disconnect();
  };

  /** Why there is nothing to draw: a normal state, never a fake 0%. */
  const limitsRead = $derived(usageStore.usageLimitsRead && usage.read);
  const empty = $derived(
    limitsRead ? "Sign in to see limits" : "Reading limits…"
  );

  /**
   * No limit can be shown once everything is read: the strip says so in one
   * line (`short`), and its popover says why and the one action that fixes
   * it, in the Usage page's words (usage.ts `claudeGap`).
   */
  const gap = $derived(
    !shown && usageStore.usageLimitsRead && usage.read
      ? claudeGap(usageStore.claudeLimits)
      : null
  );

  /** The hub's word for a key or login the provider turned away. */
  const KEY_REFUSED = /^HTTP 40[13]\b/u;

  /**
   * What the list says of a provider with nothing to draw: no machine is
   * signed in to it, or every read failed before any succeeded. Nothing
   * before the first read (an absence not known yet is not claimed).
   */
  function noteOf(
    name: string,
    has: boolean,
    readings: { error?: string | null }[]
  ): string | null {
    if (!usageStore.usageLimitsRead || has) {
      return null;
    }
    const error =
      readings.length === 0
        ? "not signed in"
        : readings.find((reading) => reading.error)?.error;
    if (!error) {
      return null;
    }
    if (error === "not signed in") {
      return `Sign in to ${name} on a machine to see its limits.`;
    }
    if (error === "no reading yet") {
      return `${name}'s limits appear once a session runs.`;
    }
    return KEY_REFUSED.test(error)
      ? `${name} turned the key away. Sign in again on a machine.`
      : `${name}'s limits could not be read: ${error}`;
  }
  const notes = $derived(
    [
      {
        id: "Claude",
        mark: ClaudeIcon,
        text: noteOf(
          "Claude",
          Boolean(claude),
          Object.values(usageStore.claudeLimits)
        ),
      },
      {
        id: "opencode",
        mark: OpenCodeLogo,
        text: noteOf(
          "opencode Go",
          Boolean(openCode),
          Object.values(usageStore.openCodeGoLimits)
        ),
      },
      {
        id: "antigravity",
        mark: LogoAntigravity,
        text: noteOf(
          "Antigravity",
          antigravity.length > 0,
          Object.values(usageStore.agyLimits)
        ),
      },
    ].filter((note) => note.text !== null && !(gap && note.id === "Claude"))
  );

  /** A plan's time in the strip, as its popover cell says it. */
  const planTime = (ring: RingAccount): CellTime => {
    const time = cellTime(ring, null, now);
    return time.kind === "stop" && time.guess
      ? { ...time, figure: `~${time.figure}` }
      : time;
  };
  /** Claude's figure in the strip and the head: the stop, or when it's back. */
  const stop = $derived(claude ? stopFigure(claude, now, nameOf) : null);

  /** The strip read out: what its one control is called. */
  const triggerLabel = $derived.by(() => {
    if (!shown) {
      return `${gap?.short ?? empty}. Show every limit.`;
    }
    const said: string[] = [];
    if (claude && stop) {
      said.push(
        `Claude · ${stop.said} · ${plain(caption(claude, now, nameOf))}`
      );
    }
    for (const plan of plans) {
      said.push(cellLabel(plan.ring, null, plan.said));
    }
    return `${said.join(". ")}. Show every limit.`;
  });

  /**
   * Under reduced motion a mark that changes place fades in at its new
   * place instead of travelling there.
   */
  function slot(node: HTMLElement, first: number) {
    let at = first;
    return {
      update(next: number) {
        if (next !== at && !motionOk.current) {
          node.animate([{ opacity: 0 }, { opacity: 1 }], {
            duration: dur("--duration-base"),
            easing: "linear",
          });
        }
        at = next;
      },
    };
  }
</script>

{#snippet lines()}
  {#if !shown}
    <span class="truncate type-meta text-tx-2">{gap?.short ?? empty}</span>
  {:else}
    <!-- One line per account on the rows' grid (ui/row): the dial in the
         lead column, the name on the text keyline, and at the line's end
         the share used, its figures one column down the lines. The time to
         its reset stands before it once the rail is a small container wide
         (`@xs`); narrower, the name keeps the room and the reset is the
         breakdown's to say. -->
    <span
      data-slot="lines"
      class="@container/rows rows-grid w-full gap-x-space-3 gap-y-space-1"
      style:--row-cols="var(--spacing-lead) minmax(0, 1fr) auto"
    >
      {#each lineRings as line, i (line.ring.id)}
        {@const reset = resetOf(line.ring)}
        <span class="row-cells min-h-row-compact" data-account={line.ring.id}>
          <span class="col-start-1 grid place-items-center"
            ><Rings index={i} reveal ring={line.ring} size={16} /></span
          >
          <span class="col-start-2 min-w-0 truncate type-label"
            >{line.name}</span
          >
          <span
            class="col-start-3 mark-line flex items-center justify-self-end gap-space-3 num type-meta"
          >
            {#if reset}
              <span
                class="hidden items-center gap-space-1 text-tx-2 @xs/rows:inline-flex"
                ><IconRefresh
                  aria-hidden="true"
                  class="size-icon-sm"
                />{reset}</span
              >
            {/if}
            <span
              class="text-tx data-limit:text-danger"
              data-limit={line.ring.state === "limit" || undefined}
              >{usedOf(line.ring)}%</span
            >
          </span>
        </span>
      {/each}
    </span>
  {/if}
{/snippet}

{#snippet face()}
  {#if !(shown || gap || limitsRead)}
    <!-- The limits are on their way: the live dot beside the words. -->
    <span
      class="mark-line flex min-w-0 items-center gap-space-2 type-meta text-tx-2"
      ><LiveDot /><span
        class="min-w-0 overflow-clip text-ellipsis whitespace-nowrap"
        >{empty}</span
      ></span
    >
  {:else if !shown}
    <span class="truncate type-meta text-tx-2">{gap?.short ?? empty}</span>
  {:else}
    <!-- Claude's cell asks for its whole first line and caption, and never
         takes less than its marks and digits; opencode's is as wide as it
         says. Where the rail is too narrow for both, opencode's cell wraps
         onto a second row the strip does not show (it stays in the strip's
         label and the popover), rather than Claude's answer being cut: one
         row of cells, 34px (the first line, 3px, the caption). The clip
         that hides the second row starts --spacing-space-1 above the first, its
         box drawn that much higher and its row put back by as much padding:
         the time's glyphs reach past their 16px line (the label face's
         ascent), and a clip at the line's top cut them (the owner's audit,
         "45m" cut 1px). -->
    <span
      class="-mt-space-1 flex h-10 min-w-0 flex-1 flex-wrap gap-x-space-2 overflow-clip pt-space-1 group-variant-home/strip:gap-x-space-6"
    >
      {#if claude}
        <span
          class="flex h-9 flex-auto flex-col justify-center gap-space-1"
          data-cell="claude"
        >
          <span
            class="flex h-icon-md min-w-0 items-center gap-space-2 whitespace-nowrap"
          >
            <span
              data-slot="mark"
              aria-hidden="true"
              class="inline-flex size-space-4 flex-none overflow-hidden rounded-xs"
              ><ClaudeIcon class="size-full" /></span
            >
            <!-- The marks are the part of line 1 that gives: they ask for a
                 slot each and shrink to one mark's width, the marks closing
                 up inside (slotAt), so the Claude mark and the digits always
                 stand whole inside the cells' clip. -->
            <span
              class="relative h-icon-md min-w-icon-md shrink grow-0"
              data-strip-marks
              style:flex-basis="{claude.accounts.length * SLOT - 4}px"
              {@attach roomFor}
            >
              {#each stripMarks as ring, i (ring.id)}
                <span
                  data-slot="slot"
                  class="absolute top-0 grid transition-[inset-inline-start] duration-(--duration-base) ease-in-out motion-reduce:transition-off"
                  style:inset-inline-start={slotAt(
                    i,
                    stripMarks.length + (stripMore > 0 ? 1 : 0)
                  )}
                  use:slot={i}
                >
                  <Rings index={i} reveal {ring} size={16} />
                </span>
              {/each}
              {#if stripMore > 0}
                <!-- The rest, counted: the popover shows every one. "+N":
                     the accounts past what stands a slot apart, in meta. -->
                <span
                  data-slot="slot"
                  data-more
                  class="absolute top-0 grid h-icon-md min-w-icon-md place-items-center type-meta num text-tx-2 transition-[inset-inline-start] duration-(--duration-base) ease-in-out motion-reduce:transition-off"
                  data-strip-more
                  style:inset-inline-start={slotAt(
                    stripMarks.length,
                    stripMarks.length + 1
                  )}>+{stripMore}</span
                >
              {/if}
            </span>
            <!-- Nothing can carry you now: when an account is back, after
                 the refresh mark, as Go's cell beside it says its own. -->
            {#if stop?.back}
              <span
                aria-hidden="true"
                class="inline-grid flex-none text-tx-2"
                data-strip-back><IconRefresh class="size-icon-sm" /></span
              >
            {/if}
            <!-- The strip's time: its line here, the figure face on its own
                 span (`mono-figure`). -->
            <span
              class="flex-none font-sans text-base leading-icon-md font-medium num text-tx data-muted:text-tx-2"
              data-muted={claude.stale !== null || undefined}
              data-strip-digits
              ><span class="mono-figure"
                ><Figure text={stop?.figure ?? ""} /></span
              ></span
            >
          </span>
          <!-- One line. Its whole width is what the cell asks for, but it
               may break anywhere, so it never holds the cell wider than the
               marks and digits: only when the rail cannot fit it at all does
               it end in an ellipsis. -->
          <span
            class="line-clamp-1 line-clamp-std-1 min-w-0 font-sans text-sm leading-4 font-normal num wrap-anywhere text-tx-2 [&_b]:text-tx"
            data-next={claude.next?.id}
            data-strip-caption
            ><Words parts={caption(claude, now, nameOf)} /></span
          >
        </span>
      {/if}
      {#each planGroups as group (group.id)}
        {#each group.plans as plan (plan.ring.id)}
          {@const time = planTime(plan.ring)}
          {@const week = weekLeft(plan.ring)}
          {@const Mark = plan.mark}
          <span
            class="flex h-9 flex-none flex-col justify-center gap-space-1"
            data-cell={group.id}
          >
            <span
              class="flex h-icon-md min-w-0 items-center gap-space-2 whitespace-nowrap"
            >
              <span
                data-slot="mark"
                aria-hidden="true"
                class="inline-flex size-space-4 flex-none overflow-hidden rounded-xs"
                ><Mark class="size-full" /></span
              >
              <Rings reveal ring={plan.ring} size={16} />
              <!-- As its popover cell says it: how long it lasts, or at its
                 limit the refresh mark and when it's back: 12px, Solar
                 duotone, muted. -->
              {#if time.kind === "back"}
                <span aria-hidden="true" class="inline-grid flex-none text-tx-2"
                  ><IconRefresh class="size-icon-sm" /></span
                >
              {/if}
              <span
                class="flex-none font-sans text-base leading-icon-md font-medium num text-tx"
                data-strip-go-time
                ><span class="mono-figure"
                  ><Figure text={time.figure ?? ""} /></span
                ></span
              >
            </span>
            {#if week !== null}
              <!-- mark-line: one clamped line of text; the week ring stands in
                 it on vertical-align: middle, the x-height's middle -->
              <span
                class="line-clamp-1 line-clamp-std-1 min-w-0 font-sans text-sm leading-4 font-normal num wrap-anywhere text-tx-2 [&_b]:text-tx"
                data-strip-go-week
                ><WeekMark ring={plan.ring} />
                <span class="mono-figure">{week}%</span></span
              >
            {/if}
          </span>
        {/each}
      {/each}
    </span>
  {/if}
{/snippet}

{#snippet dial(
  ring: RingAccount,
  c: ClaudeRings | null,
  shown: string,
  side: TipSide
)}
  <!-- The 32px double dial (its disc the 5-hour limit, its rim the week),
       its own key: resting on it or a tap says whose it is and what each
       limit has left, opening to the side that covers the fewest cells. -->
  {@const tip = dialTip(ring, c, now)}
  <!-- The dial, centred on the two lines, the wall's space-1 gap before the
       status slot: the slot's marks still stand clear of the ring's ink, the
       ring curving away from its box at the second line's height. Every
       dial is its tooltip's trigger: a bare button, the ring itself. -->
  <span class="col-1 row-span-2 row-start-1 grid self-center">
    <Tip anchor={rowOf(ring.id)} label={tip} {side} tap title={shown}>
      {#snippet children(props)}
        <button
          {...props}
          aria-label="{shown}: {tip}"
          class="select-none grid cursor-help rounded-pill border-none border-current bg-transparent p-0"
          data-dial-tip
          data-stale-ring={ring.state === "stale" ? "" : undefined}
          type="button"
        >
          <Rings {ring} size={32} />
        </button>
      {/snippet}
    </Tip>
  </span>
{/snippet}

{#snippet lineTwo(ring: RingAccount, time: CellTime, side: TipSide)}
  <!-- The second line on its own tracks: the status slot (a guess's tilde,
       or at its limit the refresh mark, said whole on a rest or a tap), the
       time, a figure alone, then the week's mark and what is left of it. -->
  {#if time.kind === "back"}
    {@const tip =
      time.figure === null
        ? "At its limit."
        : `At its limit. Back in ${time.figure}.`}
    <Tip anchor={rowOf(ring.id)} label={tip} {side} tap>
      {#snippet children(props)}
        <!-- The status slot, before every time: a guess's tilde against the
             time, or at its limit the refresh mark (12px, Solar duotone,
             muted); empty otherwise. -->
        <span
          data-usage-meter-glyph
          {...props}
          aria-label={tip}
          class="col-2 row-2 inline-grid self-center justify-self-box-end text-tx-2"
          data-status-slot
          role="img"
          ><IconRefresh aria-hidden="true" class="size-icon-sm" /></span
        >
      {/snippet}
    </Tip>
  {:else if time.guess}
    <span
      class="mono-figure col-2 row-2 self-center justify-self-box-end text-sm leading-base text-tx-2"
      data-status-slot>~</span
    >
  {/if}
  <!-- The second line: the time, then the week's share, each a figure alone
       in the figure face (mono-figure), never wrapping; the time a step
       stronger than the week; a guess stays muted. -->
  <span
    data-slot="time"
    class="col-3 row-2 type-meta whitespace-nowrap text-tx data-guess:text-tx-2"
    data-guess={(time.kind === "stop" && time.guess) || undefined}
    data-time
  >
    {#if time.figure}
      <span class="mono-figure">{time.figure}</span>
    {/if}
  </span>
  {@const week = weekLeft(ring)}
  {#if week !== null}
    <!-- The week's mark at its slot's start, centred on the line; the share
         end-aligned on a width that holds "100%". -->
    <span class="col-4 row-2 grid self-center" data-week-mark
      ><WeekMark {ring} /></span
    >
    <span
      class="col-5 row-2 justify-self-box-end type-meta whitespace-nowrap text-tx-2"
      data-week
      ><span class="mono-figure inline-block min-w-ch-4 text-end">{week}%</span
      ></span
    >
  {/if}
{/snippet}

{#snippet sessionsChip(ring: RingAccount, shown: string)}
  {#if ring.sessions.length > 0}
    <!-- The count, 16px. Its touch area reaches the full 44px up and down,
         and space-5 / 2 to either side: a count in the last column stays
         inside the wall's padding, so the accounts never scroll sideways. -->
    <span class="ms-auto grid" style:--hit-gap-x="var(--spacing-space-4)">
      <SessionsChip
        account={ring.name}
        name={shown}
        onopen={putAway}
        sessions={ring.sessions}
      />
    </span>
  {/if}
{/snippet}

{#snippet cell(ring: RingAccount, c: ClaudeRings | null, side: TipSide)}
  <!-- The carrier's hairline ring says, on a rest or a tap, that new
       sessions start there. -->
  {#if c && ring.id === c.carry?.id}
    <Tip anchor={rowOf(ring.id)} label="New sessions start here" {side} tap>
      {#snippet children(props)}
        {@render cellBody(ring, c, side, props)}
      {/snippet}
    </Tip>
  {:else}
    {@render cellBody(ring, c, side, {})}
  {/if}
{/snippet}

{#snippet cellBody(
  ring: RingAccount,
  c: ClaudeRings | null,
  side: TipSide,
  props: Record<string, unknown>
)}
  <!-- A cell of the dial wall, one row on its wall column's five tracks
       (subgrid): the dial on both lines; its name on the first (the Go
       plan's led by its mark), the delegates' mark after it where new
       delegates start, the sessions it runs at the line's end; the status
       slot, how long it lasts, the week's mark and its share on the second.
       Read out whole with the words its marks stand for. A re-ranking slides
       it to its new place (motion/rows). -->
  {@const plan = c === null ? planOf(ring.id) : undefined}
  {@const name = plan
    ? { local: plan.name, domain: "" }
    : (names.get(ring.id) ?? { local: ring.name, domain: "" })}
  {@const shown = `${name.local}${name.domain}`}
  <!-- A cell: one row on its column's five tracks (subgrid), space-1 in on
       every side, in meta. The carrier wears a ring in the outline button's
       edge (3:1 on the raised surface); an account at its limit the limit
       wash, which the dial's reserve notch takes as its ground; the cell a
       relay band stands for, while that band is hovered or open, the hover
       wash; each of those washes is also the ground the notch takes
       (`--ring-ground`). Its hook is an attribute of its own name
       (`data-usage-cell`, which rowOf reads): the carrier's cell is the
       tooltip's trigger, whose props bring a `data-slot` of their own. -->
  <!-- biome-ignore lint/a11y/useSemanticElements: a cell is a labelled group of figures and marks, not a form; a fieldset would draw a form's frame and legend -->
  <div
    data-usage-cell
    {...props}
    aria-label={cellLabel(ring, c, plan?.said ?? shown)}
    class="relative col-span-5 grid min-w-0 grid-cols-subgrid grid-rows-(--cell-rows) content-box-start items-box-start rounded-sm p-space-1 transition-[background-color] duration-(--duration-base) ease-out data-carrying:inset-ring data-carrying:inset-ring-tx-2 not-data-lit:data-limit:bg-red/8 data-lit:bg-ui motion-reduce:transition-off"
    data-account={ring.id}
    data-bind={ring.bind}
    data-carrying={(c !== null && ring.id === c.carry?.id) || undefined}
    data-flip
    data-flyover-anchor
    data-limit={ring.state === "limit" || undefined}
    data-lit={ring.id === lit || undefined}
    role="group"
    style:--cell-rows="auto auto"
    style:--ring-ground={groundOf(ring)}
  >
    {@render dial(ring, c, shown, side)}
    <!-- The first line, from the time's x to the share's end, so the name
         and the time start on one x and the status slot stands before both:
         the name (the Go plan's after its mark), then the session count at
         the line's end, on the share's end x. A name that wraps makes this
         line taller, the time's line stays beneath it. -->
    <span
      class="col-span-3 col-start-3 row-1 flex h-auto min-w-0 items-center gap-space-1 whitespace-normal"
    >
      {#if plan}
        {@const Mark = plan.mark}
        <span
          data-slot="mark"
          aria-hidden="true"
          class="inline-flex size-icon-md flex-none overflow-hidden rounded-xs"
          ><Mark class="size-full" /></span
        >
      {/if}
      <!-- The name strong, the domain's stem (where it is needed) quiet
           right after it, going under it only when the two don't fit. A
           name never ends in an ellipsis; one longer than the cell wraps. -->
      <span class="flex min-w-0 flex-wrap type-meta wrap-anywhere" data-name>
        <span class="min-w-0 font-medium text-tx">{name.local}</span>
        {#if name.domain}
          <span class="text-tx-2">{name.domain}</span>
        {/if}
      </span>
      {#if c && ring.id === c.delegate?.id}
        {@const tip = delegateTip(c, ring)}
        <Tip anchor={rowOf(ring.id)} label={tip} {side} tap>
          {#snippet children(tipProps)}
            <span
              {...tipProps}
              aria-label={tip}
              class="inline-grid flex-none text-tx"
              data-delegates
              role="img"
            >
              <IconSubagents aria-hidden="true" class="size-icon-sm" />
            </span>
          {/snippet}
        </Tip>
      {/if}
      {@render sessionsChip(ring, shown)}
    </span>
    {@render lineTwo(ring, cellTime(ring, c, now), side)}
  </div>
{/snippet}

{#snippet limits(sheet: boolean)}
  <!-- Its size follows what it lists (a provider arriving, a note going).
       In the popover and in the sheet alike the head and the foot stand
       still and the accounts between them scroll. -->
  <!-- Never taller than the room beside the strip, as the popover's layer
       caps it (anchored.svelte.ts; it shrinks inside the popover's column):
       the head and the foot stand still, and the accounts between them
       scroll. The sheet: as the popover, the controls at the touch floor,
       under the room of the kit's floating head (`--sheet-room`), since its
       head stands still over the accounts. -->
  <div
    class={[
      "flex min-h-0 flex-col",
      sheet && "max-h-none flex-auto pt-(--sheet-room)",
    ]}
    style:--ring-ground="var(--color-bg)"
    {@attach morph()}
  >
    {#if !(shown || gap) && notes.length === 0}
      <p
        class={[
          "p-space-3 type-meta text-tx-2",
          !limitsRead && "mark-line flex items-center gap-space-2",
        ]}
      >
        {#if !limitsRead}<LiveDot />{/if}<span>{empty}</span>
      </p>
    {/if}
    {#if claude}
      <header
        class={[
          "flex flex-none flex-col gap-space-2",
          sheet ? "px-space-4 pt-space-1 pb-space-3" : "px-space-4 py-space-3",
        ]}
        data-pop-head
      >
        <div class="flex items-center justify-between gap-space-2">
          <h3
            class="mark-line flex items-center gap-space-2 p-0 type-label text-tx"
          >
            <span
              data-slot="mark"
              aria-hidden="true"
              class="inline-flex size-space-4 flex-none overflow-hidden rounded-xs"
              data-box><ClaudeIcon class="size-full" /></span
            >
            <span>Claude</span>
          </h3>
          <!-- The answer first: how long until nothing can carry you, or,
               when nothing can now, after the refresh mark, when an
               account is back; said whole on a rest or a tap. -->
          <Tip label={stop?.tip ?? ""} side="bottom" tap>
            {#snippet children(props)}
              <!-- Nothing can carry you now: the refresh mark before when an
                   account is back, as the Usage page's lead draws it: Solar
                   duotone, at the figure's cap height, muted. -->
              <span
                data-num
                {...props}
                aria-label={stop?.said}
                class="type-kpi num whitespace-nowrap text-tx data-muted:text-tx-2"
                data-muted={claude.stale !== null || undefined}
                data-stop-kpi
                role="img"
                >{#if stop?.back}
                  <span
                    aria-hidden="true"
                    class="me-space-1 inline-grid align-middle text-tx-2"
                    data-stop-back><IconRefresh class="size-icon-md" /></span
                  >
                {/if}
                <Figure text={stop?.figure ?? ""} /></span
              >
            {/snippet}
          </Tip>
        </div>
        <Relay
          accounts={claude.accounts}
          {nameOf}
          {now}
          onlight={(id) => {
            lit = id;
          }}
          spans={usage.spans}
          stopAt={claude.stopAt}
        />
      </header>
    {/if}
    <!-- A sessions list hangs from its cell's row, as wide as the wall
         (SessionsChip). The house edge fade shows where more is above or
         below; a re-ranking reflows the cells. -->
    <!-- The house edge fade at its full length on every width, as Caw's
         panel has it: the phone's short one reads as no fade at all. Under
         the head, a hairline. -->
    <div
      class={[
        "kit-edge-fade-block relative min-h-0 flex-auto overflow-y-auto overscroll-contain",
        claude && "border-t border-t-ui",
      ]}
      data-accounts
      data-flyover-scope
      {@attach reflow()}
      {@attach wholeRows}
    >
      {#if claude}
        <!-- Claude's accounts: the wall, space-3 under the head's
             hairline. -->
        <div
          data-slot="group"
          class="group flex flex-col gap-space-3 px-space-3 pt-space-3 pb-space-2"
          data-burn={claude.burn}
          data-burn-week={claude.burnWeek}
        >
          <!-- One grid for the whole wall, so every dial, every text start
               and every week's end stands on one x down it. An organization
               of more than two accounts is a group under its name; the rest
               follow, ungrouped, on rows of their own: a head spans the
               wall, so the next block starts a row. -->
          <!-- The dial wall: one grid, two columns of cells, each column five
               tracks: the dial, the status slot (12px, a glyph's size), the
               time, the week's mark (10px) and the week's share (as wide as
               "100%" in the figure face), so every dial, every time, every
               mark and every share's end stands on one x down the wall,
               whatever the figures. A block is no box of its own: its head
               and cells stand on the wall's grid. An organization's name
               over its accounts: meta, no chrome of its own, across the
               wall, starting on the dials' start edge. Every block after the
               first stands the same space-3 from the one before. -->
          <div
            data-slot="wall"
            class="grid grid-cols-(--wall-cols) gap-space-1"
            data-flyover-span
            style:--wall-cols={"repeat(2, auto var(--spacing-icon-sm) minmax(0, 1fr) var(--spacing-icon-sm) auto)"}
          >
            {#each wall as block (block.org ?? "")}
              <div
                data-slot="block"
                class="group/block contents"
                data-org-group={block.org ?? ""}
              >
                {#if block.head}
                  <h4
                    class="col-span-full px-space-1 pt-0 pb-space-1 type-meta text-tx-2 group-not-first/block:mt-space-2"
                    data-flyover-edge
                    data-org-head
                  >
                    {block.head}
                  </h4>
                {/if}
                {#each block.cells as ring (ring.id)}
                  {@render cell(ring, claude, sideFor())}
                {/each}
              </div>
            {/each}
            {#each planGroups as group (group.id)}
              <!-- The plans on the same grid, so their marks stand on
                   Claude's x's: cells of the same recipe from the first
                   column, each named by its provider (an Antigravity group
                   by its scope, after Antigravity's mark), after the
                   hairline that parts the providers, drawn edge to edge. -->
              <div data-slot="block" class="contents" data-org-group={group.id}>
                <!-- The providers' hairline, inside the wall's grid: across
                     the whole popover, edge to edge, as a section's edge
                     is: `border: 0`, then its top edge. -->
                <hr
                  class="col-span-full my-space-1 h-0 border-none before:absolute before:inset-x-0 before:border-t before:border-t-ui"
                />
                {#each group.plans as plan (plan.ring.id)}
                  {@render cell(plan.ring, null, sideFor())}
                {/each}
              </div>
            {/each}
          </div>
        </div>
      {/if}
      {#if plans.length > 0 && !claude}
        <!-- The plans: cells of the same recipe from the wall's first
             column, each named by its provider; the hairline between two
             providers parts them. -->
        <section
          data-slot="group"
          class="group flex flex-col gap-space-2 px-space-3 py-space-2"
        >
          <div
            data-slot="wall"
            class="grid grid-cols-(--wall-cols) gap-space-1"
            data-flyover-span
            style:--wall-cols={"repeat(2, auto var(--spacing-icon-sm) minmax(0, 1fr) var(--spacing-icon-sm) auto)"}
          >
            {#each planGroups as group, i (group.id)}
              <div data-slot="block" class="contents" data-org-group={group.id}>
                {#if i > 0}
                  <hr
                    class="col-span-full my-space-1 h-0 border-none before:absolute before:inset-x-0 before:border-t before:border-t-ui"
                  />
                {/if}
                {#each group.plans as plan (plan.ring.id)}
                  {@render cell(plan.ring, null, sideFor())}
                {/each}
              </div>
            {/each}
          </div>
        </section>
      {/if}
      {#if gap}
        <!-- Claude's gap: the whole why the strip's line stands for, and
             the sign-in that fixes it when one does. -->
        <div
          class="flex flex-col items-start gap-space-2 p-space-3 type-meta text-tx-2"
        >
          <p class="mark-line flex items-center gap-space-2">
            <span
              data-slot="mark"
              aria-hidden="true"
              class="inline-flex size-space-4 flex-none overflow-hidden rounded-xs"
              data-box><ClaudeIcon class="size-full" /></span
            >
            <span>{gap.reason}</span>
          </p>
          {#if gap.signIn}
            <Button
              href="/config/accounts"
              icon={IconKey}
              label="Sign in an account"
              size="xs"
              variant="neutral"
            />
          {/if}
        </div>
      {/if}
      {#each notes as note (note.id)}
        {@const Mark = note.mark}
        <!-- A provider with nothing to draw: why, and what to do about it.
             A hairline parts it from the group, the gap or the note before
             it. -->
        <p
          class="mark-line flex items-center gap-space-2 p-space-3 type-meta text-tx-2 not-first:border-t not-first:border-t-ui"
        >
          <span
            data-slot="mark"
            aria-hidden="true"
            class="inline-flex size-space-4 flex-none overflow-hidden rounded-xs"
            data-box><Mark class="size-full" /></span
          >
          <span>{note.text}</span>
        </p>
      {/each}
    </div>
    <div
      data-slot="foot"
      class="flex-none border-t border-t-ui px-space-4 py-space-3"
      data-pop-foot
    >
      <Button
        class={sheet ? "w-full" : undefined}
        href="/usage"
        label="Open usage"
        size={sheet ? "lg" : "sm"}
        variant="neutral"
      />
    </div>
  </div>
{/snippet}

<!-- Its ground is the surface it stands on: the rail's by default, the phone
     home's raised card. A reserve notch is cut in the same paint. One
     control, one height whatever it says (`data-strip-hit`, which the
     usage-relay bench finds it by); under the pointer or open it paints its
     own ground, and the dials' reserve notch takes it (`ring-ground-*`). -->
{#snippet strip()}
  <div
    data-slot="strip"
    class="group/strip relative w-full min-w-0 rounded-sm bg-(--ring-ground) variant-home:rounded-sm"
    data-variant={variant}
    style:--ring-ground="var(--strip-ground, var(--color-bg))"
    style:--strip-ground={variant === "home" ? "var(--color-bg)" : undefined}
  >
    {#if touch.current}
      <!-- On touch every account rises in the house sheet, as a tab's details
         and a peek do; with a fine pointer it is a popover by the strip. -->
      <Drawer.Root bind:open>
        <Drawer.Trigger
          aria-label={triggerLabel}
          class="touch-hit w-full"
          data-strip-hit
          look={LOOKS[variant]}
          onkeydown={keyed}
          onpointerdown={pressed}
        >
          {@render (variant === "lines" ? lines : face)()}
        </Drawer.Trigger>
        <Drawer.Content onOpenAutoFocus={keepFocus} title="Usage limits">
          {@render limits(true)}
        </Drawer.Content>
      </Drawer.Root>
    {:else}
      <Popover.Root bind:open>
        <Popover.Trigger
          aria-label={triggerLabel}
          class="w-full"
          data-strip-hit
          look={LOOKS[variant]}
          onkeydown={keyed}
          onpointerdown={pressed}
        >
          {@render (variant === "lines" ? lines : face)()}
        </Popover.Trigger>
        <Popover.Content
          align="start"
          class="w-(--usage-pop-w)"
          collisionPadding={8}
          gap="none"
          onOpenAutoFocus={keepFocus}
          pad="none"
          side="top"
          sideOffset={6}
          style="--usage-pop-w: min(calc(var(--spacing) * 95), calc(100vw - 2 * var(--spacing-space-2)));"
        >
          {@render limits(false)}
        </Popover.Content>
      </Popover.Root>
    {/if}
  </div>
{/snippet}

{#if variant === "lines"}
  <!-- Its rows' skeleton while the limits are on their way. -->
  <SkeletonOf
    bones={rowsBones}
    count={lineRings.length}
    label={waitWords.limits}
    loading={!(shown || gap || limitsRead)}
    place="usage:lines"
    typical={{ count: 2 }}
  >
    {@render strip()}
  </SkeletonOf>
{:else}
  {@render strip()}
{/if}
