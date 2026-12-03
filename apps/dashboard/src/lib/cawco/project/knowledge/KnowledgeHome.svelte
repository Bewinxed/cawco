<script lang="ts">
  /**
   * A project's Home (ProjectPage, its `home` view): its workstreams, each
   * group standing only while it holds a row (workstreams.ts):
   *
   * - Needs you, under the attention mark (a mark, never a fill): each
   *   row's name, what it wants, and its answer in place, one button per
   *   option of a one-pick question, in a row of their own; a question that
   *   needs its whole card opens where it is answered (Answer); a decision
   *   page with cards still open, its count, opens on the Decisions tab
   *   (Review);
   * - Working: its live dot breathing, its phase and how long it has run,
   *   the file it is on first among its deliverables;
   * - Recently finished: what it did in a line, what went wrong said first
   *   by glyph, word and hue, its deliverables, and Run again: Run it now
   *   starts its last session once more (its refusal said under the row,
   *   with Try again), Make it a routine asks Caw, the person's words
   *   editable first.
   *
   * A row's name opens its task beside the page. Its files stand on a shelf
   * of their own under what it asks, each a preview tile (DeliverableTile)
   * that opens its file there (`?file=`), so an answer is never read as a
   * file or a file as an answer. Home follows its room (a container): one
   * column on the pane's leading edge, at most a reading measure wide,
   * while a file or a task stands open beside it (the 404px column of its
   * own, ProjectPage, Split `mainCap`) or the window is narrow; standing
   * alone in a desk's room, two columns of a measure each, Needs you and
   * Working leading, Recently finished beside them, so every group stands
   * in the first view.
   */
  import { knowledgeWorkWords as words } from "@cawco/core/words/knowledge-work";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.js";
  import { Elevated } from "#lib/components/ui/elevated/index.js";
  import LiveDot from "#lib/components/ui/live-dot/live-dot.svelte";
  import { Spinner } from "#lib/components/ui/spinner/index.js";
  import {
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
  import DeliverableTile from "./DeliverableTile.svelte";
  import type {
    Deliverable,
    FinishedRow,
    NeedsRow,
    Workstreams,
  } from "./workstreams";

  let {
    workstreams,
    now,
    open = null,
    openTask = null,
    answering = new Set<string>(),
    taskHref,
    fileHref,
    srcOf,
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
    /** A picture's bytes, for its tile's miniature. */
    srcOf?: (path: string) => string;
    /** A decision page's place on the Decisions tab. */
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

  const { needs, working, finished } = $derived(workstreams);
  /** Each group's heading names its list, apart from any other Home drawn beside it. */
  const uid = $props.id();

  /** A group's rows: one panel on the surface ladder (Elevated), hairlines between its rows. */
  const LIST = "m-0 flex list-none flex-col divide-y divide-ui";
  const ROW = "flex min-w-0 flex-col gap-space-3 px-space-4 py-space-3";
  /** A shelf's tiles: as many of at least 148px as its row holds, two in Home's 404px column. */
  const SHELF = "repeat(auto-fill, minmax(calc(var(--spacing) * 37), 1fr))";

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
  <h2 {id} class="type-label m-0 flex items-center gap-space-2 text-tx-2">
    <span>{label}</span>
    <span class="type-meta num text-tx-2">{count}</span>
  </h2>
{/snippet}

{#snippet title(id: string | null, name: string)}
  {#if id}
    <a
      class="type-label min-w-0 flex-auto rounded-xs text-pretty wrap-break-word text-tx no-underline hover:text-accent focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-accent focus-visible:outline-offset-2"
      aria-current={openTask === id ? "page" : undefined}
      href={taskHref(id)}
      onclick={inPlace(() => onopentask(id))}>{name}</a
    >
  {:else}
    <span
      class="type-label min-w-0 flex-auto text-pretty wrap-break-word text-tx"
      >{name}</span
    >
  {/if}
{/snippet}

<!-- A row's files: a shelf of preview tiles of their own, under what it
     asks. -->
{#snippet shelf(files: Deliverable[], liveFile: string | null)}
  {#if files.length > 0}
    <ul
      class="m-0 grid list-none grid-cols-(--shelf) gap-space-2 p-0"
      data-slot="files"
      style:--shelf={SHELF}
    >
      {#each files as file (file.path)}
        <li class="flex min-w-0">
          <DeliverableTile
            {file}
            href={fileHref(file.path)}
            live={file.path === liveFile}
            onopen={inPlace(() => onopenfile(file.path))}
            open={open === file.path}
            src={srcOf?.(file.path)}
          />
        </li>
      {/each}
    </ul>
  {/if}
{/snippet}

{#snippet needsGroup()}
  <section aria-labelledby="{uid}-needs" class="flex flex-col gap-space-3">
    <!-- Needs you is a mark: its glyph and its word in the needs ink;
         nothing filled in its hue. -->
    <h2
      id="{uid}-needs"
      class="type-label m-0 flex items-center gap-space-2 text-needs"
    >
      <IconNeedsYou aria-hidden="true" class="size-icon-md text-needs" />
      <span>{words.needsYou}</span>
      <span class="type-meta num">{needs.length}</span>
    </h2>
    <Elevated flush look="panel">
      <ul class={LIST}>
        {#each needs as row (row.key)}
          <li class={ROW} data-needs={row.page ? "page" : "ask"}>
            <div class="flex min-w-0 items-baseline gap-space-3">
              {@render title(row.taskId, row.title)}
              {#if row.page}
                <Badge class="flex-none self-center" size="tally" variant="attn"
                  >{words.pageWaits(row.page.open)}</Badge
                >
              {/if}
              <span class="type-meta num flex-none text-tx-2"
                >{formatAgeShort(row.at, now)}</span
              >
            </div>
            {#if row.line}
              <p class="type-body m-0 text-tx">{row.line}</p>
            {/if}
            <!-- Its answer: a row of buttons of its own, apart from its files. -->
            {#if row.quick}
              {@const quick = row.quick}
              {@const sending = answering.has(quick.ask.request.requestId)}
              <fieldset
                class="m-0 flex min-w-0 flex-wrap items-center gap-space-2 border-0 p-0"
                data-slot="answers"
              >
                <legend class="sr-only">{quick.question}</legend>
                {#each quick.options as option (option)}
                  <Button
                    disabled={sending || quick.ask.stale}
                    label={option}
                    onclick={() => onanswer(quick.ask, quick.question, option)}
                    size="sm"
                    variant="neutral"
                  />
                {/each}
              </fieldset>
            {:else if row.page}
              {@const name = row.page.name}
              <div class="flex items-center" data-slot="answers">
                <Button
                  href={pageHref(name)}
                  label={words.review}
                  onclick={inPlace(() => onopenpage(name))}
                  size="sm"
                  variant="neutral"
                />
              </div>
            {:else if row.taskId}
              <div class="flex items-center" data-slot="answers">
                <Button
                  label={words.answer}
                  onclick={() => onanswerthere(row)}
                  size="sm"
                  variant="neutral"
                />
              </div>
            {/if}
            {@render shelf(row.deliverables, null)}
          </li>
        {/each}
      </ul>
    </Elevated>
  </section>
{/snippet}

{#snippet workingGroup()}
  <section aria-labelledby="{uid}-working" class="flex flex-col gap-space-3">
    <h2
      id="{uid}-working"
      class="type-label m-0 flex items-center gap-space-2 text-tx-2"
    >
      <LiveDot />
      <span>{words.working}</span>
      <span class="type-meta num text-tx-2">{working.length}</span>
    </h2>
    <Elevated flush look="panel">
      <ul class={LIST}>
        {#each working as row (row.key)}
          <li class={ROW}>
            <div class="flex min-w-0 flex-wrap items-baseline gap-x-space-3">
              {@render title(row.taskId, row.title)}
              <span
                class="type-meta flex flex-none items-baseline gap-space-2 text-live"
              >
                <span>{row.phase}</span>
                {#if row.since !== null}
                  <span class="num">{formatDuration(now - row.since)}</span>
                {/if}
              </span>
            </div>
            {@render shelf(
              row.file
                ? [
                    row.file,
                    ...row.deliverables.filter(
                      (one) => one.path !== row.file?.path
                    ),
                  ]
                : row.deliverables,
              row.file?.path ?? null
            )}
          </li>
        {/each}
      </ul>
    </Elevated>
  </section>
{/snippet}

{#snippet finishedGroup()}
  <section aria-labelledby="{uid}-finished" class="flex flex-col gap-space-3">
    {@render head(`${uid}-finished`, words.finished, finished.length)}
    <Elevated flush look="panel">
      <ul class={LIST}>
        {#each finished as row (row.key)}
          {@const starting = runningAgain === row.key}
          <li class={ROW}>
            <div class="flex min-w-0 items-baseline gap-space-3">
              {@render title(row.taskId, row.title)}
              <span class="type-meta num flex-none text-tx-2"
                >{formatAgeShort(row.at, now)}</span
              >
              <span class="flex-none self-center">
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
            {#if row.exception}
              <!-- What went wrong, first: by glyph, then word, then hue. -->
              <p
                class="type-body m-0 flex items-start gap-space-2 text-caution"
              >
                <IconWarningTriangle
                  aria-hidden="true"
                  class="mt-(--icon-drop) size-icon-md flex-none text-caution"
                  style="--icon-drop: calc((1lh - var(--spacing-icon-md)) / 2)"
                />
                <span>{row.exception}</span>
              </p>
            {/if}
            {#if row.verdict}
              <p class="type-body m-0 text-tx-2">{row.verdict}</p>
            {/if}
            {@render shelf(row.deliverables, null)}
            <RowFault
              again={() => onrunagain(row, "now")}
              reason={runAgainRefused(row)}
            />
          </li>
        {/each}
      </ul>
    </Elevated>
  </section>
{/snippet}

<!-- Its room decides its columns: one under a desk's (a file open beside
     it, a narrow window), two from it, each a measure wide. -->
<div class="@container/home w-full" data-slot="knowledge-home">
  <div
    class="grid w-full max-w-measure grid-cols-1 items-start gap-space-8 pt-space-2 @desk/home:max-w-290 @desk/home:grid-cols-2 @desk/home:gap-x-space-6"
  >
    {#if needs.length > 0 || working.length > 0}
      <div class="flex min-w-0 flex-col gap-space-8" data-slot="lead-column">
        {#if needs.length > 0}
          {@render needsGroup()}
        {/if}
        {#if working.length > 0}
          {@render workingGroup()}
        {/if}
      </div>
    {/if}
    {#if finished.length > 0}
      <div
        class="flex min-w-0 flex-col gap-space-8"
        data-slot="finished-column"
      >
        {@render finishedGroup()}
      </div>
    {/if}
  </div>
</div>
