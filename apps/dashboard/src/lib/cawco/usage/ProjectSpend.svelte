<script lang="ts">
  import type { CapPeriod, OnCap } from "@cawco/core/areas";
  import type { ProjectSpend } from "@cawco/core/project-conversation";
  import { waitWords } from "@cawco/core/words/waits";
  import { hubDown } from "#lib/cawco/config/hub.svelte.js";
  import {
    projectSpend,
    projectsStore,
    setProjectBudget,
    setProjectCap,
  } from "#lib/cawco/stores/projects.svelte.js";
  import { usd } from "#lib/cawco/usage.js";
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import {
    TabItem,
    Tabs,
    TabsList,
  } from "#lib/components/ui/fluid-tabs/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import {
    NativeSelect,
    NativeSelectOption,
  } from "#lib/components/ui/native-select/index.js";
  import * as Popover from "#lib/components/ui/popover/index.js";
  import usageProjectSpendBones from "#lib/components/ui/skeleton/bones/usage-project-spend.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import { failureWords } from "#lib/platform/hub-read.js";
  import ProjectSpendView from "./ProjectSpendView.svelte";

  const primary = claimPrimary();

  /**
   * One project's spend (fable-lead-switch.md §2): five tiles — today, this
   * month, its Caw's share this month, its budget (its spend cap for a day
   * or a month, what reaching it does, and the way to set it), and what one
   * attempt may spend — then
   * a ledger: each task's attempts with what they cost and how the newest
   * stands, the project's conversations and every other session, as their
   * sessions reported it. A row opens its task.
   */

  let {
    projectId,
    projectName,
    leadOn,
  }: { projectId: string; projectName: string; leadOn: boolean | null } =
    $props();

  let spend = $state<ProjectSpend | null>(null);
  let refused = $state<string | null>(null);

  async function read(id: string) {
    try {
      const answer = await projectSpend(id);
      if (id === projectId) {
        spend = answer;
        refused = null;
      }
    } catch (error) {
      refused = failureWords(error);
    }
  }
  $effect(() => {
    spend = null;
    read(projectId);
  });

  /** The budget as one line: each limit it sets, an attempt at a time. */
  const budgetLine = $derived.by(() => {
    const budget = spend?.budget;
    if (!budget) {
      return "None";
    }
    return [
      budget.usd === undefined ? null : usd(budget.usd),
      budget.turns === undefined ? null : `${budget.turns} turns`,
      budget.minutes === undefined ? null : `${budget.minutes} min`,
    ]
      .filter(Boolean)
      .join(", ");
  });

  let budgetOpen = $state(false);
  let amount = $state("");
  let turns = $state("");
  let minutes = $state("");
  let saving = $state(false);
  let budgetRefused = $state<string | null>(null);
  $effect(() => {
    if (budgetOpen) {
      amount = spend?.budget?.usd?.toString() ?? "";
      turns = spend?.budget?.turns?.toString() ?? "";
      minutes = spend?.budget?.minutes?.toString() ?? "";
      budgetRefused = null;
    }
  });
  const number = (text: string): number | undefined =>
    text.trim() === "" ? undefined : Number(text);

  async function saveBudget() {
    const next = {
      usd: number(amount),
      turns: number(turns),
      minutes: number(minutes),
    };
    const set = Object.fromEntries(
      Object.entries(next).filter(([, value]) => value !== undefined)
    );
    saving = true;
    budgetRefused = null;
    try {
      await setProjectBudget(
        projectId,
        Object.keys(set).length > 0 ? set : null
      );
      budgetOpen = false;
      await read(projectId);
    } catch (error) {
      budgetRefused = failureWords(error);
    } finally {
      saving = false;
    }
  }

  // --- its budget: the spend cap -----------------------------------------------

  /** What reaching the budget does, as Configure and the tile say it. */
  const ON_CAP_LABEL: Record<OnCap, string> = {
    pause: "Pause dispatch",
    quiet: "Stop waking Caw",
    both: "Pause both",
  };
  /** The cap, as the hub keeps it live (`project.cap`), else as the spend read had it. */
  const cap = $derived(
    projectsStore.project(projectId)?.cap === undefined
      ? (spend?.cap ?? null)
      : (projectsStore.project(projectId)?.cap ?? null)
  );
  const share = $derived(
    cap ? Math.round((cap.spentUsd / cap.usd) * 100) : null
  );
  /**
   * The share's threshold, as the tile's data colour says it (DESIGN.md,
   * Data colour: warn from 70%, bad from 90%), never a status pair.
   */
  const capTone = $derived.by(() => {
    if (share === null || share <= 70) {
      return "neutral" as const;
    }
    return share > 90 ? ("bad" as const) : ("caution" as const);
  });
  /**
   * What reaching it does, in a word: the fleet's default, or the project's
   * own choice. Only with a budget: without one nothing is reached.
   */
  const onCapLine = $derived.by(() => {
    if (!cap) {
      return "";
    }
    return cap.onCapFrom === "fleet"
      ? "Fleet default"
      : ON_CAP_LABEL[cap.onCap];
  });

  const fleetDefault = $derived(spend ? ON_CAP_LABEL[spend.fleetOnCap] : "");

  let capOpen = $state(false);
  let capAmount = $state("");
  let capPeriod = $state<CapPeriod>("month");
  /** The project's own choice; empty follows the fleet's. */
  let capOnCap = $state<OnCap | "">("");
  let capSaving = $state(false);
  let capRefused = $state<string | null>(null);
  $effect(() => {
    if (capOpen) {
      capAmount = cap ? String(cap.usd) : "";
      capPeriod = cap?.period ?? "month";
      capOnCap = cap?.onCapFrom === "project" ? cap.onCap : "";
      capRefused = null;
    }
  });

  async function saveCap(clear = false) {
    const dollars = clear ? undefined : number(capAmount);
    capSaving = true;
    capRefused = null;
    try {
      await setProjectCap(projectId, {
        usd: dollars ?? null,
        period: dollars === undefined ? null : capPeriod,
        onCap: capOnCap === "" ? null : capOnCap,
      });
      capOpen = false;
      await read(projectId);
    } catch (error) {
      capRefused = failureWords(error);
    } finally {
      capSaving = false;
    }
  }
