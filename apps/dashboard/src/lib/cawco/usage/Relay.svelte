<script lang="ts">
  /**
   * The relay: who carries your new sessions across the next five hours, as
   * one bar. Each carry span is a band in its account's colour, laid from
   * now to the 5-hour horizon on a recessed groove, 2px between bands;
   * turns too short to tell apart stand in one band, striped. A
   * span nobody can carry is hatched, the first of them (the stop) behind a
   * 1px ink-strong tick; an
   * account out of date draws its band at --account-stale-opacity. Hour
   * ticks under it, each a hairline at its hour's place on the bar.
   *
   * Motion: a new reading eases the bands' widths (--duration-slow, ease-out); a
   * band arriving fades in (--duration-base), one leaving fades out (--duration-base).
   * The minute moving on re-lays them in place. Reduced motion: at once.
   */
  import type { CarrySpan } from "@cawco/core/accounts";
  import { usageStripWords } from "@cawco/core/words/usage-strip";
  import { fade } from "svelte/transition";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  import {
    dur,
    easeOut,
    motionOk,
  } from "#lib/platform/motion/curves.svelte.js";
  import { barPlace } from "./bar-place";
  import { usage } from "./forecast.svelte";
  import { fmt, HORIZON_MS, type RingAccount } from "./rings";
  import { TRADED_MS } from "./runway";

  let {
    spans,
    accounts,
    now,
    stopAt,
    nameOf,
    onlight,
  }: {
    spans: CarrySpan[];
    accounts: RingAccount[];
    now: number;
    /** When nothing can carry you (`ClaudeRings.stopAt`), null if never. */
    stopAt: number | null;
    /** An account by the name its cell shows. */
    nameOf: (ring: RingAccount) => string;
    /** A band is hovered or open (its account), or no longer (null). */
    onlight: (id: string | null) => void;
  } = $props();

  interface Band {
    key: string;
    kind: "band";
    ms: number;
    ring: RingAccount;
  }
  type Segment =
    | Band
    /** Turns too short to tell apart (`TRADED_MS`), each at its share of one band. */
    | { kind: "traded"; key: string; turns: Band[]; ms: number }
    | { kind: "blank"; key: string; ms: number };

  /** `bands` with each run of short turns, three or more, as one segment. */
  const tradesJoined = (bands: Segment[]): Segment[] => {
    const out: Segment[] = [];
    let run: Band[] = [];
    const close = () => {
      if (run.length < 3) {
        out.push(...run);
      } else {
        out.push({
          kind: "traded",
          key: `traded@${out.length}`,
          turns: run,
          ms: run.reduce((sum, turn) => sum + turn.ms, 0),
        });
      }
      run = [];
    };
    for (const seg of bands) {
      if (seg.kind === "band" && seg.ms < TRADED_MS) {
        run.push(seg);
      } else {
        close();
        out.push(seg);
      }
    }
    close();
    return out;
  };

  const segments = $derived.by((): Segment[] => {
    const byId = new Map(accounts.map((ring) => [ring.id, ring]));
    const end = now + HORIZON_MS;
    const out: Segment[] = [];
    const seen = new Map<string, number>();
    let at = now;
    for (const span of [...spans].sort((a, b) => a.from - b.from)) {
      const from = Math.max(span.from, at);
      const to = Math.min(span.to, end);
      if (to <= from) {
        continue;
      }
      if (from > at) {
        out.push({ kind: "blank", key: `blank@${out.length}`, ms: from - at });
      }
      const ring = span.accountId ? byId.get(span.accountId) : undefined;
      if (ring) {
        const n = seen.get(ring.id) ?? 0;
        seen.set(ring.id, n + 1);
        out.push({
          kind: "band",
          key: `${ring.id}#${n}`,
          ring,
          ms: to - from,
        });
      } else {
        out.push({ kind: "blank", key: `blank@${out.length}`, ms: to - from });
      }
      at = to;
    }
    if (at < end) {
      out.push({ kind: "blank", key: `blank@${out.length}`, ms: end - at });
    }
    return tradesJoined(out);
  });

  /** Where each segment starts, from now. */
  const startOf = $derived.by(() => {
    const at = new Map<string, number>();
    let sum = 0;
    for (const seg of segments) {
      at.set(seg.key, sum);
      sum += seg.ms;
    }
    return at;
  });
  /**
   * A moment on the bar: "now" where `fmt` would say "0m", else how far
   * ahead ("+1h 40m"), rounded as the cells round their times.
   */
  const ahead = (ms: number): string =>
    fmt(ms) === "0m" ? "now" : `+${fmt(ms)}`;
  /**
   * A band's tooltip: how long its account carries your new sessions,
   * "design carries you from now to +32m". It ends where the relay hands
   * over, which can come before the account stops taking new sessions (its
   * dial's tip says when that is).
   */
  const bandTip = (seg: Segment & { kind: "band" }): string => {
    const from = startOf.get(seg.key) ?? 0;
    return `${nameOf(seg.ring)} carries you from ${ahead(from)} to ${ahead(from + seg.ms)}`;
  };

  /** The accounts trading a band's turns, in the order they first take one. */
  const tradersOf = (seg: Segment & { kind: "traded" }): string[] => [
    ...new Set(seg.turns.map((turn) => nameOf(turn.ring))),
  ];
  /** A traded band's tooltip: who takes turns, from when to when. */
  const tradedTip = (seg: Segment & { kind: "traded" }): string => {
    const from = startOf.get(seg.key) ?? 0;
    return usageStripWords.takeTurns(
      tradersOf(seg),
      ahead(from),
      ahead(from + seg.ms)
    );
  };

  /** Where nobody can carry you first: the stop, inside the five hours. */
  const stopKey = $derived(
    stopAt !== null && stopAt - now < HORIZON_MS
      ? (segments.find((seg) => seg.kind === "blank")?.key ?? null)
      : null
  );

  /** The bar read out: who carries, for how long, in order. */
  const label = $derived(
    segments
      .map((seg) => {
        if (seg.kind === "traded") {
          return usageStripWords.byTurns(tradersOf(seg), fmt(seg.ms));
        }
        return seg.kind === "band"
          ? `${seg.ring.name} for ${fmt(seg.ms)}`
          : `nothing for ${fmt(seg.ms)}`;
      })
      .join(", then ")
  );

  /** The minute moving on, or less motion: the bands land where they are. */
  const instant = $derived(usage.cause === "clock" || !motionOk.current);
  // transitions-dev's donut chart: segments ease to their new share on the
  // smooth-out curve, and fade in slower than they fade out.
  const bandIn = () => ({
    duration: instant ? 0 : dur("--duration-base"),
    easing: easeOut,
  });
  const bandOut = (node: Element) =>
    fade(node, {
      duration: instant ? 0 : dur("--duration-base"),
      easing: easeOut,
    });

  /**
   * Each hour where it falls on the bar, by the bar's own mapping: the
   * segments share the bar's width less their 2px gaps in proportion to
   * their spans, so an hour inside the k-th segment sits at its share of
   * that width plus the k gaps before it. "now" and "+5h" are the bar's ends.
   */
  const ticks = $derived.by(() => {
    const lengths = segments.map((seg) => seg.ms);
    const total = lengths.reduce((sum, ms) => sum + ms, 0);
    return [0, 1, 2, 3, 4, 5].map((hour) => {
      const text = hour === 0 ? "now" : `+${hour}h`;
      if (hour === 0 || hour === 5 || total === 0) {
        return { hour, text, at: hour === 5 ? "100%" : "0%" };
      }
      return {
        hour,
        text,
        at: barPlace((hour / 5) * total, lengths, "var(--relay-gap)"),
      };
    });
  });
