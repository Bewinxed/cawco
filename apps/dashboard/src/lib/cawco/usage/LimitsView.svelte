<script lang="ts" module>
  import type { LimitReset } from "@cawco/core/usage/types";
  import type { Part, RingAccount, TileFigure } from "./rings";

  /** One account's tile: its ring, its figure, and its sentence. */
  export interface LimitsTile {
    figure: TileFigure;
    /** Its unused resets; none on a plan whose provider gives none. */
    resets: LimitReset[];
    ring: RingAccount;
    say: Part[];
  }
  /** The page's lead: the time until nothing can carry new sessions. */
  export interface LimitsLead {
    back: boolean;
    figure: string;
    of: string;
    say: Part[];
  }
</script>

<script lang="ts">
  import type { AccountResetUse } from "@cawco/core/accounts";
  import type { InstanceRow } from "@cawco/core/protocol";
  import {
    LogoClaude as ClaudeIcon,
    LogoAntigravity,
  } from "@cawco/icons/marks";
  import ProviderLogo from "#lib/components/features/ProviderLogo.svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  import { IconKey, IconRefresh } from "#lib/icons.js";
  import AccountName from "../accounts/AccountName.svelte";
  import OpenCodeLogo from "../OpenCodeLogo.svelte";
  import { projectsStore } from "../stores/projects.svelte";
  import { money } from "../usage";
  import AccountResets from "./AccountResets.svelte";
  import Figure from "./Figure.svelte";
  import Notices from "./Notices.svelte";
  import type { ShownNotice } from "./offers";
  import Rings from "./Rings.svelte";
  import RingsKey from "./RingsKey.svelte";
  import { nameFields } from "./rings";
  import { tileCols } from "./tile-cols";
  import Words from "./Words.svelte";

  /**
   * What the Limits card shows once the forecast is read: the lead, one tile
   * per Claude account, its unused resets in it, then ChatGPT's accounts the
   * same way, then opencode's plan and the fleet's spend, then
   * each Antigravity account's model groups. Takes
   * its figures and sentences worked out (LimitsBlock.svelte), so the piece
   * can be drawn alone (the skeleton's fixture) and live.
   */
  let {
    lead,
    stale,
    delegate,
    notices,
    claudeTiles,
    claudeUnknown,
    extraText,
    chatgpt,
    openCode,
    antigravity,
    spend,
    onuse,
  }: {
    lead: LimitsLead | null;
    /** Claude's reading is out of date. */
    stale: boolean;
    /** Where new delegates go, and why. */
    delegate: { name: string; why: string } | null;
    /** What Anthropic says of the limits now. */
    notices: ShownNotice[];
    /** Null where there is no Claude tile. */
    claudeTiles: LimitsTile[] | null;
    claudeUnknown: { reason: string; signIn: boolean } | null;
    extraText: string;
    /** Each ChatGPT account. */
    chatgpt: LimitsTile[];
    openCode: LimitsTile | null;
    /** Each Antigravity account's model groups, a tile each. */
    antigravity: LimitsTile[];
    spend: { all: number; today: number; week: number } | null;
    /** The person used one of an account's resets. */
    onuse: (accountId: string, reset: LimitReset) => Promise<AccountResetUse>;
  } = $props();

  /** How many tiles the fullest provider has. */
  const most = $derived(
    Math.max(claudeTiles?.length ?? 0, chatgpt.length, antigravity.length, 1)
  );

  const titleOf = (row: InstanceRow) =>
    row.title ?? row.derivedTitle ?? "untitled session";
  const projectOf = (row: InstanceRow) =>
    row.projectId ? (projectsStore.project(row.projectId)?.name ?? null) : null;
  const tokens = (row: InstanceRow) => {
    const count = row.keepAlive?.contextTokens;
    return count ? `${Math.round(count / 1000)}k` : "";
  };
</script>

