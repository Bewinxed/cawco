<script lang="ts">
  import {
    type Account,
    type AccountProvider,
    type StrategyChoice,
    strategiesFor,
  } from "@cawco/core/accounts";
  import { accountsWords } from "@cawco/core/words/accounts";
  import { tick } from "svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  /**
   * How a kind of session chooses its account: a card per strategy the
   * provider offers (four where CawCo reads its limits, Pinned and Fill first
   * where it doesn't: core `strategiesFor`), two by two, each holding its
   * strategy's figure. Only the chosen card's figure and the one under the
   * pointer play; the others hold their last frame. Pinned's card carries
   * the account it pins; choosing Fill first unfolds the order the accounts
   * fill in.
   */
  import { Unfold } from "#lib/components/ui/collapsible/index.js";
  import { elevatedVariants } from "#lib/components/ui/elevated/index.js";
  import {
    NativeSelect,
    NativeSelectOption,
  } from "#lib/components/ui/native-select/index.js";
  import { IconSubagent } from "#lib/icons.js";
  import { appear, crossOut } from "#lib/platform/motion/curves.svelte.js";
  import { accountMark, markColour } from "../mark";
  import {
    nameOf,
    pinnedOf,
    providerLimits,
    STRATEGIES,
    type Strategy,
  } from "./model.svelte";
  import OrderList from "./OrderList.svelte";
  import StrategyFigure from "./StrategyFigure.svelte";

  let {
    label,
    provider,
    accounts,
    choice,
    order,
    onchoice,
    onorder,
  }: {
    /** "Your sessions" or "Delegates": the group's name. */
    label: string;
    /** Whose accounts these are: it decides the strategies offered. */
    provider: AccountProvider;
    accounts: Account[];
    choice: StrategyChoice;
    /** Fill-first order, account ids. */
    order: string[];
    onchoice: (choice: StrategyChoice) => void;
    onorder: (order: string[]) => void;
  } = $props();

  const words = accountsWords.routingEditor;
  let hover = $state<string | null>(null);
  let grid = $state<HTMLElement | null>(null);

  const offered = $derived(
    STRATEGIES.filter((one) => strategiesFor(provider).includes(one.id))
  );

  /** The figures' lanes: the first four accounts, every one behind Show all. */
  // @limit asked: cawco:decision/4a2d30bd-1d73-4788-b9f1-1834866eeb2f/rows
  const FIRST = 4;
  let all = $state(false);
  const shown = $derived(all ? accounts : accounts.slice(0, FIRST));
  const ordered = $derived(
    order
      .map((id) => shown.find((one) => one.id === id))
      .filter((one): one is Account => one !== undefined)
  );
  const lanesOf = (list: Account[]) =>
    list.map((account) => ({
      name: nameOf(account),
      color: markColour(accountMark(account.hue)),
    }));
  const pinned = $derived(pinnedOf(accounts, choice.pinnedAccountId));

  function choose(strategy: Strategy) {
    if (choice.strategy === strategy.id) {
      return;
    }
    onchoice(
      strategy.id === "pinned"
        ? { strategy: "pinned", pinnedAccountId: pinned?.id }
        : { strategy: strategy.id }
    );
  }

  /** Arrow keys move the choice round the cards, as in any radio group. */
  async function onkeydown(event: KeyboardEvent, at: number) {
    const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[
      event.key
    ];
    if (event.key === "Enter" || event.key === " ") {
      if (
        event.target instanceof Element &&
        event.target.matches('[data-slot="strategy-picker-card"]')
      ) {
        event.preventDefault();
        choose(offered[at]);
      }
      return;
    }
    if (
      by === undefined ||
      !(
        event.target instanceof Element &&
        event.target.matches('[data-slot="strategy-picker-card"]')
      )
    ) {
      return;
    }
    event.preventDefault();
    const next = (at + by + offered.length) % offered.length;
    choose(offered[next]);
    await tick();
    grid
      ?.querySelectorAll<HTMLElement>('[data-slot="strategy-picker-card"]')
      [next]?.focus();
  }
</script>

<div data-slot="picker" class="@container flex flex-col gap-items">
  <div
    data-slot="cards"
    aria-label={label}
    class="grid grid-cols-2 gap-items @max-phone:grid-cols-1"
    role="radiogroup"
    bind:this={grid}
  >
    {#each offered as strategy, at (strategy.id)}
      {const checked = $derived(choice.strategy === strategy.id)}
      <!-- biome-ignore lint/a11y/useSemanticElements: the card is a radio holding its own controls (Pinned's account, Fill first's order), which a native radio or button cannot hold -->
      <div
        class={elevatedVariants({
          look: "inset",
          press: true,
          class:
            "group flex min-w-0 flex-col gap-items text-start aria-checked:edge-ink-accent aria-checked:bg-ui",
        })}
        data-slot="strategy-picker-card"
        aria-checked={checked}
        aria-label={words.card(strategy.label, strategy.line)}
        onclick={(event) => {
          if (!(
            event.target instanceof Element &&
            event.target.closest('select, [data-slot="order"]')
          )) {
            choose(strategy);
          }
        }}
        onkeydown={(event) => onkeydown(event, at)}
        onpointerenter={() => {
          hover = strategy.id;
        }}
        onpointerleave={() => {
          hover = null;
        }}
        role="radio"
        tabindex={checked ? 0 : -1}
      >
        <div
          data-slot="top"
          class="flex min-h-control-md flex-wrap items-center gap-x-items gap-y-items px-inside"
        >
          <span
            aria-hidden="true"
            class="grid size-icon-16 flex-none place-items-center rounded-pill border-2 border-tx-2 transition-[border-color] duration-(--duration-base) ease-out group-aria-checked:border-accent"
          >
            <span
              class="size-2 rounded-pill bg-accent opacity-0 transition-[opacity] motion-safe:scale-50 motion-safe:transition-[scale,opacity] duration-(--duration-base) ease-out motion-safe:group-aria-checked:scale-100 group-aria-checked:opacity-100"
            ></span>
          </span>
          <span
            data-slot="words"
            class="type-label flex min-w-0 flex-auto flex-col gap-inside text-tx"
          >
            {strategy.label}
            <small class="type-meta text-tx-2">{strategy.line}</small>
          </span>
          <!-- Only the chosen Pinned card names its account: an unchosen one
               keeps no room for it. -->
          {#if strategy.id === "pinned" && checked}
            <span
              class="ms-auto max-w-full min-w-0 flex-initial"
              in:appear
              out:crossOut
            >
              <NativeSelect
                aria-label={words.pinnedAccount}
                onchange={(event) => {
                  onchoice({
                    strategy: "pinned",
                    pinnedAccountId: event.currentTarget.value,
                  });
                }}
                value={pinned?.id}
              >
                {#each accounts as account (account.id)}
                  <NativeSelectOption value={account.id}
                    >{nameOf(account)}</NativeSelectOption
                  >
                {/each}
              </NativeSelect>
            </span>
          {/if}
        </div>
        {#if strategy.id === "fill-first" && checked}
          <Unfold
            ><div data-slot="order">
              <OrderList {accounts} onchange={onorder} {order} />
            </div></Unfold
          >
        {/if}
        <StrategyFigure
          board={strategy.board}
          lanes={lanesOf(strategy.board === "fill" ? ordered : shown)}
          limits={providerLimits(provider)}
          pin={strategy.board === "pinned"
            ? Math.max(
                0,
                shown.findIndex((one) => one.id === pinned?.id)
              )
            : undefined}
          playing={checked || hover === strategy.id}
        />
      </div>
    {/each}
  </div>
  {#if accounts.length > shown.length}
    <Button
      class="self-start"
      data-figure-cut
      onclick={() => {
        all = true;
      }}
      size="sm"
      variant="ghost">{words.showAll(accounts.length)}</Button
    >
  {/if}
  <p class="mark-line type-meta flex items-center mark-inside text-tx-2">
    <IconSubagent class="size-icon-16" />
    <span>{words.forks}</span>
  </p>
</div>
