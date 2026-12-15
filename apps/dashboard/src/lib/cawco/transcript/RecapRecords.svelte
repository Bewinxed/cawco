<script lang="ts">
  /**
   * What a return's recap says happened (core `ReturnRecap`), so it catches
   * the person up with nothing to open. On the leading side, the questions
   * open to them, those that block work first, each pressed to answer it
   * where it asks, then what the session said (each reply's first line,
   * marked by its agent). On the other side, a changelog: what landed, the
   * pull requests it opened or whose standing moved (live, from the board),
   * its commits and its tasks' moves. A landing, a commit and a pull request
   * wear their short name as the kit's reference chip under their words,
   * with where each stands (pushed or not, a request's standing) and a
   * commit's diffstat; a move, its stage left → its stage now, each with its
   * board column's mark. One column where the room is narrow, in
   * that order. Every line that opens somewhere is pressed whole. The card
   * over the composer (RecapCard) and the line where it happened
   * (SystemLine) both draw it.
   */
  import { referenceRuns } from "@cawco/core/reference-faces";
  import { referenceIn } from "@cawco/core/references";
  import type { ReturnRecap } from "@cawco/core/return-recap";
  import { pullStanding, type SessionPull } from "@cawco/core/session-pulls";
  import { shortSha } from "@cawco/core/short-id";
  import { returnRecapWords } from "@cawco/core/words/return-recap";
  import { sessionPullWords } from "@cawco/core/words/session-pulls";
  import type { Component } from "svelte";
  import { AgentMark } from "#lib/components/ui/agent-mark/index.js";
  import { highlight } from "#lib/components/ui/highlight/highlight.svelte.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import { IconArrowRight, IconPullRequest, IconSuccess } from "#lib/icons.js";
  import { cn } from "#lib/utils.js";
  import { stageLabel } from "../project-tasks";
  import ReferenceFace from "../ReferenceFace.svelte";
  import RowFault from "../RowFault.svelte";
  import { markLook } from "../reference-looks";
  import { followReference, referenceFace } from "../references";
  import { sessionHere } from "../session-here";
  import { sessionAgentMark } from "../session-status";
  import { boardStore } from "../stores/board.svelte";
  import { besideHere } from "../tasks/beside-here";
  import { markOf } from "../tasks/stage-look";
  import { stageOfTask } from "../tasks/stage-looks.svelte";
  import { blocksWork, type WaitingRow } from "../waiting/rows";
  import { askOpenAt } from "./open-at.svelte";
  import { PULL_INK } from "./pull-look";

  let {
    class: className,
    instanceId,
    recap,
    waits,
  }: {
    class?: string;
    /** The session it tells of: its replies open in its own transcript, and its pull requests are its row's. */
    instanceId: string;
    recap: ReturnRecap;
    /** What waits now, each answered where it asks; none, what waited as the recap was drawn, by its names. */
    waits?: {
      /** Why a row's last open did not go. */
      faultOf: (row: WaitingRow) => string | null;
      onopen: (row: WaitingRow) => void;
      rows: WaitingRow[];
    };
  } = $props();

  /** A stage as a move names it: its name, and its board column's mark and ink. */
  interface StageFace {
    glyph: Component<{ class?: string }>;
    hue: string;
    name: string;
  }

  /** One line: its mark, its words, what stands under them, and where it opens. */
  interface Line {
    at: number;
    /** Its short name as the reference chip (a commit's and a landing's in the code face), and where it stands after it in the ink that says how. */
    chip?: {
      code: boolean;
      state?: { ink: string; words: string };
      words: string;
    };
    /** Why its last open did not go. */
    fault: string | null;
    /** A page it opens, in a tab of its own. */
    href?: string;
    key: string;
    mark: "reply" | "commit" | "landed" | "moved" | "waited" | "pull";
    /** Its press, where it opens in the dashboard. */
    open: (() => unknown) | null;
    /** A task's move: the stage it left, and the one it stands in. */
    stages?: { from: StageFace; to: StageFace };
    /** A pull request's standing: its mark's ink, or ended. */
    standing?: ReturnType<typeof pullStanding>;
    /** A commit's diffstat. */
    stat?: { added: number; files: number; removed: number };
    words: string;
  }

  const here = sessionHere();
  const beside = besideHere();
  /** Why a line's last open did not go, by its key. */
  const refused = $state<Record<string, string | null>>({});

  /** Each changelog line's mark: a commit's and a task's as their reference chips wear them (reference-looks.ts). */
  const GLYPHS: Record<
    "commit" | "landed" | "moved",
    Component<{ class?: string }>
  > = {
    commit: markLook({ of: "commit" }).glyph,
    landed: IconSuccess,
    moved: markLook({ of: "task" }).glyph,
  };

  /** Stage `name` of the task `task` links to, with its board column's mark: its own look, else its kind's; the muted ink until its project's stages are read. */
  const stageFace = (task: string, name: string): StageFace => {
    const ref = referenceIn(task);
    const stage = ref?.kind === "task" ? stageOfTask(ref.id, name) : null;
    const look = stage ? markOf(stage) : null;
    return {
      name: stageLabel(name),
      glyph: look?.glyph ?? GLYPHS.moved,
      hue: look?.hue ?? "var(--color-tx-2)",
    };
  };

  /** A record by its link: the dashboard's name for it, and its open. */
  function linked(link: string): Pick<Line, "open" | "words" | "fault"> {
    const run = referenceRuns(link).find((one) => "href" in one);
    if (!(run && "href" in run)) {
      return { words: link, open: null, fault: null };
    }
    const { href, label } = run;
    const face = referenceFace(href);
    return {
      words: face?.words ?? label,
      open: face
        ? async () => {
            refused[link] = await followReference(href, here?.(), beside?.());
          }
        : null,
      fault: refused[link] ?? null,
    };
  }

  /** In order of when it happened. */
  const inOrder = (lines: Line[]): Line[] =>
    lines.toSorted((a, b) => a.at - b.at);

  const said = $derived(
    (recap.replies ?? []).map((one): Line => ({
      mark: "reply",
      key: `reply:${one.record}`,
      at: one.at,
      words: one.line,
      open: () => askOpenAt(instanceId, one.record),
      fault: null,
    }))
  );
  const landed = $derived(
    inOrder(
      recap.landed.map((one): Line => {
        const work = linked(one.work);
        return {
          ...work,
          mark: "landed",
          key: one.work,
          at: one.at ?? 0,
          words: one.headline ?? work.words,
          ...(one.commit
            ? { chip: { words: shortSha(one.commit), code: true } }
            : {}),
        };
      })
    )
  );
  const commits = $derived(
    (recap.commits ?? []).map((one, n): Line => ({
      mark: "commit",
      key: `commit:${n}`,
      at: one.at,
      words: one.subject,
      ...(one.sha
        ? {
            chip: {
              words: shortSha(one.sha),
              code: true,
              state: one.pushedTo
                ? {
                    ink: "text-success",
                    words: returnRecapWords.pushedTo(one.pushedTo),
                  }
                : { ink: "text-caution", words: returnRecapWords.notPushed },
            },
          }
        : {}),
      ...(one.stat ? { stat: one.stat } : {}),
      ...(one.url ? { href: one.url } : {}),
      open: null,
      fault: null,
    }))
  );
  const moved = $derived(
    inOrder(
      recap.moved.map((one): Line => ({
        ...linked(one.task),
        mark: "moved",
        key: one.task,
        at: one.at ?? 0,
        stages: {
          from: stageFace(one.task, one.from),
          to: stageFace(one.task, one.to),
        },
      }))
    )
  );
  /** Whether `at` is in the stretch the recap tells of. */
  const inStretch = (at: number | null): boolean =>
    at !== null && at >= recap.since && at <= recap.back;
  /** The pull requests the session opened, or whose standing moved, while they were away, as they stand now (the board's row). */
  const pulls = $derived(
    (boardStore.instanceIndex.byId.get(instanceId)?.pulls ?? [])
      .filter((pull) => inStretch(pull.ownedAt) || inStretch(pull.movedAt))
      .map((pull: SessionPull): Line => {
        const standing = pullStanding(pull);
        const ended = standing === "merged" || standing === "closed";
        return {
          mark: "pull",
          key: pull.url,
          at: pull.ownedAt,
          words: pull.title || pull.ref,
          href: pull.url,
          standing,
          chip: {
            words: pull.ref,
            code: false,
            state: ended
              ? { ink: "text-tx-2", words: returnRecapWords[standing] }
              : {
                  ink: PULL_INK[standing],
                  words: sessionPullWords.standing[standing],
                },
          },
          open: null,
          fault: null,
        };
      })
  );
  /** What waits on them now, by whether work waits on it; on the transcript's line, as it waited when the recap was drawn. */
  const asked = $derived(
    (waits?.rows ?? []).map((row): Line & { blocks: boolean } => ({
      mark: "waited",
      key: row.key,
      at: 0,
      words: row.words,
      open: () => waits?.onopen(row),
      fault: waits?.faultOf(row) ?? null,
      blocks: blocksWork(row),
    }))
  );
  const blocking = $derived(asked.filter((one) => one.blocks));
  const notBlocking = $derived(asked.filter((one) => !one.blocks));
  const waited = $derived(
    waits
      ? []
      : recap.waiting.map((link): Line => ({
          ...linked(link),
          mark: "waited",
          key: link,
          at: 0,
        }))
  );
  /** The changelog's sections, in the order it reads. */
  const changes = $derived(
    [
      { name: returnRecapWords.landed, list: landed },
      { name: returnRecapWords.pulls, list: pulls },
      { name: returnRecapWords.commits, list: commits },
      { name: returnRecapWords.tasks, list: moved },
    ].filter((one) => one.list.length > 0)
  );
  const agent = $derived(sessionAgentMark(instanceId));
