<script lang="ts">
  /**
   * A task's relations. Waits on and Unblocks always stand (what a session reads
   * first): every wait, its own and its whole's, unsettled first, each by
   * the house's chip for what it is (a task's row, a decision card's or a
   * pin's chip, a session's, a pull request's or run's link) and where it
   * stands, a flagged one as "Blocked: … closed unmerged". Part of, Parts,
   * Found in and Duplicate of stand only when the task has one. One "Link ▾"
   * writes a link: pick what, then the task or one of the project's
   * conditions, or paste a card, a pin or a GitHub link. Unblocks and Parts are other tasks' links, read off the
   * hub's flags, so they are opened, not unlinked, here.
   */
  import { conditionWords } from "@cawco/core/words/conditions";
  import { taskLinkWords } from "@cawco/core/words/task-links";
  import Choice from "#lib/cawco/config/Choice.svelte";
  import type {
    TaskLinks,
    TaskSummary,
    TaskView,
    TaskWait,
  } from "#lib/cawco/project-tasks.js";
  import { referenceOf } from "#lib/cawco/references.js";
  import {
    type ConditionChoice,
    readConditions,
  } from "#lib/cawco/routines/routines-api.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import { menuItemVariants } from "#lib/components/ui/menu-item/index.js";
  import * as Popover from "#lib/components/ui/popover/index.js";
  import { sectionHeadVariants } from "#lib/components/ui/section-header/index.js";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import { IconChevronDown, IconClose, IconLink } from "#lib/icons.js";
  import { failureWords } from "#lib/platform/hub-read.js";

  let {
    projectId,
    task,
    tasks,
    onlink,
    onopen,
  }: {
    /** The task's project: its conditions are offered as waits. */
    projectId: string;
    task: TaskView;
    tasks: TaskSummary[];
    /** Writes one link change; throws the hub's refusal. */
    onlink: (links: TaskLinks) => Promise<void>;
    onopen: (id: string) => void;
  } = $props();

  const byId = $derived(new Map(tasks.map((each) => [each.id, each])));

  type LinkKind = "waitsOn" | "partOf" | "duplicateOf";
  let open = $state(false);
  let kind = $state<LinkKind>("waitsOn");
  let query = $state("");
  const candidates = $derived(
    tasks.filter(
      (each) =>
        each.id !== task.id &&
        !task.waitsOn.includes(each.id) &&
        each.id !== task.partOf &&
        `${each.id} ${each.title}`.toLowerCase().includes(query.toLowerCase())
    )
  );
  /** A pasted card (`page#card`), pin (`page/3`), session, condition (`routine:…`) or GitHub link: only a wait takes one. */
  const pasted = $derived(
    kind === "waitsOn" && /[#/]|^https?:|^routine:/iu.test(query.trim())
      ? query.trim()
      : null
  );
  /** The project's conditions not met yet, read as the picker first opens; none while unread or refused. */
  let conditions = $state<ConditionChoice[]>([]);
  /** Why they couldn't be read, said in the list; the next open reads them again. */
  let conditionsFault = $state<string | null>(null);
  let conditionsRead = false;
  $effect(() => {
    if (!open || conditionsRead) {
      return;
    }
    conditionsRead = true;
    readConditions(projectId)
      .then((read) => {
        conditions = read;
        conditionsFault = null;
      })
      .catch((error: unknown) => {
        conditionsRead = false;
        conditionsFault = failureWords(error);
      });
  });
  const conditionCandidates = $derived(
    kind === "waitsOn"
      ? conditions.filter(
          (each) =>
            !task.waitsOn.includes(each.handle) &&
            `${each.name} ${each.statement}`
              .toLowerCase()
              .includes(query.toLowerCase())
        )
      : []
  );

  const KINDS: { value: LinkKind; label: string }[] = [
    { value: "waitsOn", label: "Waits on" },
    { value: "partOf", label: "Part of" },
    { value: "duplicateOf", label: "Duplicate of" },
  ];

  async function write(target: string) {
    open = false;
    query = "";
    await onlink(
      kind === "waitsOn" ? { waitsOn: [target] } : { [kind]: target }
    );
  }
</script>

{#snippet ref(id: string, remove?: () => void)}
  <span
    class={wellVariants({
      class: "flex items-center gap-items min-h-control-sm p-0 pe-inside",
    })}
  >
    <Button
      align="row"
      class="flex-auto"
      onclick={() => onopen(id)}
      size="sm"
      title={byId.get(id)?.title}
      variant="ghost"
      width="shrink"
    >
      <span data-box class="flex min-w-0 items-baseline gap-items">
        <span class="flex-none type-code text-tx-2">{id}</span>
        {#if byId.get(id)}
          <span
            class="min-w-0 overflow-clip type-label text-tx text-ellipsis whitespace-nowrap"
            >{byId.get(id)?.title}</span
          >
        {/if}
      </span>
    </Button>
    {#if remove}
      <Button
        aria-label="Unlink {id}"
        onclick={remove}
        size="icon-xs"
        variant="ghost"><IconClose /></Button
      >
    {/if}
  </span>
{/snippet}

{#snippet wait(one: TaskWait)}
  {#if one.kind === "task" && byId.has(one.target)}
    {@render ref(
      one.target,
      one.via
        ? undefined
        : () => onlink({ waitsOn: [one.target], remove: true })
    )}
  {:else}
    {const drawn = $derived(
      one.href.startsWith("cawco:") ? referenceOf(one.href) : null
    )}
    <span
      class={wellVariants({
        class:
          "flex items-center gap-inside min-h-control-sm py-0 ps-items pe-inside",
      })}
    >
      <span class="flex-auto min-w-0 overflow-clip text-ellipsis type-label">
        {#if drawn?.draw === "element"}
          <drawn.element
            at={drawn.at}
            id={drawn.id}
            kind={drawn.kind}
            label={one.label}
          />
        {:else if one.href.startsWith("http")}
          <a class="text-tx" href={one.href} rel="noreferrer" target="_blank"
            >{one.label}</a
          >
        {:else}
          <span class="text-tx">{one.label}</span>
        {/if}
      </span>
      {#if !one.via}
        <Button
          aria-label="Unlink {one.label}"
          onclick={() => onlink({ waitsOn: [one.target], remove: true })}
          size="icon-xs"
          variant="ghost"><IconClose /></Button
        >
      {/if}
    </span>
  {/if}
  <span class="ps-items type-meta text-tx-2">
    {one.flag
      ? taskLinkWords.blocked(one.label, one.flag)
      : one.state}{#if one.via}<span class="ms-items"
        >through {byId.get(one.via)?.title ?? one.via}</span
      >{/if}
  </span>
{/snippet}

{#snippet row(
  name: string,
  ids: string[],
  remove: ((id: string) => void) | null
)}
  <div
    class="grid grid-cols-(--edge-cols) items-baseline gap-items"
    style:--edge-cols="var(--spacing-task-label) minmax(0, 1fr)"
  >
    <span class="pt-inside type-label text-tx-2">{name}</span>
    <div data-slot="edge-list" class="flex flex-col gap-inside min-w-0">
      {#each ids as id (id)}
        {@render ref(id, remove ? () => remove(id) : undefined)}
      {:else}
        <span class="type-meta text-tx-2">None</span>
      {/each}
    </div>
  </div>
{/snippet}

<section class="flex flex-col gap-items">
  <div class="flex items-end gap-items">
    <h3 class={sectionHeadVariants({ inset: "flush", class: "flex-auto" })}>
      Relations
    </h3>
    <Popover.Root bind:open>
      <Popover.Trigger>
        {#snippet child({ props })}
          <Button {...props} size="xs" variant="ghost"
            ><IconLink /><span>Link</span><IconChevronDown /></Button
          >
        {/snippet}
      </Popover.Trigger>
      <Popover.Content align="end" width="wide">
        <div data-slot="pick" class="flex flex-col gap-items">
          <Choice
            label="Edge"
            onchange={(next) => {
              kind = next;
            }}
            options={KINDS}
            value={kind}
          />
          <Input
            aria-label={kind === "waitsOn"
              ? "Find a task, or paste a card, pin or GitHub link"
              : "Find a task"}
            autocomplete="off"
            placeholder={kind === "waitsOn"
              ? "Find a task, or paste a link…"
              : "Find a task…"}
            bind:value={query}
          />
          <ul
            class="-mx-inset my-0 flex max-h-56 list-none flex-col overflow-y-auto px-0 pt-0 fold-room-0"
          >
            {#if pasted}
              <li>
                <button
                  class={menuItemVariants({
                    class: "select-none flex items-center gap-items text-start",
                  })}
                  data-menu-item
                  onclick={() => write(pasted)}
                  type="button"
                >
                  <span
                    class="min-w-0 overflow-clip type-label text-tx text-ellipsis whitespace-nowrap"
                    >Wait on {pasted}</span
                  >
                </button>
              </li>
            {/if}
            {#if conditionsFault}
              <li class="px-inset pt-inside type-meta text-tx-2">
                {conditionsFault}
              </li>
            {/if}
            {#each conditionCandidates as each (each.handle)}
              <li>
                <button
                  class={menuItemVariants({
                    class: "select-none flex items-center gap-items text-start",
                  })}
                  data-menu-item
                  onclick={() => write(each.handle)}
                  title={each.name}
                  type="button"
                >
                  <span class="flex-none type-meta text-tx-2"
                    >{conditionWords.conditionLabel}</span
                  >
                  <span
                    class="min-w-0 overflow-clip type-label text-tx text-ellipsis whitespace-nowrap"
                    >{each.statement}</span
                  >
                </button>
              </li>
            {/each}
            {#each candidates as each (each.id)}
              <li>
                <button
                  class={menuItemVariants({
                    class: "select-none flex items-center gap-items text-start",
                  })}
                  data-menu-item
                  onclick={() => write(each.id)}
                  type="button"
                >
                  <span class="flex-none type-code text-tx-2">{each.id}</span>
                  <span
                    class="min-w-0 overflow-clip type-label text-tx text-ellipsis whitespace-nowrap"
                    >{each.title}</span
                  >
                </button>
              </li>
            {:else}
              {#if !pasted && conditionCandidates.length === 0}
                <li class="px-inset pt-inside type-meta text-tx-2">
                  No task matches.
                </li>
              {/if}
            {/each}
          </ul>
        </div>
      </Popover.Content>
    </Popover.Root>
  </div>
  <div
    class="grid grid-cols-(--edge-cols) items-baseline gap-items"
    style:--edge-cols="var(--spacing-task-label) minmax(0, 1fr)"
  >
    <span class="pt-inside type-label text-tx-2">Waits on</span>
    <div data-slot="edge-list" class="flex flex-col gap-inside min-w-0">
      {#each task.waits as one (one.target)}
        <div class="flex flex-col min-w-0">{@render wait(one)}</div>
      {:else}
        <span class="type-meta text-tx-2">None</span>
      {/each}
    </div>
  </div>
  {@render row("Unblocks", task.unblocks, null)}
  {#if task.partOf}
    {@render row("Part of", [task.partOf], (id) =>
      onlink({ partOf: id, remove: true })
    )}
  {/if}
  {#if task.parts.length > 0}
    {@render row("Parts", task.parts, null)}
  {/if}
  {#if task.foundIn && byId.has(task.foundIn)}
    {@render row("Found in", [task.foundIn], null)}
  {:else if task.foundInNamed}
    <!-- Found in a pin's thread: the pin's own chip. -->
    {const drawn = $derived(referenceOf(task.foundInNamed.href))}
    <div
      class="grid grid-cols-(--edge-cols) items-baseline gap-items"
      style:--edge-cols="var(--spacing-task-label) minmax(0, 1fr)"
    >
      <span class="pt-inside type-label text-tx-2">Found in</span>
      <span class="min-w-0 type-label">
        {#if drawn.draw === "element"}
          <drawn.element
            at={drawn.at}
            id={drawn.id}
            kind={drawn.kind}
            label={task.foundInNamed.label}
          />
        {:else}
          <span class="text-tx">{task.foundInNamed.label}</span>
        {/if}
      </span>
    </div>
  {/if}
  {#if task.duplicateOf}
    {@render row("Duplicate of", [task.duplicateOf], (id) =>
      onlink({ duplicateOf: id, remove: true })
    )}
  {/if}
</section>