</script>

{#snippet capAction()}
  {#if onCapLine}
    <span class="type-meta shrink grow basis-full text-tx-2">{onCapLine}</span>
  {/if}
  <Popover.Root bind:open={capOpen}>
    <Popover.Trigger>
      {#snippet child({ props })}
        <!-- The tile says Budget; the button only what it does, named
                 whole for a reader that hears it on its own. -->
        <Button
          {...props}
          aria-label={cap ? "Change budget" : "Set budget"}
          size="sm"
          variant="neutral">{cap ? "Change" : "Set"}</Button
        >
      {/snippet}
    </Popover.Trigger>
    <Popover.Content align="start" class="max-w-cap-max-w" width="wide">
      <form
        class="flex flex-col gap-groups"
        onsubmit={(event) => {
          event.preventDefault();
          saveCap();
        }}
      >
        <p data-slot="note" class="type-meta text-tx-2">
          What {projectName} may spend, its Caw and its attempts together. Leave it
          empty for no limit.
        </p>
        <label
          data-slot="project-spend-field"
          class="type-meta flex flex-col gap-inside text-tx-2"
          >Dollars
          <Input
            inputmode="decimal"
            placeholder="20.00"
            bind:value={capAmount}
          /></label
        >
        <div
          data-slot="project-spend-field"
          class="type-meta flex flex-col gap-inside text-tx-2"
        >
          <span>Each</span>
          <Tabs
            onValueChange={(next) => {
              if (next === "day" || next === "month") {
                capPeriod = next;
              }
            }}
            value={capPeriod}
          >
            <TabsList aria-label="Budget period">
              <TabItem label="Day" value="day" />
              <TabItem label="Month" value="month" />
            </TabsList>
          </Tabs>
        </div>
        <label
          data-slot="project-spend-field"
          class="type-meta flex flex-col gap-inside text-tx-2"
          for="cap-on"
          >When it is reached
          <NativeSelect class="w-full" id="cap-on" bind:value={capOnCap}>
            <NativeSelectOption value=""
              >Fleet default ({fleetDefault})</NativeSelectOption
            >
            <NativeSelectOption value="pause"
              >{ON_CAP_LABEL.pause}</NativeSelectOption
            >
            <NativeSelectOption value="quiet"
              >{ON_CAP_LABEL.quiet}</NativeSelectOption
            >
            <NativeSelectOption value="both"
              >{ON_CAP_LABEL.both}</NativeSelectOption
            >
          </NativeSelect>
        </label>
        {#if capRefused}
          <p
            data-slot="refused"
            class="type-meta text-danger animate-fade-in"
            role="alert"
          >
            {capRefused}
          </p>
        {/if}
        <div class="flex justify-end gap-items">
          {#if cap}
            <Button
              disabled={hubDown() !== null}
              label="Remove"
              onclick={() => saveCap(true)}
              size="sm"
              type="button"
              variant="ghost"
            />
          {/if}
          <Button
            {primary}
            disabled={hubDown() !== null}
            label="Save"
            pending={capSaving}
            pendingLabel="Saving…"
            size="sm"
            type="submit"
          />
        </div>
      </form>
    </Popover.Content>
  </Popover.Root>
{/snippet}

{#snippet budgetAction()}
  <Popover.Root bind:open={budgetOpen}>
    <Popover.Trigger>
      {#snippet child({ props })}
        <Button
          {...props}
          aria-label={spend?.budget
            ? "Change the attempt limit"
            : "Set the attempt limit"}
          size="sm"
          variant="neutral">{spend?.budget ? "Change" : "Set"}</Button
        >
      {/snippet}
    </Popover.Trigger>
    <Popover.Content align="start">
      <form
        class="flex flex-col gap-groups"
        onsubmit={(event) => {
          event.preventDefault();
          saveBudget();
        }}
      >
        <p data-slot="note" class="type-meta text-tx-2">
          What one attempt at a task may spend before it stops. Leave a field
          empty for no limit.
        </p>
        <label
          data-slot="project-spend-field"
          class="type-meta flex flex-col gap-inside text-tx-2"
          >Dollars
          <Input
            inputmode="decimal"
            placeholder="2.00"
            bind:value={amount}
          /></label
        >
        <label
          data-slot="project-spend-field"
          class="type-meta flex flex-col gap-inside text-tx-2"
          >Turns
          <Input
            inputmode="numeric"
            placeholder="40"
            bind:value={turns}
          /></label
        >
        <label
          data-slot="project-spend-field"
          class="type-meta flex flex-col gap-inside text-tx-2"
          >Minutes
          <Input
            inputmode="numeric"
            placeholder="30"
            bind:value={minutes}
          /></label
        >
        {#if budgetRefused}
          <p
            data-slot="refused"
            class="type-meta text-danger animate-fade-in"
            role="alert"
          >
            {budgetRefused}
          </p>
        {/if}
        <Button
          {primary}
          class="self-end"
          disabled={hubDown() !== null}
          label="Save"
          pending={saving}
          pendingLabel="Saving…"
          size="sm"
          type="submit"
        />
      </form>
    </Popover.Content>
  </Popover.Root>
{/snippet}

<section aria-label="{projectName}'s spend" class="flex flex-col gap-groups">
  {#if refused && !spend}
    <p data-slot="note" class="type-meta text-tx-2" role="alert">
      The spend for {projectName} could not be read: {refused}
    </p>
  {:else}
    <SkeletonOf
      label={waitWords.spend}
      loading={!spend}
      bones={usageProjectSpendBones}
      place="usage:project-spend"
    >
      {#if spend}
        <ProjectSpendView
          {budgetAction}
          {budgetLine}
          {capAction}
          {capTone}
          capUnit={cap ? `this ${cap.period}, ${share}%` : undefined}
          capValue={cap ? `${usd(cap.spentUsd)} of ${usd(cap.usd)}` : "None"}
          {leadOn}
          {projectId}
          {projectName}
          {spend}
        />
      {/if}
    </SkeletonOf>
  {/if}
</section>