</script>

<div
  class="group/relay flex flex-col"
  data-instant={instant || undefined}
  data-relay
  style:--relay-gap="var(--spacing-inside)"
>
  <div
    aria-label="Next 5 hours: {label}"
    class="flex h-2 gap-inside overflow-hidden fold-flat rounded-xs bg-ui-2 hover-none:h-3 coarse:h-3 max-phone:h-3"
    data-relay-bar
    role="img"
  >
    {#each segments as seg (seg.key)}
      {#if seg.kind === "band"}
        {@const tip = bandTip(seg)}
        {@const id = seg.ring.id}
        <!-- Hues repeat past seven accounts: each band names its account
             and its span on a rest or a tap, and lights its cell. -->
        <Tip
          label={tip}
          ontoggle={(open) => onlight(open ? id : null)}
          side="top"
          tap
        >
          {#snippet children(props)}
            <span
              {...props}
              aria-label={tip}
              class="min-w-0 shrink basis-0 rounded-xs bg-(--c) transition-[flex-grow] duration-(--duration-slow) ease-out group-data-instant/relay:transition-off data-stale:opacity-82 motion-reduce:transition-off"
              data-relay-band={id}
              data-stale={seg.ring.state === "stale" || undefined}
              onpointerenter={(event) => {
                if (typeof props.onpointerenter === "function") {
                  props.onpointerenter(event);
                }
                onlight(id);
              }}
              onpointerleave={(event) => {
                if (typeof props.onpointerleave === "function") {
                  props.onpointerleave(event);
                }
                onlight(null);
              }}
              role="img"
              style:--c={seg.ring.color}
              style:flex-grow={seg.ms}
              in:fade={bandIn()}
              out:bandOut
            ></span>
          {/snippet}
        </Tip>
      {:else if seg.kind === "traded"}
        {@const tip = tradedTip(seg)}
        <Tip label={tip} side="top" tap>
          {#snippet children(props)}
            <span
              {...props}
              aria-label={tip}
              class="flex min-w-0 shrink basis-0 overflow-hidden fold-flat rounded-xs transition-[flex-grow] duration-(--duration-slow) ease-out group-data-instant/relay:transition-off motion-reduce:transition-off"
              data-relay-traded
              role="img"
              style:flex-grow={seg.ms}
              in:fade={bandIn()}
              out:bandOut
            >
              {#each seg.turns as turn (turn.key)}
                <span
                  class="min-w-0 shrink basis-0 bg-(--c)"
                  style:--c={turn.ring.color}
                  style:flex-grow={turn.ms}
                ></span>
              {/each}
            </span>
          {/snippet}
        </Tip>
      {:else}
        <!-- A span nobody carries is hatched, the groove's paint over the
             ground's. -->
        <span
          data-stop={seg.key === stopKey || undefined}
          aria-hidden="true"
          class="min-w-0 shrink basis-0 hatched transition-[flex-grow] duration-(--duration-slow) ease-out group-data-instant/relay:transition-off data-stop:border-s data-stop:border-s-tx motion-reduce:transition-off"
          data-relay-stop={seg.key === stopKey ? "" : undefined}
          style:flex-grow={seg.ms}
        ></span>
      {/if}
    {/each}
  </div>
  <div aria-hidden="true" class="relative h-ticks-h type-meta num text-tx-2">
    {#each ticks as tick (tick.hour)}
      <!-- mark-line: the tick stands above its hour, not beside it -->
      <span
        data-end={tick.hour === 5 || undefined}
        class="absolute inset-y-0 flex -translate-x-1/2 flex-col items-center transition-[inset-inline-start] duration-(--duration-slow) ease-out group-data-instant/relay:transition-off not-data-end:data-start:translate-none not-data-end:data-start:items-start data-end:-translate-x-full data-end:items-end motion-reduce:transition-off"
        data-start={tick.hour === 0 || undefined}
        data-tick={tick.hour}
        style:inset-inline-start={tick.at}
      >
        <span data-slot="mark" class="h-1 w-px flex-none bg-tx-2" data-tick-mark
        ></span>
        <span
          data-slot="relay-label"
          class="type-code num leading-none whitespace-nowrap"
          data-tick-label>{tick.text}</span
        >
      </span>
    {/each}
  </div>
</div>