{#snippet running(ring: RingAccount)}
  <div class="flex flex-col gap-inside">
    {#if ring.sessions.length > 0}
      <span class="type-meta font-medium text-tx-2"
        >Running
        <span
          data-slot="count"
          class="type-code num leading-none font-medium ms-inside"
          >{ring.sessions.length}</span
        ></span
      >
      <div data-slot="sessions" class="flex flex-col gap-inside">
        {#each ring.sessions as row (row.id)}
          {const project = $derived(projectOf(row))}
          <div
            data-slot="session"
            class="type-meta flex justify-between gap-groups py-inside text-tx"
          >
            <span data-slot="what" class="min-w-0 truncate"
              >{#if project}
                <span data-slot="project" class="text-tx-2">{project}</span>
              {/if}
              {titleOf(row)}</span
            >
            <span class="type-code num leading-none flex-none text-tx-2"
              >{tokens(row)}</span
            >
          </div>
        {/each}
      </div>
    {:else}
      <span class="type-meta text-tx-2">No sessions running</span>
    {/if}
  </div>
{/snippet}

{#snippet tile(
  { ring, figure, resets, say }: LimitsTile,
  index: number,
  said: ShownNotice[]
)}
  <!-- An account stands on the card itself, parted from the row above by
       the hairline: the stat well is the one card-in-card (DESIGN.md, The
       Frame Recesses Rule). -->
  <div
    data-bones-row
    data-slot="tile"
    class="flex min-w-0 flex-col gap-items border-t border-t-ui pt-groups"
    data-account={ring.id}
    data-limit={ring.state === "limit" || undefined}
    data-tile
  >
    <div data-slot="head" class="flex min-w-0 items-center gap-items">
      <span
        data-slot="dot"
        class="size-2 flex-none rounded-pill bg-(color:--c)"
        style:--c={ring.color}
      ></span>
      <AccountName account={nameFields(ring)} wrap />
    </div>
    <div data-slot="mark" class="flex items-center gap-groups">
      <Rings {index} reveal {ring} size={56} />
      <!-- No gap: a figure (24) over a label of two lines (32) is as tall as
           the rings, so what is under them stands level across a row. -->
      <span class="flex min-w-0 flex-col">
        <span
          data-slot="value"
          class="type-title num text-tx data-muted:text-tx-2"
          data-muted={ring.state === "limit" || ring.state === "stale"
            ? true
            : undefined}
          >{#if figure.back}
            <!-- mark-line: a mark set in running text, beside the figure's digits -->
            <span
              aria-hidden="true"
              class="me-inside inline-grid size-icon-16 align-middle text-tx-2"
              data-box><IconRefresh class="size-full" /></span
            >
          {/if}
          <Figure text={figure.figure} /></span
        >
        <small class="type-meta text-tx-2">{figure.label}</small>
      </span>
    </div>
    {#if say.length > 0}
      <p class="m-0 type-body text-tx" data-status>
        <Words parts={say} />
      </p>
    {/if}
    <RingsKey notices={said} {ring} />
    <AccountResets onuse={(reset) => onuse(ring.id, reset)} {resets} {ring} />
    {@render running(ring)}
  </div>
{/snippet}

{#snippet grid(tiles: LimitsTile[], said: ShownNotice[] = [])}
  {const count = $derived(tiles.length)}
  <div
    data-slot="grid"
    class="grid grid-cols-usage-tiles gap-x-groups gap-y-groups"
    style:--tiles-in-2={tileCols(count, most, 2)}
    style:--tiles-in-3={tileCols(count, most, 3)}
    style:--tiles-in-4={tileCols(count, most, 4)}
    style:--tiles-in-5={tileCols(count, most, 5)}
    style:--tiles-in-6={tileCols(count, most, 6)}
    style:--tiles-in-7={tileCols(count, most, 7)}
  >
    {#each tiles as one, i (one.ring.id)}
      {@render tile(one, i, said)}
    {/each}
  </div>
{/snippet}

<div class="@container/tiles flex flex-col gap-groups">
  {#if lead}
    <div data-slot="lead" class="flex flex-col gap-items">
      <p class="flex flex-wrap items-baseline gap-items">
        <span
          data-slot="num"
          class="type-kpi num tracking-tight text-tx data-muted:text-tx-2"
          data-lead-figure
          data-muted={stale || undefined}
          >{#if lead.back}
            <!-- mark-line: a mark set in running text, beside the figure's digits -->
            <span
              aria-hidden="true"
              class="me-inside inline-grid size-icon-20 align-middle text-tx-2"
              data-box><IconRefresh class="size-full" /></span
            >
          {/if}
          <Figure text={lead.figure} /></span
        >
        <span class="type-body text-tx-2">{lead.of}</span>
      </p>
      {#if lead.say.length > 0}
        <p data-slot="sentence" class="type-body max-w-ch-60 text-tx" data-lead>
          <Words parts={lead.say} />
        </p>
      {/if}
    </div>
  {/if}

  <div class="mark-line type-label flex items-center gap-items text-tx">
    <span
      data-slot="glyph"
      aria-hidden="true"
      class="inline-flex size-icon-16"
      data-box><ClaudeIcon class="size-full" /></span
    >
    <span data-slot="name">Claude</span>
    {#if delegate}
      {const why = $derived(delegate.why)}
      <!-- Where new delegates go; why, on a rest or a tap, in placement's
           own terms, so the line holds one line on a phone. -->
      <Tip label={why} side="bottom" tap>
        {#snippet children(props)}
          <span
            {...props}
            aria-label="Delegates go to {delegate.name}. {why}"
            class="type-meta ms-auto whitespace-nowrap text-tx-2"
            data-delegates
            role="img"
            ><Words
              parts={["Delegates go to ", { strong: delegate.name }]}
            /></span
          >
        {/snippet}
      </Tip>
    {/if}
  </div>
  <Notices {notices} />
  {#if claudeTiles}
    {@render grid(claudeTiles, notices)}
    {#if extraText}
      <p class="type-body flex gap-items text-tx">
        <span data-slot="limits-block-label" class="type-label text-tx"
          >Extra usage</span
        >{extraText}
      </p>
    {/if}
  {:else if claudeUnknown}
    <div class="type-body flex flex-wrap items-center gap-items text-tx-2">
      <p>{claudeUnknown.reason}</p>
      {#if claudeUnknown.signIn}
        <Button
          href="/config/accounts"
          icon={IconKey}
          label="Sign in an account"
          size="sm"
          variant="neutral"
        />
      {/if}
    </div>
  {/if}

  {#if chatgpt.length > 0}
    <div class="mark-line type-label flex items-center gap-items text-tx">
      <span
        data-slot="glyph"
        aria-hidden="true"
        class="inline-flex size-icon-16"
        data-box><ProviderLogo provider="openai" size="fill" /></span
      >
      <span data-slot="name">ChatGPT</span>
    </div>
    {@render grid(chatgpt)}
  {/if}

  {#if openCode || (spend && spend.all > 0)}
    <div class="mark-line type-label flex items-center gap-items text-tx">
      <span
        data-slot="glyph"
        aria-hidden="true"
        class="inline-flex size-icon-16"
        data-box><OpenCodeLogo class="size-full" /></span
      >
      <span data-slot="name">opencode Go</span>
    </div>
    {#if openCode}
      {@render grid([openCode])}
    {/if}
    {#if spend && spend.all > 0}
      <p class="type-body flex gap-items text-tx">
        <span data-slot="limits-block-label" class="type-label text-tx"
          >Spend</span
        ><span
          ><span class="num">{money(spend.today)}</span>
          today, <span class="num">{money(spend.week)}</span>
          this week,
          <span class="num">{money(spend.all)}</span>
          all time</span
        >
      </p>
    {/if}
  {/if}

  {#if antigravity.length > 0}
    <div class="mark-line type-label flex items-center gap-items text-tx">
      <span
        data-slot="glyph"
        aria-hidden="true"
        class="inline-flex size-icon-16"
        data-box><LogoAntigravity class="size-full" /></span
      >
      <span data-slot="name">Antigravity</span>
    </div>
    {@render grid(antigravity)}
  {/if}
</div>
