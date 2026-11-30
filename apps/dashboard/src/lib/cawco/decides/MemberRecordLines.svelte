<script lang="ts">
  /**
   * A member's Record as read (MemberRecord): what it decided and when it
   * last did, how many of its answers he took back, what waits on it now
   * and what it spent this month, one line, each figure a link to where it
   * lives (the project's Decisions, Usage). "Nothing decided yet" before
   * its first. Caw on a project's page adds his own line: what his
   * conversations spent this month, how many he has had (a link to the
   * project's sessions), and his newest turn.
   */
  import { decidesWords } from "@cawco/core/words/decides";
  import { formatAgeShort } from "#lib/utils/time.js";
  import type { MemberRecord } from "./decides-client";

  let {
    record,
    projectId,
    now,
  }: {
    record: MemberRecord;
    /** The page's project, whose Decisions and sessions the figures open; null on the fleet's page. */
    projectId: string | null;
    /** The moment ages count to, ms epoch. */
    now: number;
  } = $props();

  interface Figure {
    href: string | null;
    text: string;
  }

  const words = decidesWords.record;
  /** Dollars in the reader's own format. */
  const money = new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: "USD",
  });
  const usd = (amount: number) => money.format(amount);
  const project = $derived(
    projectId === null ? null : `/project/${encodeURIComponent(projectId)}`
  );
  const decisions = $derived(project && `${project}?view=decisions`);
  const age = (iso: string) => formatAgeShort(Date.parse(iso), now);

  /** The decisions it made, and what waits on it. */
  const figures = $derived.by((): Figure[] => {
    const shown: Figure[] = [
      record.decided === 0
        ? { text: words.nothingYet, href: null }
        : { text: words.decided(record.decided), href: decisions },
    ];
    if (record.lastAt) {
      shown.push({ text: words.last(age(record.lastAt)), href: null });
    }
    if (record.takenBack > 0) {
      shown.push({ text: words.takenBack(record.takenBack), href: decisions });
    }
    if (record.waiting > 0) {
      shown.push({ text: words.waiting(record.waiting), href: decisions });
    }
    // Caw's spend is his conversations', on his own line.
    if (record.caw === null && record.spendUsd > 0) {
      shown.push({ text: words.spend(usd(record.spendUsd)), href: "/usage" });
    }
    return shown;
  });

  /** Caw's own line on a project's page. */
  const caw = $derived.by((): Figure[] => {
    if (record.caw === null) {
      return [];
    }
    const { caw: his } = record;
    return [
      { text: words.spend(usd(his.spendUsd)), href: "/usage" },
      { text: words.threads(his.threads), href: project },
      ...(his.lastTurnAt
        ? [{ text: words.lastTurn(age(his.lastTurnAt)), href: null }]
        : []),
    ];
  });
</script>

{#snippet line(shown: Figure[])}
  <p
    class="m-0 flex min-w-0 flex-wrap items-baseline gap-x-space-1 gap-y-space-1 type-label text-tx"
  >
    {#each shown as figure, at (figure.text)}
      {#if at > 0}
        <span aria-hidden="true" class="text-tx-2">·</span>
      {/if}
      {#if figure.href}
        <a
          class="text-accent underline-offset-2 can-hover:hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent focus-visible:outline-solid rounded-xs"
          href={figure.href}>{figure.text}</a
        >
      {:else}
        <span>{figure.text}</span>
      {/if}
    {/each}
  </p>
{/snippet}

{@render line(figures)}
{#if caw.length > 0}
  {@render line(caw)}
{/if}
