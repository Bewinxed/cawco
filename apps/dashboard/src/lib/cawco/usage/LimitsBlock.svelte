<script lang="ts">
  import { waitWords } from "@cawco/core/words/waits";
  import { elevatedVariants, rise } from "#lib/components/ui/elevated/index.js";
  import usageLimitsBones from "#lib/components/ui/skeleton/bones/usage-limits.bones.json";
  /**
   * The page's lead, as Rings: can you keep going, on which account, what
   * happens when it runs out, and when an account is back. It leads with
   * the time until nothing can carry your new sessions and that in one
   * sentence; then one tile per Claude account in carrying order, each its
   * double dial (the disc its 5-hour window, the rim its week, filled with
   * what is left), its figure, a sentence, its key and the sessions running
   * on it; then opencode's plan the same way, then each Antigravity model
   * group.
   *
   * Live: the forecast is read whenever the hub says an account moved
   * (usage/forecast.svelte.ts), and the words move on once a minute.
   */
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import { usageStore } from "../stores/usage.svelte";
  import { claudeGap, extraUsageLine } from "../usage";
  import { startForecast, usage } from "./forecast.svelte";
  import LimitsView, { type LimitsTile } from "./LimitsView.svelte";
  import {
    delegateTip,
    leadSentence,
    openCodeFigure,
    openCodeSentence,
    type Part,
    stopFigure,
    tileFigure,
    tileSentence,
  } from "./rings";

  $effect(() => {
    startForecast();
  });

  const claude = $derived(usage.claude);
  const openCode = $derived(usage.openCode);
  const antigravity = $derived(usage.antigravity);
  const now = $derived(usage.now);
  const read = $derived(usage.read && usageStore.usageLimitsRead);

  /** The fleet's real spend, the hub's one figure; null while read or failed. */
  const spend = $derived(usageStore.spend);

  /** Why there is no Claude tile, and what to do about it (usage.ts `claudeGap`). */
  const claudeUnknown = $derived(
    claude ? null : claudeGap(usageStore.claudeLimits)
  );

  /** Claude's extra usage, as each account's Claude Code last said it. */
  const extraText = $derived(
    claude ? extraUsageLine(usageStore.claudeLimits, claude.accounts) : ""
  );

  /**
   * The lead: Claude's answer, or opencode's when it is the only plan, or
   * else Antigravity's first group, in the popover's words; at the plan's
   * limit, the refresh mark and how long until it's back.
   */
  const lead = $derived.by(
    (): { back: boolean; figure: string; of: string; say: Part[] } | null => {
      if (claude) {
        const stop = stopFigure(claude, now);
        return {
          back: stop.back,
          figure: stop.figure,
          of: stop.of,
          say: leadSentence(claude, now),
        };
      }
      const plan = openCode ?? antigravity[0];
      if (plan) {
        const go = openCodeFigure(plan, now);
        return {
          back: go.back,
          figure: go.figure,
          of: go.back ? "until it’s back" : go.label,
          say: openCodeSentence(plan, now),
        };
      }
      return null;
    }
  );

  const claudeTiles = $derived(
    claude
      ? claude.accounts.map((ring): LimitsTile => ({
          ring,
          figure: tileFigure(ring, claude, now),
          say: tileSentence(ring, claude, now),
        }))
      : null
  );
  const openCodeTile = $derived(
    openCode
      ? {
          ring: openCode,
          figure: openCodeFigure(openCode, now),
          say: openCodeSentence(openCode, now),
        }
      : null
  );
  const antigravityTiles = $derived(
    antigravity.map((ring): LimitsTile => ({
      ring,
      figure: openCodeFigure(ring, now),
      say: openCodeSentence(ring, now),
    }))
  );
  const delegate = $derived(
    claude?.delegate
      ? {
          name: claude.delegate.name,
          why: delegateTip(claude, claude.delegate),
        }
      : null
  );

  /** Its step on the surface ladder (ui/elevated). */
  const ownLevel = rise("panel");
</script>

<section
  data-level={ownLevel}
  class={elevatedVariants({
    look: "panel",
    class: "flex flex-col gap-space-4",
  })}
  data-slot="limits-block-card"
  aria-labelledby="limits-title"
  style="--ring-ground: var(--surface-ground)"
>
  <h2 data-slot="title" class="type-label text-tx-2" id="limits-title">
    Limits
  </h2>

  <SkeletonOf
    label={waitWords.limits}
    count={claude ? claude.accounts.length : 0}
    loading={!read}
    bones={usageLimitsBones}
    place="usage:limits"
    typical={{ count: 3 }}
  >
    <LimitsView
      {claudeTiles}
      {claudeUnknown}
      {delegate}
      {extraText}
      {lead}
      openCode={openCodeTile}
      antigravity={antigravityTiles}
      {spend}
      stale={Boolean(claude?.stale)}
    />
  </SkeletonOf>
</section>
