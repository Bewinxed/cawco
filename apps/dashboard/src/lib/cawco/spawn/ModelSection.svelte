<script lang="ts">
  import {
    descriptorOf,
    HARNESSES,
    type HarnessKind,
  } from "@cawco/core/harness/kinds";
  import { machineLabel } from "@cawco/core/machine-names";
  import { modelRun } from "@cawco/core/model-names";
  /**
   * Model (§1.6, §2.9): harness tabs, one search/custom-id field, the model
   * list with the slide-swap on harness change; the list is the app's
   * catalogue, canonical names only.
   */
  import { accountsWords } from "@cawco/core/words/accounts";
  import { limitPickWords } from "@cawco/core/words/limit-picks";
  import { spawnWords } from "@cawco/core/words/spawn";
  import { untrack } from "svelte";
  import { crossfade } from "svelte/transition";
  import ProviderLogo from "#lib/components/features/ProviderLogo.svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { EmptyState } from "#lib/components/ui/empty/index.js";
  import { highlight } from "#lib/components/ui/highlight/highlight.svelte.js";
  import * as InputGroup from "#lib/components/ui/input-group/index.js";
  import { Rail } from "#lib/components/ui/rail/index.js";
  import { SectionHeader } from "#lib/components/ui/section-header/index.js";
  import { provideGlide } from "#lib/components/ui/tooltip/glide.js";
  import GlideTip from "#lib/components/ui/tooltip/glide-tip.svelte";
  import {
    IconCloseTab as Clear,
    IconTerminal as Code,
    IconKey,
    IconSearch as Search,
  } from "#lib/icons.js";
  import { autowidth } from "#lib/platform/motion/autosize.svelte.js";
  import {
    crossIn,
    crossOut,
    dur,
    easeInOut,
    lifting,
    motionOk,
    pinned,
  } from "#lib/platform/motion/curves.svelte.js";
  import { unfold } from "#lib/platform/motion/fold.svelte.js";
  import { ListSwap } from "#lib/platform/motion/list-swap.svelte.js";
  import type { LimitRow } from "../accounts/room";
  import HarnessBlock from "../HarnessBlock.svelte";
  import HarnessLogo from "../HarnessLogo.svelte";
  import type { HarnessBlock as HarnessBlockData } from "../harness-block.svelte";
  import { models, rememberModel } from "../models.svelte";
  import { PICK_ROW_COLS, PICK_ROW_COLS_UNLED } from "../pick/PickList.svelte";
  import PickRow from "../pick/PickRow.svelte";
  import { providerOf } from "../provider";
  import { boardStore } from "../stores/board.svelte";
  import AccountChip, { type AccountTool } from "./AccountChip.svelte";
  import {
    groupModelEntries,
    isIdShaped,
    type ModelEntry,
    matchesQuery,
  } from "./model-entries";
  import { listedModels } from "./modelUse.svelte";
  import ToolChips, { type ModelTools } from "./ToolChips.svelte";

  let {
    harness,
    onharness,
    installed,
    unsigned = [],
    machineName,
    machineIds,
    model,
    onmodel,
    runtime = false,
    tools,
    account,
    label = spawnWords.form.model,
    unavailable,
    limitOf,
    onforce,
    onleave,
    refusal,
  }: {
    harness: HarnessKind;
    onharness: (harness: HarnessKind) => void;
    installed: HarnessKind[];
    /**
     * Of `installed`, those no account is signed in for where the session
     * would run (harness-offer.svelte.ts): no choice, said so on the rail as
     * one not installed is.
     */
    unsigned?: readonly HarnessKind[];
    machineName: string;
    /** The machines the model will run on: a model one of them does not run is marked so on its row. */
    machineIds: string[];
    model: string;
    onmodel: (id: string) => void;
    runtime?: boolean;
    tools?: ModelTools;
    /**
     * The account the session runs on, a chip on the heading's line: it
     * follows the harness, not the model row, so it never takes a row's room.
     * Absent where there is no choice.
     */
    account?: AccountTool | null;
    /** The section's heading. */
    label?: string;
    /** Why a model cannot be picked here, shown on its row; nothing when it can. */
    unavailable?: (entry: ModelEntry) => string | undefined;
    /**
     * A model's limit on the account it would run on (accounts/room.ts
     * `limitRowOf`): its row's second line, and whether it is at its limit,
     * checked again, or holding its pick. Absent where no account binds it.
     */
    limitOf?: (id: string) => LimitRow | undefined;
    /** Pick anyway on a row holding its pick past a limit. */
    onforce?: (id: string) => void;
    /**
     * The frame lets the person go to the page that signs a harness in
     * (Accounts), and closes as they follow it. Given, a harness that can't
     * be chosen here answers a press, by finger or pointer, with its state
     * in the list's place: not signed in, and that page; not installed, its
     * Install (`refusal`). Without it, such a harness stays disabled on the
     * rail.
     */
    onleave?: () => void;
    /**
     * Where a harness not installed on the machine is put on: the machine's
     * refusal of it (harness-block `harnessBlockOf`), drawn in the list's
     * place as HarnessBlock draws it everywhere, why and its Install press.
     */
    refusal?: {
      blockOf: (harness: HarnessKind) => HarnessBlockData | null;
      machineId: string;
      online: boolean;
    };
  } = $props();
  const uid = $props.id();
  /** The list's one tooltip, gliding row to row (glide.ts), as a bar's glass has one. */
  const tips = provideGlide();
  const TABS: { id: HarnessKind; name: string }[] = HARNESSES.map((id) => ({
    id,
    name: descriptorOf(id).words.name,
  }));
  const VENDOR: Record<string, string> = {
    anthropic: "Anthropic",
    openai: "OpenAI",
    google: "Google",
    deepseek: "DeepSeek",
    moonshot: "Moonshot AI",
    qwen: "Qwen",
    xai: "xAI",
    zhipu: "Z.ai",
    minimax: "MiniMax",
    mistral: "Mistral",
    meta: "Meta",
    nvidia: "NVIDIA",
  };
  const harnessName = (kind: HarnessKind) =>
    TABS.find((tab) => tab.id === kind)?.name ?? kind;
  let listHarness = $state<HarnessKind>(untrack(() => harness));
  /**
   * The harness change's list swap (motion/list-swap). The list's box
   * (`h-75`, 300px) shows five or six rows, never eight: the rows past
   * those come in at rest under its edge, unseen. Each one's entrance was a
   * layer of its own, painted and composited on every frame of the form's
   * slide.
   */
  const swap = new ListSwap<ModelEntry>(
    untrack(() => !runtime),
    {
      shows: 8,
    }
  );
  let query = $state("");
  /** Whether the rows leaving were drawn with their lead column closed. */
  let leavingUnled = $state(false);
  let list = $state<HTMLDivElement>();
  /**
   * The rail (motion/Rail) shows marks only; the name rides one label that
   * slides and re-labels between them.
   */
  const railItems = $derived(
    TABS.map((tab) => {
      const off =
        !installed.some((kind) => kind === tab.id) ||
        unsigned.some((kind) => kind === tab.id);
      return {
        id: tab.id,
        label: tab.name,
        disabled: off && !onleave,
        off,
        unsigned: unsigned.some((kind) => kind === tab.id),
      };
    })
  );
  /**
   * The harness pressed on the rail that can't be chosen here, whose state
   * the list's place shows; none while the rail stands on the harness
   * chosen. It goes as the chosen harness changes, or as it can be chosen.
   */
  let shown = $state<HarnessKind | null>(null);
  const shownOff = $derived(
    railItems.find((tab) => tab.id === shown && tab.off)
  );
  $effect(() => {
    // biome-ignore lint/complexity/noVoid: read-only dependency, the chosen harness
    void harness;
    shown = null;
  });
  /**
   * What the shown harness says in the list's place: not signed in, its
   * way to Accounts; not installed, the machine's refusal of it and its
   * Install press (HarnessBlock), or, with none read, that it isn't there.
   */
  const fix = $derived(
    shownOff &&
      (shownOff.unsigned
        ? {
            title: accountsWords.problem.missingOn(machineName, 0),
            act: {
              label: accountsWords.setup.openAccounts,
              href: "/config/accounts",
              onclick: () => onleave?.(),
            },
            block: null,
          }
        : {
            title: spawnWords.model.notInstalledOn(machineName),
            act: undefined,
            block: refusal?.blockOf(shownOff.id) ?? null,
          })
  );
  let accountOpen = $state(false);

  /**
   * The chosen model's run settings glide from the row it leaves to the one
   * picked, beside the fill. The pair stands in the flow of each; the one
   * leaving is lifted out of it as it goes (motion/curves `lifting`), so only
   * the picked option is ever taller than a row. Without motion, or with no
   * pair to glide from, they cross-fade in place.
   */
  const [send, receive] = crossfade({
    duration: () => dur("--duration-base"),
    easing: easeInOut,
    fallback: (node) => crossIn(node),
  });
  const TOOLS = { key: "tools" };
  /** What stands in the list's place: the swap's own slide while a harness's rows come in, else a fade. */
  const noneIn = (node: HTMLElement) =>
    swap.phase === "in" && motionOk.current ? { duration: 0 } : crossIn(node);
  const toolsIn = (node: HTMLElement) =>
    motionOk.current ? receive(node, TOOLS) : crossIn(node);
  const toolsOut = (node: HTMLElement) => {
    if (!motionOk.current) {
      return crossOut(node);
    }
    const glide = send(node, TOOLS);
    return () => lifting(node, pinned(node), glide());
  };
  /**
   * The chips' line, on a line of its own under the name (a phone), folds
   * open and shut from its drawn height (motion/fold `unfold`): the option
   * leaving and the one picked change height together, so no row between
   * them steps by a line (DESIGN, The Interruptible Rule). Only the fold's
   * height and edges: its clip would cut the chips gliding in through the
   * line, and its fade would fade them twice. Beside the name the line is
   * the row's own, and has no height of its own to fold.
   */
  const FOLDS = /^(height|padding|border|margin)/u;
  const line = (
    node: HTMLElement,
    _: unknown,
    options: { direction?: "in" | "out" | "both" }
  ) => {
    // Beside the name (a desk, where the row doesn't wrap) the line is the
    // row's own: folding it there set it a whole line's basis on a line it
    // shares, and the name was squeezed to nothing while the chips moved.
    const parent = node.parentElement;
    if (!parent || getComputedStyle(parent).flexWrap === "nowrap") {
      return { duration: 0 };
    }
    const fold = unfold(node, {}, options);
    const { css } = fold;
    // A whole line to itself while it folds: emptied of its chips as they
    // glide away, it would fit beside the name again and leave its line at once.
    return {
      ...fold,
      css:
        css &&
        ((t: number, u: number) =>
          [
            "flex-basis: 100%",
            ...css(t, u)
              .split("; ")
              .filter((one) => FOLDS.test(one)),
          ].join("; ")),
    };
  };

  $effect(() => {
    const next = harness;
    if (next === untrack(() => listHarness)) {
      return;
    }
    // The new list mounts immediately and the old rows keep animating in a
    // layer above it, so the two staggers overlap. Swapping only after the
    // exit finished left a dead beat between them, and it also froze `pick`
    // for the whole of that wait.
    // The rows leaving keep the lead they were drawn with: read from the
    // harness coming in, their makers' marks flashed in as they left.
    leavingUnled = untrack(() => oneMaker);
    swap.swap(
      untrack(() => rows),
      HARNESSES.indexOf(next) > HARNESSES.indexOf(untrack(() => listHarness))
        ? 1
        : -1
    );
    listHarness = next;
    query = "";
    // A different catalogue entirely; keeping the old scroll offset would
    // land mid-list and misalign the layer that is animating out.
    untrack(() => list)?.scrollTo({ top: 0 });
  });

  const recent = $derived(models.recentFor(listHarness, machineIds));
  /** Every model the hub knows the harness runs: a machine chosen only marks those it doesn't run there. */
  const listed = $derived(listedModels(listHarness, recent));
  const use = $derived(listed.use);
  const entries = $derived(listed.entries);
  /**
   * The maker's mark would only repeat down the list, so the lead column
   * closes and the marks fade: a harness that runs one maker's models
   * (Claude Code's are all Anthropic's) listing models of one maker. A
   * harness that holds a sign-in per provider (pi, OpenCode) runs any
   * provider's, so its mark says which one even on a list of one. The
   * harness's own default row names no maker and does not count.
   */
  const oneMaker = $derived.by(() => {
    const login = descriptorOf(listHarness);
    if (login.homeLogin === "credentials" && login.soleProvider === null) {
      return false;
    }
    return (
      new Set(entries.flatMap((entry) => providerOf(entry.id) ?? [])).size <= 1
    );
  });
  /** Each chosen machine's models, by the id an entry carries. */
  const runsOn = $derived(
    machineIds.map((id) => ({
      id,
      runs: new Set(models.forHarness(listHarness, [id]).map(modelRun)),
    }))
  );
  /** Why `entry` can't run where the session will: the first chosen machine that doesn't list it. */
  const offHere = (entry: ModelEntry): string | undefined => {
    const lacking = runsOn.find((one) => !one.runs.has(entry.id));
    return lacking
      ? spawnWords.model.notOn(
          machineLabel(
            boardStore.machines.find((row) => row.machineId === lacking.id)
              ?.hostname ?? lacking.id
          )
        )
      : undefined;
  };
  const q = $derived(query.trim().toLowerCase());
  const rows = $derived(
    groupModelEntries(entries, use, recent).flatMap((group) =>
      group.entries.filter((entry) => !q || matchesQuery(entry, q))
    )
  );
  const selectedId = $derived(
    model || entries.find((entry) => entry.isDefault)?.id || ""
  );
  const exact = $derived(
    entries.some(
      (entry) =>
        entry.id.toLowerCase() === q ||
        entry.aliases.some((alias) => alias.toLowerCase() === q)
    ) || recent.some((id) => id.toLowerCase() === q)
  );
  /**
   * The typed id as a row of its own, when it is one the hub would start a
   * session on here (models `admits`); one it would refuse is never offered.
   */
  const showCustomRow = $derived(
    q.length >= 3 &&
      !exact &&
      isIdShaped(query.trim()) &&
      models.admits(listHarness, query.trim(), machineIds)
  );
  /** Why the harness lists nothing to pick here, when its list is unread. */
  const unread = $derived(models.unread(listHarness));
  const noResults = $derived(rows.length === 0 && !showCustomRow);
  const vendor = (id: string) => VENDOR[providerOf(id) ?? ""] ?? "";
  function pick(entry: ModelEntry) {
    if (entry.isCustom) {
      rememberModel(entry.id, listHarness);
    }
    onmodel(entry.id);
  }
  function pickCustom() {
    const id = query.trim();
    rememberModel(id, listHarness);
    onmodel(id);
    query = "";
  }
