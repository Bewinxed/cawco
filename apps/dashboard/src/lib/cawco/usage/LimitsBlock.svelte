<script lang="ts">
  import { waitWords } from "@cawco/core/words/waits";
  import { onMount } from "svelte";
  import { elevatedVariants } from "#lib/components/ui/elevated/index.js";
  import usageLimitsBones from "#lib/components/ui/skeleton/bones/usage-limits.bones.json";
  /**
   * The page's lead, as Rings: can you keep going, on which account, what
   * happens when it runs out, and when an account is back. It leads with
   * the time until nothing can carry your new sessions and that in one
   * sentence; then one tile per Claude account in carrying order, each its
   * double dial (the disc its 5-hour window, the rim its week, filled with
   * what is left), its figure, a sentence, its key, its unused resets and the
   * sessions running on it; then ChatGPT's accounts and opencode's plan the same way, then each Antigravity model
   * group.
   *
   * Live: the forecast is read whenever the hub says an account moved
   * (usage/forecast.svelte.ts), and the words move on once a minute.
   */
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import { accountsStore, useReset } from "../stores/accounts.svelte";
  import { usageStore } from "../stores/usage.svelte";
  import { claudeGap, extraUsageLine } from "../usage";
  import { startForecast, usage } from "./forecast.svelte";
  import LimitsView, { type LimitsTile } from "./LimitsView.svelte";
  import { noticesOn, resetsOn } from "./offers";
  import {
    allOut,
    allOutLead,
    delegateTip,
    leadSentence,
    openCodeFigure,
    type Part,
    stopFigure,
    tileFigure,
    tileSentence,
  } from "./rings";

  onMount(startForecast);

  const claude = $derived(usage.claude);
  const chatgpt = $derived(usage.chatgpt);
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

  /** The accounts signed in on a machine: no other can take a session. */
  const signedIn = $derived(
    new Set(
      (accountsStore.accounts?.signins ?? [])
        .filter((one) => one.state === "signed-in")
        .map((one) => one.accountId)
    )
  );

  /**
   * The lead: where every account runs out, when the last does; else Claude's
   * answer, or opencode's when it is the only plan, or
   * else Antigravity's first group, in the popover's words; at the plan's
   * limit, the refresh mark and how long until it's back.
   */
  const lead = $derived.by(
    (): { back: boolean; figure: string; of: string; say: Part[] } | null => {
      if (claude) {
        const out = allOut(
          claude.accounts.filter((ring) => signedIn.has(ring.id)),
          now
        );
        if (out) {
          return { back: false, ...allOutLead(out, claude, now) };
        }
        const stop = stopFigure(claude, now);
        return {
          back: stop.back,
          figure: stop.figure,
          of: stop.of,
          say: leadSentence(claude, now),
        };
      }
      const plan = chatgpt[0] ?? openCode ?? antigravity[0];
      if (plan) {
        const go = openCodeFigure(plan, now);
        return {
          back: go.back,
          figure: go.figure,
          of: go.label,
          say: tileSentence(plan, null, now),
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
          resets: resetsOn(accountsStore.accounts, ring.id, now),
          say: tileSentence(ring, claude, now),
        }))
      : null
  );
  const notices = $derived(
    noticesOn(
      accountsStore.accounts,
      claude?.accounts.map((ring) => ring.id) ?? [],
      now
    )
  );
  const chatgptTiles = $derived(
    chatgpt.map((ring): LimitsTile => ({
      ring,
      figure: openCodeFigure(ring, now),
      resets: resetsOn(accountsStore.accounts, ring.id, now),
      say: tileSentence(ring, null, now),
    }))
  );
  const openCodeTile = $derived(
    openCode
      ? {
          ring: openCode,
          figure: openCodeFigure(openCode, now),
          resets: [],
          say: tileSentence(openCode, null, now),
        }
      : null
  );
  const antigravityTiles = $derived(
    antigravity.map((ring): LimitsTile => ({
      ring,
      figure: openCodeFigure(ring, now),
      resets: [],
      say: tileSentence(ring, null, now),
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
</script>

<section
  class={elevatedVariants({
    look: "panel",
    class: "flex flex-col gap-groups",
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
      {notices}
      chatgpt={chatgptTiles}
      onuse={useReset}
      openCode={openCodeTile}
      antigravity={antigravityTiles}
      {spend}
      stale={Boolean(claude?.stale)}
    />
  </SkeletonOf>
</section>
