<script lang="ts">
  /**
   * A project's Home (ProjectPage, its `home` view): its workstreams, one
   * column read top to bottom, each group standing only while it holds a
   * row (workstreams.ts):
   *
   * - Needs you, under the attention mark (a mark, never a fill): each
   *   row's name, what it wants, and its answer in place, one option chip
   *   per option of a one-pick question; a question that needs its whole
   *   card opens where it is answered (Answer);
   * - Working: its live dot breathing, its phase and how long it has run,
   *   the file it is on first among its deliverables;
   * - Recently finished: what it did in a line, what went wrong said first
   *   by glyph, word and hue, its deliverables, and Run again: Run it now
   *   starts its last session once more (its refusal said under the row,
   *   with Try again), Make it a routine asks Caw, the person's words
   *   editable first;
   * - Pages: the project's decision pages.
   *
   * A row's name opens its task beside the page; a deliverable opens its
   * file there (`?file=`). The column follows its surface: on the pane's
   * leading edge, at most a reading measure wide, and the 404px column of
   * its own while a file stands open beside it (ProjectPage, Split
   * `mainCap`).
   */
  import { decisionsWords } from "@cawco/core/words/decisions";
  import { knowledgeWorkWords as words } from "@cawco/core/words/knowledge-work";
  import { Button } from "#lib/components/ui/button/index.js";
  import {
    chipsVariants,
    chipVariants,
  } from "#lib/components/ui/chip/index.js";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.js";
  import LiveDot from "#lib/components/ui/live-dot/live-dot.svelte";
  import { Spinner } from "#lib/components/ui/spinner/index.js";
  import {
    IconArtifactPage,
    IconClock,
    IconNeedsYou,
    IconRepeat,
    IconReplay,
    IconWarningTriangle,
  } from "#lib/icons.js";
  import { plainClick } from "#lib/platform/plain-click.js";
  import { formatAgeShort, formatDuration } from "#lib/utils/time.js";
  import RowFault from "../../RowFault.svelte";
  import type { BlockedRequest } from "../../stores/sessions.svelte";
  import DeliverableChip from "./DeliverableChip.svelte";
  import type { FinishedRow, NeedsRow, Workstreams } from "./workstreams";

  let {
    workstreams,
    now,
    open = null,
    openTask = null,
    answering = new Set<string>(),
    taskHref,
    fileHref,
    pageHref,
    onopentask,
    onopenfile,
    onopenpage,
    onanswer,
    onanswerthere,
    onrunagain,
    runningAgain = null,
    runAgainRefused = () => null,
  }: {
    workstreams: Workstreams;
    /** The time ages and run times read against, ms epoch. */
    now: number;
    /** The file open beside the page. */
    open?: string | null;
    /** The task open beside the page. */
    openTask?: string | null;
    /** The asks an answer is on its way for, by request id. */
    answering?: ReadonlySet<string>;
    taskHref: (id: string) => string;
    fileHref: (path: string) => string;
    pageHref: (name: string) => string;
    onopentask: (id: string) => void;
    onopenfile: (path: string) => void;
    onopenpage: (name: string) => void;
    /** One of a question's options pressed. */
    onanswer: (ask: BlockedRequest, question: string, option: string) => void;
    /** A row whose ask needs its whole card: opened where it is answered. */
    onanswerthere: (row: NeedsRow) => void;
    onrunagain: (
      row: FinishedRow,
      how: "now" | "routine"
    ) => Promise<void> | void;
    /** The finished row whose Run it now is starting, by key. */
    runningAgain?: string | null;
    /** Why a finished row's Run it now was refused; null when it was not. */
    runAgainRefused?: (row: FinishedRow) => string | null;
  } = $props();

  const { needs, working, finished, pages } = $derived(workstreams);
  /** Each group's heading names its list, apart from any other Home drawn beside it. */
  const uid = $props.id();

  /** A group's rows: one raised list, hairlines between its rows. */
  const LIST =
    "m-0 flex list-none flex-col divide-y divide-border-hairline overflow-clip rounded-lg bg-surface-raised p-0 shadow-tile inset-ring inset-ring-border-hairline";
  const ROW = "flex min-w-0 flex-col gap-space-2 px-space-3 py-space-3";

  /** A link's plain press acts in place; a modified one is the browser's. */
  const inPlace =
    (act: () => void) =>
    (event: MouseEvent): void => {
      if (plainClick(event)) {
        event.preventDefault();
        act();
      }
    };
