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
  import type { Attachment } from "svelte/attachments";
  // CSS can't: the chips glide between two rows' boxes, read off the page.
  import { crossfade } from "svelte/transition";
  import ProviderLogo from "#lib/components/features/ProviderLogo.svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { EmptyState } from "#lib/components/ui/empty/index.js";
  import * as InputGroup from "#lib/components/ui/input-group/index.js";
  import { Rail } from "#lib/components/ui/rail/index.js";
  import { SectionHeader } from "#lib/components/ui/section-header/index.js";
  import { provideGlide } from "#lib/components/ui/tooltip/glide.js";
  import GlideTip from "#lib/components/ui/tooltip/glide-tip.svelte";
  import {
    IconCloseTab as Clear,
    IconTerminal as Code,
    IconSearch as Search,
  } from "#lib/icons.js";
  import { crossIn, crossOut, lifting, pinned } from "#lib/platform/arrives.js";
  import { autowidth } from "#lib/platform/motion/autosize.svelte.js";
  import {
    dur,
    easeInOut,
    motionOk,
  } from "#lib/platform/motion/curves.svelte.js";
  import { ListSwap } from "#lib/platform/motion/list-swap.svelte.js";
  import type { LimitRow } from "../accounts/room";
  import HarnessBlock from "../HarnessBlock.svelte";
  import HarnessLogo from "../HarnessLogo.svelte";
  import type { HarnessBlock as HarnessBlockData } from "../harness-block.svelte";
  import { startFixWay } from "../harness-offer.svelte";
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
     * one not installed is, and, of the chosen one, in the list's place
     * (`onleave`).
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
     * Install (`refusal`). The chosen harness signed out shows its state with
     * no press: it lists nothing until it is signed in. Without it, such a
     * harness stays disabled on the rail.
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
  const harnessName = (kind: HarnessKind) =>
    TABS.find((tab) => tab.id === kind)?.name ?? kind;
  let listHarness = $state<HarnessKind>(untrack(() => harness));
  /**
   * The harness change's list swap (motion/list-swap). The list's box
   * (`h-75`, 300px; `h-52` in the phone's sheet, so the form fits its
   * room with Start on screen) shows four to six rows, never eight: the rows past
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
  /** Whose state shows: the harness pressed, else the chosen one signed out. */
  const shownOff = $derived(
    railItems.find((tab) => tab.id === shown && tab.off) ??
      railItems.find((tab) => tab.id === harness && tab.unsigned && onleave)
  );
  $effect(() => {
    // biome-ignore lint/complexity/noVoid: read-only dependency, the chosen harness
    void harness;
    shown = null;
  });
  /**
   * What the shown harness says in the list's place: not signed in, its
   * sign-in; not installed, the machine's refusal of it and its
   * Install press (HarnessBlock), or, with none read, that it isn't there.
   */
  const fix = $derived(
    shownOff &&
      (shownOff.unsigned
        ? {
            harness: shownOff.id,
            title: accountsWords.problem.missingOn(machineName, 0),
            act: {
              label: accountsWords.setup.signIn,
              href: startFixWay("sign-in", shownOff.id, machineName).href,
              onclick: () => onleave?.(),
            },
            block: null,
          }
        : {
            harness: shownOff.id,
            title: spawnWords.model.harnessNotOn(
              harnessName(shownOff.id),
              machineName
            ),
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
    fallback: (node) =>
      node instanceof HTMLElement ? crossIn(node)() : { duration: 0 },
  });
  const TOOLS = { key: "tools" };
  /** What stands in the list's place: the swap's own slide while a harness's rows come in, else a fade. */
  const noneIn = (node: HTMLElement) =>
    swap.phase === "in" && motionOk.current ? { duration: 0 } : crossIn(node);
  /**
   * The pane's views swapping as the rows do (motion/list-swap): the
   * chosen harness's search and list, and the state of a harness pressed
   * that can't be chosen. The view going leaves the way the rows leave, the
   * one coming slides in as the first row would, from the side the rail
   * moved toward; nothing in the pane is laid out again, the state standing
   * over the list's place.
   */
  const pane = new ListSwap<never>();
  /** The search and the list as a view that stays mounted: leaving as a state comes, coming in as it goes. */
  const pickView: Attachment<HTMLElement> = (node) => {
    let was = untrack(() => Boolean(fix));
    if (was && motionOk.current) {
      // Built under a state already: away from its first frame.
      untrack(() => pane.turn(node, true));
    }
    $effect(() => {
      const away = Boolean(fix);
      if (away !== was && motionOk.current) {
        untrack(() => pane.turn(node, away));
      }
      was = away;
    });
  };
  const toolsIn = (node: HTMLElement) =>
    motionOk.current ? receive(node, TOOLS) : crossIn(node);
  const toolsOut = (node: HTMLElement) => {
    if (!motionOk.current) {
      return crossOut(node);
    }
    const glide = send(node, TOOLS);
    return () => lifting(node, pinned(node), glide());
  };

  /** The view the pane last stood on: a harness's state (`off`), or the list, and the harness the rail stood on. */
  let was = untrack(() => ({
    off: shownOff?.id ?? null,
    at: shownOff?.id ?? harness,
  }));
  // Before the DOM updates, so the rows leaving and the view going are
  // drawn from the frame that changes them (DecisionsView's swap).
  $effect.pre(() => {
    const off = shownOff?.id ?? null;
    const next = harness;
    const at = off ?? next;
    untrack(() => {
      const dir = HARNESSES.indexOf(at) >= HARNESSES.indexOf(was.at) ? 1 : -1;
      if (off !== was.off) {
        pane.swap([], dir);
      }
      if (next !== listHarness) {
        // List to list, the rows swap: the new ones mount at once and the
        // old ones keep animating in a layer above them, the two staggers
        // overlapping. Swapping only after the exit finished left a dead
        // beat between them, and froze `pick` for the whole of that wait.
        // The rows leaving keep the lead they were drawn with: read from
        // the harness coming in, their makers' marks flashed in as they
        // left. From a harness's state, the list was never on screen: it
        // comes in whole as the view does, nothing leaving it.
        if (was.off === null && off === null) {
          leavingUnled = oneMaker;
          swap.swap(rows, dir, { within: list });
        }
        listHarness = next;
        query = "";
        // A different catalogue entirely; keeping the old scroll offset
        // would land mid-list and misalign the layer that is animating out.
        list?.scrollTo({ top: 0 });
      }
      was = { off, at };
    });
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
    <SectionHeader baseline hue="var(--color-label-cyan)" {label}>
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
      class="model-rail-gap relative grid rail-step-(--rail-step-fine) coarse:rail-step-(--spacing-control-lg) data-railed:grid-cols-(--cols)"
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
              <span class="type-meta text-tx-2"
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
           while a harness that can't be chosen shows its state over them:
           they leave as a view (`pane`), and stand unseen until it goes;
           without motion, nothing leaves and they are hidden. -->
        <div
          data-slot="pick-view"
          class="grid min-w-0 grid-cols-1 data-gone:invisible"
          data-gone={(fix && !motionOk.current) || undefined}
          inert={Boolean(fix)}
          {@attach pickView}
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
              class="h-full min-w-0 flex-1 p-0 type-body text-ellipsis coarse:text-input-floor text-tx placeholder:text-tx-2"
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
               (design.css `overflow-y-auto`), which keeps it from the page.
               A finger scrolls the list in Mobile Safari because the field
               round it takes no transform under a press (theme.css
               `control`). -->
          <div
            data-slot="list"
            aria-label={spawnWords.model.list(harnessName(listHarness))}
            class={[
              "isolate kit-edge-fade-block relative grid h-75 content-box-start max-phone:h-52 gap-0 overflow-x-hidden overflow-y-auto px-inside pt-inside fold-room-inside",
              noResults && "grid-rows-1",
            ]}
            id={`${uid}-models`}
            role="listbox"
            style:--row-cols={oneMaker ? PICK_ROW_COLS_UNLED : PICK_ROW_COLS}
            tabindex="-1"
            bind:this={list}
          >
            {#if swap.leaving.length}
              <div
                aria-hidden="true"
                class="pointer-events-none absolute top-inside right-inside left-inside grid content-box-start gap-0"
                data-leaving
                inert
                style:--row-cols={leavingUnled
                  ? PICK_ROW_COLS_UNLED
                  : PICK_ROW_COLS}
              >
                {#each swap.leaving as entry (entry.id)}
                  {@render row(
                    entry,
                    false,
                    leavingUnled,
                    false,
                    swap.leaveAnim()
                  )}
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
              <!-- Illustrated, meaningful, recoverable (L-adbeb0): a search
                   that matches nothing clears; a list the hub couldn't
                   read waits on its own retry; none reported says so. -->
              <div
                data-slot="none"
                class="px-items"
                in:noneIn
                out:crossOut
                style:animation={swap.rowAnim(0)}
              >
                {#if q}
                  <EmptyState
                    fits
                    actionSize="sm"
                    clear={() => {
                      query = "";
                    }}
                    kind="no-results"
                    scene="session-missing"
                    title={spawnWords.model.noMatch(
                      harnessName(listHarness),
                      query
                    )}
                  />
                {:else if unread}
                  <EmptyState
                    fits
                    kind="waiting"
                    line={unread}
                    scene="tools"
                    title={spawnWords.model.unreadTitle(
                      harnessName(listHarness)
                    )}
                  />
                {:else}
                  <EmptyState
                    fits
                    kind="waiting"
                    scene="tools"
                    title={spawnWords.model.noneReported(
                      harnessName(listHarness)
                    )}
                  />
                {/if}
              </div>
            {/if}
            {#each rows as entry, i (`${swap.gen}:${entry.id}`)}
              {const picked = $derived(entry.id === selectedId)}
              <!-- One row to the list, its chips (the chosen one's run
                   settings) in its own trailing tracks, under the one
                   fill. While a harness's rows slide in, the pick's fill
                   waits for them (`settled`). -->
              {@render row(
                entry,
                true,
                oneMaker,
                picked && Boolean(tools),
                swap.rowAnim(i, 0, entry.id),
                picked && swap.phase !== "in"
              )}
            {/each}
          </div>
        </div>
        {#each fix ? [fix] : [] as off (off.harness)}
          <!-- Its state in the list's place: why it can't be chosen on this
             machine, and its way on: its Install, run here, or its sign-in,
             which the frame closes for. Keyed by its harness, so pressing
             another that can't be chosen swaps it as a view too. -->
          <div
            data-slot="off"
            class="absolute inset-0 flex flex-col overflow-y-auto fold-room-0 px-inset"
            transition:pane.view
          >
            <!-- Illustrated, meaningful, recoverable, centred in the list's
                 place: the harness's own mark, what happened, and its way
                 on: the machine's Install (HarnessBlock, its why said by
                 the title), or its sign-in. Its way is neutral: Start stays
                 the form's one primary, the chosen harness unchanged. -->
            {#if off.block && refusal}
              {const block = $derived(off.block)}
              {const at = $derived(refusal)}
              <EmptyState actionSize="sm" centred title={off.title}>
                {#snippet figure()}
                  <HarnessLogo class="size-12" harness={off.harness} />
                {/snippet}
                {#snippet more()}
                  <HarnessBlock
                    {block}
                    machineId={at.machineId}
                    online={at.online}
                    said
                  />
                {/snippet}
              </EmptyState>
            {:else}
              <EmptyState
                actionSize="sm"
                centred
                secondary={off.act}
                title={off.title}
              >
                {#snippet figure()}
                  <HarnessLogo class="size-12" harness={off.harness} />
                {/snippet}
              </EmptyState>
            {/if}
          </div>
        {/each}
      </div>
    </div>
  </InputGroup.Root>
</section>
<GlideTip tether={tips} />

<!-- Every model is a PickRow (one row for every account and model list):
     its maker's mark, its name, and its second line: why it can't be picked,
     the limit it is at on the account it would run on (`limitOf`), or its
     id. -->
{#snippet row(
  entry: ModelEntry,
  live: boolean,
  unled = oneMaker,
  withTools = false,
  animation = "none",
  settled = false
)}
  {const reason = $derived(
    unavailable?.(entry) ?? (entry.isCustom ? undefined : offHere(entry))
  )}
  {const limit = $derived(reason ? undefined : limitOf?.(entry.id))}
  {const detail = $derived(reason ?? limit?.detail ?? entry.id)}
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
    full={limit?.why ?? undefined}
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
    swapped={{ key: entry.id, from: swap.starts.get(entry.id) }}
    {animation}
    {settled}
    tools={withTools ? chips : undefined}
    tracks
    class="motion-safe:transition-[grid-template-columns] motion-safe:duration-(--duration-base) motion-safe:ease-out"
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

<!-- The chosen row's run settings, gliding between rows as the pick moves. -->
{#snippet chips()}
  {#if tools}
    <div
      data-slot="chips"
      class="flex items-center gap-inside"
      in:toolsIn
      out:toolsOut
    >
      <ToolChips marks {tools} />
    </div>
  {/if}
{/snippet}
