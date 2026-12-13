<script lang="ts" module>
  import {
    type Account,
    accountNameAmong,
    CLAUDE_PROVIDER,
  } from "@cawco/core/accounts";
  import { spawnWords } from "@cawco/core/words/spawn";
  import { accountMark, markColour } from "../mark";
  import { accountsStore } from "../stores/accounts.svelte";
  import { usage } from "../usage/forecast.svelte";
  import { fmt, nameFields, type Part } from "../usage/rings";

  /** The account a new session runs on: Auto (placement's pick) or one picked for it. */
  export interface AccountTool {
    /** The accounts it offers, in their order. */
    accounts: Account[];
    /**
     * Where Auto places it, and placement's sentence for why; `name` is
     * Auto's own, where the surface calls placement's pick by another
     * ("Any available").
     */
    auto: { id: string | null; name?: string; why: string };
    onpick: (id: string | null) => void;
    /** The pick for this session; null: Auto. */
    value: string | null;
  }

  /** An account as its row reads: its rings, and a key line of what is left. */
  const optionOf = (one: Account) => {
    const all = accountsStore.accounts?.accounts ?? [];
    const ring = usage.claude?.accounts.find((r) => r.id === one.id) ?? null;
    const { account } = spawnWords;
    const left = (at: number | null) =>
      at === null ? "" : fmt(at - usage.now);
    let line: Part[] =
      one.provider === CLAUDE_PROVIDER ? [account.noReading] : [];
    if (ring?.state === "limit") {
      line = [account.atLimit, { strong: left(ring.backAt) }];
    } else if (one.neverBackup) {
      line = [account.neverBackup];
    } else if (ring?.binds) {
      const { binds } = ring;
      line = [
        { strong: account.left(binds.left) },
        binds.resetsAt === null
          ? account.ofWindow(binds.noun)
          : account.ofWindowResets(binds.noun, left(binds.resetsAt)),
      ];
    }
    return {
      id: one.id,
      name: accountNameAmong(one, all),
      nick: one.label,
      email: one.email,
      color: markColour(accountMark(one.hue)),
      ring,
      line,
      disabled: ring?.state === "limit",
    };
  };
</script>

<script lang="ts">
  import { onMount } from "svelte";
  import { chipVariants } from "#lib/components/ui/chip/index.js";
  import { menuItemVariants } from "#lib/components/ui/menu-item/index.js";
  /**
   * The New session form's account chip, among the chosen model's tool
   * chips after effort and permissions: the account the session will run
   * on, as a dot in its colour and its name. Its popover lists Auto (with
   * placement's reason) and each account with its small rings and a key
   * line; a pick holds for this session only.
   */
  import { IconSuccess as Check, IconChevronDown as Down } from "#lib/icons.js";
  import AccountName from "../accounts/AccountName.svelte";
  import { startForecast } from "../usage/forecast.svelte";
  import Rings from "../usage/Rings.svelte";
  import Words from "../usage/Words.svelte";
  import NsPopover from "./NsPopover.svelte";

  let {
    tool,
    id,
    open,
    onchange,
  }: {
    tool: AccountTool;
    id: string;
    open: boolean;
    onchange: (open: boolean) => void;
  } = $props();
  // Its rings and lines read the accounts' forecast, whichever page it opens on.
  onMount(startForecast);

  const options = $derived(tool.accounts.map(optionOf));
  const shown = $derived(
    options.find((option) => option.id === (tool.value ?? tool.auto.id))
  );
  const autoName = $derived(tool.auto.name ?? spawnWords.account.auto);
  const label = $derived(shown ? (shown.nick ?? shown.name) : autoName);

  function pick(value: string | null) {
    tool.onpick(value);
    onchange(false);
  }
</script>

<NsPopover
  align="end"
  id={`${id}-account`}
  label={spawnWords.account.chip(label)}
  {onchange}
  {open}
  rows="[data-account-option]"
  triggerClass={chipVariants({
    variant: "setting",
    // Never wider than the heading's line: a long address ends in its ellipsis.
    class: "min-w-0",
  })}
  triggerData={{ "data-tool": true }}
  width={360}
>
  {#snippet trigger()}
    {#if shown}
      <span
        data-slot="dot"
        class="size-space-2 flex-none rounded-pill bg-(--c)"
        style:--c={shown.color}
      ></span>
    {/if}
    <span data-slot="chip-label" data-account-chip>{label}</span>
    <Down data-slot="chevron" />
  {/snippet}
  <!-- Every row on one grid: a lead column, the words (its name in the
       label role over a meta line), the tick. Auto has no mark of its own, so
       its lead stands empty and its words start where every account's do. A
       row out of reach fades its mark and name (DESIGN.md, Disabled: 50%
       opacity); its meta line, which says why, stays whole in muted ink. -->
  <div
    data-slot="list"
    aria-label={spawnWords.account.name}
    class="flex flex-col p-space-2"
    role="listbox"
    style:--ring-ground="var(--ground)"
  >
    <button
      data-slot="option"
      aria-selected={tool.value === null}
      class={menuItemVariants({
        class:
          "group grid min-h-control-lg w-full grid-cols-(--cols) items-center gap-space-3 press-tint px-space-3 py-space-2 text-start text-tx select-none",
      })}
      data-account-option="auto"
      data-menu-item
      onclick={() => pick(null)}
      role="option"
      style:--cols="var(--spacing-icon-16) minmax(0, 1fr) var(--spacing-icon-16)"
      type="button"
    >
      <span aria-hidden="true"></span>
      <span data-slot="words" class="flex min-w-0 flex-col gap-space-1">
        <span class="type-label">{autoName}</span>
        {#if tool.auto.why}
          <span class="text-pretty text-tx-2 type-meta">{tool.auto.why}</span>
        {/if}
      </span>
      <Check
        class="size-icon-16 text-accent opacity-0 transition-[opacity] duration-(--duration-fast) ease-out group-aria-selected:opacity-100 motion-reduce:transition-off"
      />
    </button>
    {#each options as option (option.id)}
      <button
        data-slot="option"
        aria-selected={tool.value === option.id}
        class={menuItemVariants({
          class:
            "group grid min-h-control-lg w-full grid-cols-(--cols) items-center gap-space-3 press-tint px-space-3 py-space-2 text-start text-tx select-none",
        })}
        data-account-option={option.id}
        data-menu-item
        disabled={option.disabled}
        onclick={() => pick(option.id)}
        role="option"
        style:--cols={"var(--spacing-icon-16) minmax(0, 1fr) var(--spacing-icon-16)"}
        type="button"
      >
        <span
          data-slot="lead"
          class="grid place-items-center group-disabled:opacity-50"
        >
          {#if option.ring}
            <Rings ring={option.ring} size={16} />
          {:else}
            <span
              data-account-chip-lead
              data-slot="dot"
              class="size-space-2 flex-none rounded-pill bg-(--c)"
              style:--c={option.color}
            ></span>
          {/if}
        </span>
        <span data-slot="words" class="flex min-w-0 flex-col gap-space-1">
          <span class="min-w-0 group-disabled:opacity-50"
            ><AccountName account={nameFields(option)} row wrap /></span
          >
          {#if option.line.length > 0}
            <span class="text-tx-2 type-meta"
              ><Words parts={option.line} /></span
            >
          {/if}
        </span>
        <Check
          class="size-icon-16 text-accent opacity-0 transition-[opacity] duration-(--duration-fast) ease-out group-aria-selected:opacity-100 motion-reduce:transition-off"
        />
      </button>
    {/each}
  </div>
</NsPopover>