</script>

<section data-slot="model" class="grid gap-items">
  {#if !runtime}
    <SectionHeader hue="var(--color-label-cyan)" {label}>
      {#snippet right()}
        {#if account}
          <span class="flex min-w-0 justify-end">
            <AccountChip
              id={uid}
              onchange={(value) => {
                accountOpen = value;
              }}
              open={accountOpen}
              tool={account}
            />
          </span>
        {/if}
      {/snippet}
    </SectionHeader>
  {/if}
  <InputGroup.Root data-slot="picker" look="frame">
    <div
      class="model-rail-gap relative grid rounded-sm rail-step-(--rail-step-fine) coarse:rail-step-(--spacing-control-lg) data-railed:grid-cols-(--cols)"
      data-railed={!runtime || undefined}
      style:--cols="auto minmax(0, 1fr)"
      style:--rail-step-fine={"var(--spacing-model-section-rail-step-fine)"}
    >
      {#if !runtime}
        <Rail
          axis="y"
          look="harness"
          stagger
          items={railItems}
          label={spawnWords.model.harness}
          onpick={(id: string) => {
            const picked = railItems.find((tab) => tab.id === id);
            if (!picked) {
              return;
            }
            if (picked.off) {
              shown = picked.id;
              return;
            }
            shown = null;
            onharness(picked.id);
          }}
          value={shownOff?.id ?? harness}
        >
          {#snippet item(tab: (typeof railItems)[number])}
            <!-- One that can't be chosen here reads as one, faded as a
               disabled control is, and still answers a press. -->
            <span
              class="grid place-items-center data-off:opacity-50"
              data-off={(tab.off && !tab.disabled) || undefined}
              ><HarnessLogo harness={tab.id} /></span
            >
            {#if tab.unsigned}
              <span class="sr-only"
                >{accountsWords.problem.missingOn(machineName, 0)}</span
              >
            {:else if tab.off}
              <span class="sr-only"
                >{spawnWords.model.notInstalledOn(machineName)}</span
              >
            {/if}
          {/snippet}
          {#snippet tipExtra(tab: (typeof railItems)[number])}
            {#if tab.off}
              <span
                class="type-label leading-none tracking-caps uppercase opacity-60"
                >{tab.unsigned
                  ? accountsWords.machines.state["signed-out"]
                  : spawnWords.model.notInstalled}</span
              >
            {/if}
          {/snippet}
        </Rail>
      {/if}
      <div data-slot="pick" class="relative grid min-w-0">
        <!-- The search and the list stand built and keep the pane's size
           while a harness that can't be chosen shows its state over them. -->
        <div
          class="contents data-off:invisible"
          data-off={fix ? "" : undefined}
          inert={Boolean(fix)}
        >
          <label
            data-slot="search"
            class="flex h-control-lg items-center gap-items border-b border-b-ui px-inset"
          >
            <Search
              data-model-section-lead
              class="size-icon-16 flex-none text-tx-2"
            />
            <input
              aria-controls={`${uid}-models`}
              aria-label={spawnWords.searchModels}
              autocapitalize="off"
              autocorrect="off"
              class="h-full min-w-0 flex-1 p-0 type-body coarse:text-input-floor text-tx placeholder:text-tx-2"
              id={`${uid}-search`}
              oninput={(event) => {
                query = event.currentTarget.value;
              }}
              onkeydown={(event) => {
                if (event.key === "Enter" && showCustomRow) {
                  event.preventDefault();
                  pickCustom();
                } else if (event.key === "Escape" && query) {
                  event.stopPropagation();
                  query = "";
                }
              }}
              placeholder={spawnWords.model.search}
              spellcheck="false"
              value={query}
              {@attach autowidth(() => query)}
            />
            {#if query}
              <Button
                data-slot="clear"
                aria-label={spawnWords.model.clear}
                icon={Clear}
                onclick={() => {
                  query = "";
                }}
                size="icon-xs"
                tone="quiet"
                variant="ghost"
              />
            {/if}
          </label>

          <!-- A drag that reaches the list's end goes on to the sheet's body
               (`overscroll-y-auto` over the house's contain on every
               scroller, design.css), which keeps it from the page. A finger
               scrolls the list in Mobile Safari because the field round it
               takes no transform under a press (theme.css `control`). -->
          <div
            data-slot="list"
            aria-label={spawnWords.model.list(harnessName(listHarness))}
            class="isolate kit-edge-fade-block relative grid h-75 content-box-start gap-0 overflow-x-hidden overflow-y-auto overscroll-y-auto px-inside pt-inside fold-room-inside"
            id={`${uid}-models`}
            role="listbox"
            style:--row-cols={oneMaker ? PICK_ROW_COLS_UNLED : PICK_ROW_COLS}
            tabindex="-1"
            bind:this={list}
            {@attach highlight({
              rows: "[data-model-row]:not([data-off])",
              selected: "[data-model-row][data-active]",
            })}
          >
            {#if swap.leaving.length}
              <div
                aria-hidden="true"
                class="pointer-events-none absolute top-inside right-inside left-inside grid content-box-start gap-inside"
                data-leaving
                inert
                style:--row-cols={leavingUnled
                  ? PICK_ROW_COLS_UNLED
                  : PICK_ROW_COLS}
              >
                {#each swap.leaving as entry (entry.id)}
                  <div style:animation={swap.leaveAnim()}>
                    {@render row(entry, false, leavingUnled)}
                  </div>
                {/each}
              </div>
            {/if}
            <!-- One slot for the custom row and the empty line, ahead of the rows:
             the one leaving keeps its place while the other fades in. The
             custom row lays out on the rows' tracks as they do (`tracks`). -->
            {#if showCustomRow}
              <div in:crossIn out:crossOut>
                <PickRow
                  detail={query}
                  full={query}
                  mono
                  name={spawnWords.model.custom}
                  onpick={pickCustom}
                  picked={false}
                  tracks
                >
                  {#snippet lead()}
                    <Code class="size-icon-16 text-tx-2" />
                  {/snippet}
                </PickRow>
              </div>
            {:else if noResults}
              <!-- Coming in with a harness switch, it slides in as the first
                   row would, the old rows leaving as it comes; typed into
                   being (a search that matches nothing) it fades in. -->
              <div
                data-slot="none"
                class="type-meta grid place-items-center gap-items px-items py-groups text-center text-pretty text-tx-2"
                in:noneIn
                out:crossOut
                style:animation={swap.rowAnim(0)}
              >
                {#if unread}
                  {unread}
                {:else if q}
                  {spawnWords.model.noMatch(harnessName(listHarness), query)}
                {:else}
                  {spawnWords.model.noneReported(harnessName(listHarness))}
                {/if}
              </div>
            {/if}
            {#each rows as entry, i (`${swap.gen}:${entry.id}`)}
              {@const picked = entry.id === selectedId}
              {@const off = Boolean(
                unavailable?.(entry) ??
                (entry.isCustom ? undefined : offHere(entry))
              )}
              <!-- A row, and on the chosen one its run settings, in its flow: at
               the row's end on a desk, the name giving way to them (cut, its
               whole in the tooltip); on a line of their own under it on a
               phone. -->
              <!-- The row with its chips is one row to the list: the hover
                   ghost and the selection pill stand under both. While a
                   harness's rows slide in, the pill waits for them
                   (`data-active`): standing at once, it was a bare block
                   the rows arrived onto. -->
              <div
                data-slot="option"
                class="relative flex items-center justify-end rounded-sm max-phone:flex-wrap"
                data-model-row
                data-off={off || undefined}
                data-picked={picked || undefined}
                data-active={(picked && swap.phase !== "in") || undefined}
                style:animation={swap.rowAnim(i)}
              >
                {@render row(entry, true)}
                {#if picked && tools}
                  <!-- The chips' line folds open and shut under the name, so the
                   rows after it glide; the chips glide between rows in it. -->
                  <div
                    data-slot="tools"
                    class="flex h-control-lg flex-none items-center justify-end ps-inside pe-inset"
                    in:line
                    out:line
                  >
                    <div
                      data-slot="chips"
                      class="flex items-center gap-inside"
                      in:toolsIn
                      out:toolsOut
                    >
                      <ToolChips marks {tools} />
                    </div>
                  </div>
                {/if}
              </div>
            {/each}
          </div>
        </div>
        {#if fix}
          <!-- Its state in the list's place: why it can't be chosen on this
             machine, and its way on: its Install, run here, or Accounts,
             which the frame closes for. -->
          <div
            data-slot="off"
            class="absolute inset-0 overflow-y-auto fold-room-0 px-inset"
            in:noneIn
            out:crossOut
            style:animation={swap.rowAnim(0)}
          >
            {#if fix.block && refusal}
              <!-- Its press in the neutral role: Start is the form's one
                 primary. -->
              <div class="py-groups">
                <HarnessBlock
                  block={fix.block}
                  machineId={refusal.machineId}
                  online={refusal.online}
                />
              </div>
            {:else}
              <EmptyState
                icon={fix.act ? IconKey : Code}
                primary={fix.act}
                title={fix.title}
              />
            {/if}
          </div>
        {/if}
      </div>
    </div>
  </InputGroup.Root>
</section>
<GlideTip tether={tips} />

<!-- Every model is a PickRow (one row for every account and model list):
     its maker's mark, its name, and its second line: why it can't be picked,
     the limit it is at on the account it would run on (`limitOf`), or its
     id. -->
{#snippet row(entry: ModelEntry, live: boolean, unled = oneMaker)}
  {@const reason =
    unavailable?.(entry) ?? (entry.isCustom ? undefined : offHere(entry))}
  {@const limit = reason ? undefined : limitOf?.(entry.id)}
  {@const detail = reason ?? limit?.detail ?? entry.id}
  <!-- The row holds a PickList's tracks itself (`tracks`, `--row-cols` set
       once on the list); beside the chosen row's chips it is the option's
       flexible part. -->
  <PickRow
    checking={live && Boolean(limit?.checking)}
    {detail}
    disabled={Boolean(reason)}
    force={live && limit?.held && onforce
      ? {
          action: limitPickWords.pickAnyway,
          onforce: () => onforce(entry.id),
        }
      : undefined}
    full={[
      `${entry.id}${vendor(entry.id) ? ` by ${vendor(entry.id)}` : ""}`,
      reason || limit ? detail : null,
      limit?.why,
    ]
      .filter(Boolean)
      .join("\n")}
    limited={Boolean(limit?.limited)}
    mono={!(reason || limit)}
    name={entry.name}
    onpick={() => {
      if (live) {
        pick(entry);
      }
    }}
    picked={live && entry.id === selectedId}
    pilled
    tracks
    class="min-w-0 shrink grow basis-48 motion-safe:transition-[grid-template-columns] motion-safe:duration-(--duration-base) motion-safe:ease-out"
  >
    {#snippet lead()}
      <span
        class="grid place-items-center transition-opacity duration-(--duration-fast) ease-out data-gone:opacity-0"
        data-gone={unled || undefined}
      >
        {#if providerOf(entry.id)}
          <ProviderLogo model={entry.id} size="control" />
        {:else}
          <HarnessLogo harness={listHarness} />
        {/if}
      </span>
    {/snippet}
  </PickRow>
{/snippet}