</script>

{#snippet head(id: string, label: string, count: number)}
  <h2 {id} class="type-label m-0 flex items-center gap-space-2 text-ink-muted">
    <span>{label}</span>
    <span class="type-meta num text-ink-subtle">{count}</span>
  </h2>
{/snippet}

{#snippet title(id: string | null, name: string)}
  {#if id}
    <a
      class="type-label min-w-0 flex-auto rounded-xs text-pretty wrap-break-word text-ink-strong no-underline hover:text-brand-ink focus-visible:outline-(length:--focus-ring-width) focus-visible:outline-solid focus-visible:outline-focus-ring focus-visible:outline-offset-(--focus-ring-offset)"
      aria-current={openTask === id ? "page" : undefined}
      href={taskHref(id)}
      onclick={inPlace(() => onopentask(id))}>{name}</a
    >
  {:else}
    <span
      class="type-label min-w-0 flex-auto text-pretty wrap-break-word text-ink-strong"
      >{name}</span
    >
  {/if}
{/snippet}

<div
  data-slot="knowledge-home"
  class="flex w-full max-w-c-measure flex-col gap-space-7 pt-space-2"
>
  {#if needs.length > 0}
    <section aria-labelledby="{uid}-needs" class="flex flex-col gap-space-3">
      <!-- Needs you is a mark: its glyph in the attention spark, its word in
           the attention ink; nothing filled in its hue. -->
      <h2
        id="{uid}-needs"
        class="type-label m-0 flex items-center gap-space-2 text-status-attn-ink"
      >
        <IconNeedsYou
          aria-hidden="true"
          class="size-icon-md text-status-attn-glyph"
        />
        <span>{words.needsYou}</span>
        <span class="type-meta num">{needs.length}</span>
      </h2>
      <ul class={LIST}>
        {#each needs as row (row.key)}
          <li class={ROW}>
            <div class="flex min-w-0 items-baseline gap-space-3">
              {@render title(row.taskId, row.title)}
              <span class="type-meta num flex-none text-ink-subtle"
                >{formatAgeShort(row.at, now)}</span
              >
            </div>
            <p class="type-body m-0 text-ink-strong">{row.line}</p>
            {#if row.quick || row.deliverables.length > 0 || row.taskId}
              <div class={chipsVariants()}>
                {#if row.quick}
                  {@const quick = row.quick}
                  {@const sending = answering.has(quick.ask.request.requestId)}
                  {#each quick.options as option (option)}
                    <button
                      class={chipVariants({ variant: "option" })}
                      disabled={sending || quick.ask.stale}
                      onclick={() =>
                        onanswer(quick.ask, quick.question, option)}
                      type="button">{option}</button
                    >
                  {/each}
                {:else}
                  <Button
                    label={words.answer}
                    onclick={() => onanswerthere(row)}
                    size="sm"
                    variant="outline"
                  />
                {/if}
                {#each row.deliverables as file (file.path)}
                  <DeliverableChip
                    {file}
                    href={fileHref(file.path)}
                    onopen={inPlace(() => onopenfile(file.path))}
                    open={open === file.path}
                  />
                {/each}
              </div>
            {/if}
          </li>
        {/each}
      </ul>
    </section>
  {/if}

  {#if working.length > 0}
    <section aria-labelledby="{uid}-working" class="flex flex-col gap-space-3">
      <h2
        id="{uid}-working"
        class="type-label m-0 flex items-center gap-space-2 text-ink-muted"
      >
        <LiveDot />
        <span>{words.working}</span>
        <span class="type-meta num text-ink-subtle">{working.length}</span>
      </h2>
      <ul class={LIST}>
        {#each working as row (row.key)}
          <li class={ROW}>
            <div class="flex min-w-0 flex-wrap items-baseline gap-x-space-3">
              {@render title(row.taskId, row.title)}
              <span
                class="type-meta flex flex-none items-baseline gap-space-2 text-status-live-ink"
              >
                <span>{row.phase}</span>
                {#if row.since !== null}
                  <span class="num">{formatDuration(now - row.since)}</span>
                {/if}
              </span>
            </div>
            {#if row.deliverables.length > 0}
              <div class={chipsVariants()}>
                {#each row.file ? [row.file, ...row.deliverables.filter((one) => one.path !== row.file?.path)] : row.deliverables as file (file.path)}
                  <DeliverableChip
                    {file}
                    href={fileHref(file.path)}
                    live={file.path === row.file?.path}
                    onopen={inPlace(() => onopenfile(file.path))}
                    open={open === file.path}
                  />
                {/each}
              </div>
            {/if}
          </li>
        {/each}
      </ul>
    </section>
  {/if}

  {#if finished.length > 0}
    <section aria-labelledby="{uid}-finished" class="flex flex-col gap-space-3">
      {@render head(`${uid}-finished`, words.finished, finished.length)}
      <ul class={LIST}>
        {#each finished as row (row.key)}
          {@const starting = runningAgain === row.key}
          <li class={ROW}>
            <div class="flex min-w-0 items-baseline gap-space-3">
              {@render title(row.taskId, row.title)}
              <span class="type-meta num flex-none text-ink-subtle"
                >{formatAgeShort(row.at, now)}</span
              >
            </div>
            {#if row.exception}
              <!-- What went wrong, first: by glyph, then word, then hue. -->
              <p
                class="type-body m-0 flex items-start gap-space-2 text-status-attn-ink"
              >
                <IconWarningTriangle
                  aria-hidden="true"
                  class="mt-(--icon-drop) size-icon-md flex-none text-status-attn-glyph"
                  style="--icon-drop: calc((1lh - var(--spacing-icon-md)) / 2)"
                />
                <span>{row.exception}</span>
              </p>
            {/if}
            {#if row.verdict}
              <p class="type-body m-0 text-ink-muted">{row.verdict}</p>
            {/if}
            <div class="flex flex-wrap items-center gap-space-2">
              {#each row.deliverables as file (file.path)}
                <DeliverableChip
                  {file}
                  href={fileHref(file.path)}
                  onopen={inPlace(() => onopenfile(file.path))}
                  open={open === file.path}
                />
              {/each}
              <span class="ms-auto">
                <DropdownMenu.Root>
                  <DropdownMenu.Trigger
                    aria-busy={starting || undefined}
                    aria-label={words.runAgainFor(row.title)}
                    disabled={starting}
                    size="sm"
                    variant="ghost"
                  >
                    {#if starting}
                      <Spinner aria-label={words.runningAgain} tone="muted" />
                    {:else}
                      <IconRepeat />
                    {/if}
                    <span>{words.runAgain}</span>
                  </DropdownMenu.Trigger>
                  <DropdownMenu.Content align="end" class="w-auto">
                    <DropdownMenu.Item onSelect={() => onrunagain(row, "now")}>
                      <IconReplay />
                      <span>{words.runNow}</span>
                    </DropdownMenu.Item>
                    <DropdownMenu.Item
                      onSelect={() => onrunagain(row, "routine")}
                    >
                      <IconClock />
                      <span>{words.makeRoutine}</span>
                    </DropdownMenu.Item>
                  </DropdownMenu.Content>
                </DropdownMenu.Root>
              </span>
            </div>
            <RowFault
              again={() => onrunagain(row, "now")}
              reason={runAgainRefused(row)}
            />
          </li>
        {/each}
      </ul>
    </section>
  {/if}

  {#if pages.length > 0}
    <section aria-labelledby="{uid}-pages" class="flex flex-col gap-space-3">
      {@render head(`${uid}-pages`, words.pages, pages.length)}
      <ul class={LIST}>
        {#each pages as page (page.name)}
          <li>
            <a
              class="press-tint focus-inset flex min-h-c-btn-h items-center gap-space-3 px-space-3 py-space-2 text-inherit no-underline hover:bg-surface-hover"
              href={pageHref(page.name)}
              onclick={inPlace(() => onopenpage(page.name))}
              title={decisionsWords.lastChanged(formatAgeShort(page.at, now))}
            >
              <IconArtifactPage
                aria-hidden="true"
                class="size-icon-md flex-none text-ink-muted"
              />
              <span
                class="type-label min-w-0 flex-auto text-pretty wrap-break-word text-ink-strong"
                >{page.title}</span
              >
              <span
                class={[
                  "type-meta num flex-none",
                  page.open ? "text-status-attn-ink" : "text-ink-subtle",
                ]}>{page.line}</span
              >
            </a>
          </li>
        {/each}
      </ul>
    </section>
  {/if}
</div>