</script>

<!-- A line's mark, centred on its first line. -->
{#snippet mark(one: Line)}
  <span aria-hidden="true" class="flex h-lh w-icon-16 flex-none items-center">
    {#if one.mark === "reply"}
      <AgentMark
        agent={agent.agent ?? ""}
        bare
        size="dot"
        state={agent.state}
      />
    {:else if one.mark === "waited"}
      <LiveDot status="needs" />
    {:else if one.mark === "pull" && one.standing}
      {#if one.standing === "merged" || one.standing === "closed"}
        <LiveDot
          status="done"
          tone={one.standing === "closed" ? "muted" : undefined}
        />
      {:else}
        <IconPullRequest class="size-icon-16 {PULL_INK[one.standing]}" />
      {/if}
    {:else if one.mark !== "pull"}
      {@const Glyph = GLYPHS[one.mark]}
      <Glyph
        class={cn(
          "size-icon-16",
          one.mark === "landed" ? "text-success" : "text-tx-2"
        )}
      />
    {/if}
  </span>
{/snippet}

<!-- A stage a move names: its column's mark in its ink, then its name. -->
{#snippet stage(face: StageFace)}
  <span class="inline-flex items-center gap-space-1"
    ><span
      aria-hidden="true"
      class="grid flex-none place-items-center text-(--stage-hue)"
      style:--stage-hue={face.hue}><face.glyph class="size-icon-16" /></span
    >{face.name}</span
  >
{/snippet}

<!-- A line: its mark, its words, and under them what says where it stands. -->
{#snippet line(one: Line)}
  {@render mark(one)}
  <span class="flex min-w-0 flex-auto flex-col gap-space-1">
    <span
      class={cn(
        "text-pretty wrap-break-word",
        one.mark === "reply" && "line-clamp-2"
      )}>{one.words}</span
    >
    {#if one.chip || one.stat || one.stages}
      <span
        class="flex flex-wrap items-center gap-x-space-2 gap-y-space-1 text-tx-2"
      >
        {#if one.stages}
          {@render stage(one.stages.from)}<IconArrowRight
            aria-label={returnRecapWords.stageTo}
            class="size-icon-16 flex-none"
          />{@render stage(one.stages.to)}
        {/if}
        {#if one.chip}
          <!-- Its fill hangs past the words' edge so its name starts on it. -->
          <ReferenceFace
            as="span"
            class={cn("-ms-space-1", one.chip.code ? "type-code" : "type-meta")}
            words={one.chip.words}
          />
          {#if one.chip.state}
            <span class="whitespace-nowrap {one.chip.state.ink}"
              >{one.chip.state.words}</span
            >
          {/if}
        {/if}
        {#if one.stat}
          <span
            aria-label={returnRecapWords.changed(one.stat)}
            class="num whitespace-nowrap"
            role="img"
            ><span class="text-success">+{one.stat.added}</span>
            <span class="text-danger">&minus;{one.stat.removed}</span></span
          >
        {/if}
      </span>
    {/if}
  </span>
{/snippet}

<!-- Lines of one kind, each pressed whole where it opens somewhere. -->
{#snippet lines(list: Line[], compact = false)}
  <ol
    class={cn(
      "m-0 flex list-none flex-col p-0",
      compact ? "type-meta" : "type-body"
    )}
  >
    {#each list as one (one.key)}
      <li class="flex flex-col">
        {#if one.href}
          <a
            class="focus-inset press-tint -mx-space-2 flex items-start gap-space-2 rounded-sm px-space-2 py-space-1 text-start text-tx no-underline"
            data-recap-open
            href={one.href}
            rel="noopener noreferrer"
            target="_blank"
          >
            {@render line(one)}
          </a>
        {:else if one.open}
          <button
            class="focus-inset press-tint -mx-space-2 flex items-start gap-space-2 rounded-sm border-none bg-transparent px-space-2 py-space-1 text-start text-inherit text-tx"
            data-recap-open
            onclick={one.open}
            type="button"
          >
            {@render line(one)}
          </button>
        {:else}
          <div class="flex items-start gap-space-2 py-space-1 text-tx">
            {@render line(one)}
          </div>
        {/if}
        <RowFault again={() => one.open?.()} reason={one.fault} />
      </li>
    {/each}
  </ol>
{/snippet}

<!-- A section: its name over its lines. -->
{#snippet section(
  name: string,
  list: Line[],
  compact = false,
  ink = "text-tx-2"
)}
  <section class="flex min-w-0 flex-col gap-space-1">
    <h3 class="m-0 type-meta {ink}">{name}</h3>
    {@render lines(list, compact)}
  </section>
{/snippet}

<!-- Two columns where the room holds them: the questions and what the
     session said on the leading side, the changelog on the other; one column
     under that, in the same order. -->
{#if asked.length + waited.length + said.length + changes.length > 0}
  <div
    class={cn(
      "@container relative grid grid-cols-1 gap-space-4 @tiles-pair:grid-cols-(--recap-cols)",
      className
    )}
    style:--recap-cols={changes.length > 0
      ? "minmax(0, 3fr) minmax(0, 2fr)"
      : "minmax(0, 1fr)"}
    {@attach highlight({ rows: "[data-recap-open]" })}
  >
    {#if asked.length + waited.length + said.length > 0}
      <div class="flex min-w-0 flex-col gap-space-4">
        {#if asked.length > 0}
          <section class="flex min-w-0 flex-col gap-space-2">
            <h3 class="m-0 type-label text-tx">{returnRecapWords.questions}</h3>
            {#if blocking.length > 0}
              {@render section(
                returnRecapWords.blocking,
                blocking,
                false,
                "text-needs"
              )}
            {/if}
            {#if notBlocking.length > 0}
              {@render section(returnRecapWords.notBlocking, notBlocking)}
            {/if}
          </section>
        {/if}
        {#if waited.length > 0}
          {@render section(returnRecapWords.waited, waited)}
        {/if}
        {#if said.length > 0}
          <!-- What the session said needs no name: its agent's mark leads each line. -->
          {@render lines(said)}
        {/if}
      </div>
    {/if}
    {#if changes.length > 0}
      <div
        class="flex min-w-0 flex-col gap-space-4 @tiles-pair:border-s @tiles-pair:border-line @tiles-pair:ps-space-4"
      >
        {#each changes as group (group.name)}
          {@render section(group.name, group.list, true)}
        {/each}
      </div>
    {/if}
  </div>
{/if}
