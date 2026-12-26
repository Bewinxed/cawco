<script lang="ts">
  /**
   * An account's unused resets, under its limits: what each clears, how many
   * are left and until when. Using one is asked in place first, since it
   * can't be undone, and what came of it stands here after, also once the
   * last one is gone. One whose answer never came keeps its question: the
   * same press goes again, under the same id (hub `LimitReset.request`).
   */
  import type { AccountResetUse } from "@cawco/core/accounts";
  import { DAY_MS } from "@cawco/core/time";
  import type { LimitReset, LimitResetOutcome } from "@cawco/core/usage/types";
  import { windowNoun, windowWords } from "@cawco/core/usage/windows";
  import { limitResetWords as words } from "@cawco/core/words/limit-resets";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Facts } from "#lib/components/ui/facts/index.js";
  import AskHere from "../AskHere.svelte";
  import { Asker, type AskHereRequest } from "../ask-here.svelte";
  import { nearTime } from "../usage";
  import { usage } from "./forecast.svelte";
  import { countOf } from "./offers";
  import type { RingAccount } from "./rings";

  let {
    ring,
    resets,
    onuse,
  }: {
    ring: RingAccount;
    resets: LimitReset[];
    /** Uses one, and answers what came of it; throws the hub's words when nothing was sent. */
    onuse: (reset: LimitReset) => Promise<AccountResetUse>;
  } = $props();

  /** An end this near is told in the caution ink. */
  const SOON_MS = 2 * DAY_MS;
  /** The outcomes the same press can go again after. */
  const AGAIN: ReadonlySet<LimitResetOutcome> = new Set(["refused", "unknown"]);

  const asker = new Asker<AskHereRequest>();
  /** What came of the last use here. */
  let came = $state<LimitResetOutcome | null>(null);

  const refillsOf = (reset: LimitReset): string =>
    words.refills(reset.clears.map(windowNoun));

  /** What `limit` has left now, where the account's rings show it. */
  const leftIn = ({
    group,
    scopeLabel,
  }: LimitReset["clears"][number]): string | null => {
    if (scopeLabel !== null) {
      return null;
    }
    const left = group === "session" ? ring.w5?.left : ring.week?.left;
    return left === undefined ? null : `${Math.round(left)}%`;
  };

  /** What using it does, and that it stands. */
  const bodyOf = (reset: LimitReset): string[] => [
    ...(reset.clears.length > 0
      ? reset.clears.map((limit) =>
          words.ask.clears(windowWords(limit), leftIn(limit))
        )
      : [words.ask.clearsUnnamed]),
    ...(reset.givesBackWeek ? [words.ask.givesBackWeek] : []),
    reset.left > 1 ? words.ask.more(reset.left - 1) : words.ask.last,
  ];

  const ask = (reset: LimitReset): Promise<boolean> => {
    came = null;
    return asker.ask({
      at: reset.id,
      title: words.ask.title(ring.name),
      body: bodyOf(reset),
      confirmLabel: words.ask.confirm,
      pendingLabel: words.ask.pending,
      run: async () => {
        const { outcome } = await onuse(reset);
        if (AGAIN.has(outcome)) {
          throw new Error(words.outcome[outcome]);
        }
        came = outcome;
      },
    });
  };
</script>

{#if resets.length > 0 || came}
  <div data-slot="resets" class="flex flex-col gap-items">
    <span class="type-meta font-medium text-tx-2"
      >{words.title}
      {#if resets.length > 0}
        <span
          data-slot="count"
          class="type-code num leading-none font-medium ms-inside"
          >{countOf(resets)}</span
        >
      {/if}</span
    >
    {#each resets as reset (reset.id)}
      <div class="flex flex-col" data-reset={reset.id}>
        <div
          class="flex min-h-control-sm items-center justify-between gap-items"
        >
          <span class="flex min-w-0 flex-col">
            <span class="type-meta font-medium text-tx">{refillsOf(reset)}</span
            >
            <Facts figures="tabular">
              {#if reset.left > 1}
                <span>{words.left(reset.left)}</span>
              {/if}
              {#if reset.endsAt !== null}
                <span
                  class="data-soon:text-caution"
                  data-soon={reset.endsAt - usage.now < SOON_MS || undefined}
                  >{words.useBy(nearTime(reset.endsAt, usage.now))}</span
                >
              {/if}
            </Facts>
          </span>
          {#if reset.waits}
            <span class="type-meta text-end text-pretty text-tx-2"
              >{words.waits[reset.waits]}</span
            >
          {:else if asker.pending?.at !== reset.id}
            <Button
              aria-label={words.useOn(refillsOf(reset), ring.name)}
              label={words.use}
              onclick={() => ask(reset)}
              size="sm"
              variant="neutral"
            />
          {/if}
        </div>
        <AskHere {asker} at={reset.id} />
      </div>
    {/each}
    {#if came}
      <p class="m-0 type-meta text-tx" role="status">{words.outcome[came]}</p>
    {/if}
  </div>
{/if}
