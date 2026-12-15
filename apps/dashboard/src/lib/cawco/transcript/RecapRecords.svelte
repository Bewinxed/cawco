<script lang="ts">
  /**
   * What a return's recap says happened (core `ReturnRecap`), so it catches
   * the person up with nothing to open. On the leading side, the questions
   * open to them, those that block work first, each pressed to answer it
   * where it asks, then where the session left off (its last reply's first
   * line, marked by its agent). On the other side, a changelog: what
   * landed, the pull requests it opened or whose standing moved (live, from
   * the board), the commits no request holds, and its tasks' moves, a list
   * each. A commit a push sent to a request's branch is that request's: the
   * request's head is the last commit pushed there.
   *
   * Every line is its kind's mark, its words, and, where it can stand more
   * than one way, one chip of icons at its end: a request's review and its
   * checks, a commit pushed or only on its machine, a task's stage left and
   * stage now. What a chip or a mark says is its line's tooltip and part of
   * its accessible name. One column where the room is narrow, in that order.
   * Every line that opens somewhere is pressed whole. The card over the
   * composer (RecapCard) and the line where it happened (SystemLine) both
   * draw it.
   */
  import {
    referenceRuns,
    type SessionMarkState,
  } from "@cawco/core/reference-faces";
  import { referenceIn } from "@cawco/core/references";
  import type { ReturnRecap } from "@cawco/core/return-recap";
  import { pullStanding, type SessionPull } from "@cawco/core/session-pulls";
  import { returnRecapWords } from "@cawco/core/words/return-recap";
  import { sessionPullWords } from "@cawco/core/words/session-pulls";
  import type { Component } from "svelte";
  import { AgentMark } from "#lib/components/ui/agent-mark/index.js";
  import { chipVariants } from "#lib/components/ui/chip/index.js";
  import { highlight } from "#lib/components/ui/highlight/highlight.svelte.js";
  import type { GlyphStatus } from "#lib/components/ui/live-dot/glyph.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  import {
    IconArrowRight,
    IconAsk,
    IconCloudCheck,
    IconCloudCross,
    IconCloudUpload,
    IconComment,
    IconEye,
    IconPenLine,
    IconPullRequest,
    IconStop,
    IconSuccess,
  } from "#lib/icons.js";
  import { cn } from "#lib/utils.js";
  import { stageLabel } from "../project-tasks";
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

  /** A mark: a glyph in its ink, the kit's live glyph, or a session's harness's live mark. */
  type Look =
    | {
        glyph: Component<{ class?: string }>;
        /** A board column's own colour, for `text-(--stage-hue)`. */
        hue?: string;
        ink: string;
      }
    | { dot: GlyphStatus; tone?: "muted" }
    | { agent: { agent: string | null; state: SessionMarkState } };

  /** One line: its mark, its words, where it stands, and where it opens. */
  interface Line {
    at: number;
    /** Where it stands: its icons in one chip, a move's with an arrow between. */
    chip?: { marks: Look[]; move?: boolean };
    /** A reply's words hold two lines. */
    clamp?: boolean;
    /** Why its last open did not go. */
    fault: string | null;
    /** A page it opens, in a tab of its own. */
    href?: string;
    key: string;
    lead: Look;
    /** Its press, where it opens in the dashboard. */
    open: (() => unknown) | null;
    /** What its chip, or its mark where it has none, says in words: its tooltip, and its accessible name's end. */
    state?: string;
    words: string;
  }

  const here = sessionHere();
  const beside = besideHere();
  /** Why a line's last open did not go, by its key. */
  const refused = $state<Record<string, string | null>>({});
  /** What each line's tooltip stands beside: its chip, else its mark. */
  const anchors = $state<Record<string, Element>>({});
  const anchor = (key: string) => (node: Element) => {
    anchors[key] = node;
    return () => {
      if (anchors[key] === node) {
        delete anchors[key];
      }
    };
  };

  const quiet = (glyph: Component<{ class?: string }>): Look => ({
    glyph,
    ink: "text-tx-2",
  });
  const TASK = markLook({ of: "task" }).glyph;
  const COMMIT = markLook({ of: "commit" }).glyph;

  /** Stage `name` of the task `task` links to, as its board column marks it: its own look, else its kind's, in the muted ink until its project's stages are read. */
  const stageOf = (
    task: string,
    name: string
  ): { look: Look; name: string } => {
    const ref = referenceIn(task);
    const stage = ref?.kind === "task" ? stageOfTask(ref.id, name) : null;
    const look = stage ? markOf(stage) : null;
    return {
      name: stageLabel(name),
      look: look
        ? { glyph: look.glyph, ink: "text-(--stage-hue)", hue: look.hue }
        : quiet(TASK),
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

  const agent = $derived(sessionAgentMark(instanceId));
  /** Where it left off: its mark plays no state, which the composer under the card shows. */
  const said = $derived(
    recap.reply
      ? [
          {
            lead: { agent: { agent: agent.agent, state: "idle" } },
            key: `reply:${recap.reply.record}`,
            at: recap.reply.at,
            words: recap.reply.line,
            clamp: true,
            open: () => askOpenAt(instanceId, recap.reply?.record ?? ""),
            fault: null,
          } satisfies Line,
        ]
      : []
  );
  const landed = $derived(
    inOrder(
      recap.landed.map((one): Line => {
        const work = linked(one.work);
        return {
          ...work,
          lead: { glyph: IconSuccess, ink: "text-success" },
          key: one.work,
          at: one.at ?? 0,
          words: one.headline ?? work.words,
          state: returnRecapWords.landed,
        };
      })
    )
  );
  const moved = $derived(
    inOrder(
      recap.moved.map((one): Line => {
        const from = stageOf(one.task, one.from);
        const to = stageOf(one.task, one.to);
        return {
          ...linked(one.task),
          lead: quiet(TASK),
          key: one.task,
          at: one.at ?? 0,
          chip: { marks: [from.look, to.look], move: true },
          state: returnRecapWords.moved(from.name, to.name),
        };
      })
    )
  );

  /** A request's review, then its checks, as the chip's icons: one icon once it ended, or while it is not read. */
  /** A request's review as its chip's icon. */
  const REVIEW: Record<NonNullable<SessionPull["review"]>, Look> = {
    none: quiet(IconEye),
    required: quiet(IconEye),
    changes: { glyph: IconComment, ink: "text-needs" },
    approved: { glyph: IconSuccess, ink: "text-success" },
  };
  /** A request's checks as its chip's live glyph. */
  const CHECKS: Record<NonNullable<SessionPull["checks"]>, Look> = {
    green: { dot: "done" },
    red: { dot: "failed" },
    pending: { dot: "working" },
  };
  const pullMarks = (pull: SessionPull): Look[] => {
    const standing = pullStanding(pull);
    if (standing === "merged") {
      return [{ dot: "done" }];
    }
    if (standing === "closed") {
      return [quiet(IconStop)];
    }
    if (standing === "reading") {
      return [{ dot: "loading", tone: "muted" }];
    }
    if (standing === "unread") {
      return [{ glyph: IconCloudCross, ink: "text-danger" }];
    }
    const review =
      pull.state === "draft"
        ? quiet(IconPenLine)
        : REVIEW[pull.review ?? "none"];
    const checks = pull.checks ? CHECKS[pull.checks] : null;
    return checks ? [review, checks] : [review];
  };
  /** Where a request stands, as its chip's icons say it: an open one's review and checks, its state alone otherwise. */
  const pullWords = (pull: SessionPull): string[] =>
    pull.state === "open"
      ? [
          sessionPullWords.review[pull.review ?? "none"],
          ...(pull.checks ? [sessionPullWords.checks[pull.checks]] : []),
        ]
      : [sessionPullWords.state(pull)];
  /** Whether `at` is in the stretch the recap tells of. */
  const inStretch = (at: number | null): boolean =>
    at !== null && at >= recap.since && at <= recap.back;
  /** The pull requests the session opened, or whose standing moved, while they were away, as they stand now (the board's row). */
  const owned = $derived(
    (boardStore.instanceIndex.byId.get(instanceId)?.pulls ?? []).filter(
      (pull) => inStretch(pull.ownedAt) || inStretch(pull.movedAt)
    )
  );
  /** The branch a request's head was pushed to, by the commit it is: where its commits went. */
  const branchOf = (pull: SessionPull): string | undefined =>
    recap.commits?.find(
      (one) => one.sha && one.pushedTo && pull.head?.startsWith(one.sha)
    )?.pushedTo;
  /** The branches the requests stand on, each with the commits a push sent there. */
  const held = $derived(
    new Map(
      owned.flatMap((pull) => {
        const branch = branchOf(pull);
        return branch
          ? [
              [
                branch,
                (recap.commits ?? []).filter((one) => one.pushedTo === branch)
                  .length,
              ] as const,
            ]
          : [];
      })
    )
  );
  const pulls = $derived(
    owned.map((pull): Line => {
      const branch = branchOf(pull);
      const holds = branch ? (held.get(branch) ?? 0) : 0;
      const words = [
        ...pullWords(pull),
        ...(holds > 0 ? [returnRecapWords.holds(holds)] : []),
      ].join(", ");
      return {
        lead: quiet(IconPullRequest),
        key: pull.url,
        at: pull.ownedAt,
        words: pull.title || pull.ref,
        href: pull.url,
        chip: { marks: pullMarks(pull) },
        state: words.charAt(0).toUpperCase() + words.slice(1),
        open: null,
        fault: null,
      };
    })
  );
  /** The commits no request holds. */
  const commits = $derived(
    (recap.commits ?? [])
      .filter((one) => !(one.pushedTo && held.has(one.pushedTo)))
      .map((one, n): Line => ({
        lead: quiet(COMMIT),
        key: `commit:${one.sha ?? n}`,
        at: one.at,
        words: one.subject,
        chip: {
          marks: [
            one.pushedTo
              ? { glyph: IconCloudCheck, ink: "text-success" }
              : { glyph: IconCloudUpload, ink: "text-caution" },
          ],
        },
        state: one.pushedTo
          ? returnRecapWords.pushedTo(one.pushedTo)
          : returnRecapWords.notPushed,
        ...(one.url ? { href: one.url } : {}),
        open: null,
        fault: null,
      }))
  );
  /** What waits on them now, those work waits on first; on the transcript's line, as it waited when the recap was drawn. */
  const asked = $derived(
    (waits?.rows ?? [])
      .map((row): Line & { blocks: boolean } => {
        const blocks = blocksWork(row);
        return {
          lead: blocks ? { dot: "needs" } : quiet(IconAsk),
          key: row.key,
          at: 0,
          words: row.words,
          state: blocks
            ? returnRecapWords.blocking
            : returnRecapWords.notBlocking,
          open: () => waits?.onopen(row),
          fault: waits?.faultOf(row) ?? null,
          blocks,
        };
      })
      .toSorted((a, b) => Number(b.blocks) - Number(a.blocks))
  );
  const waited = $derived(
    waits
      ? []
      : recap.waiting.map((link): Line => ({
          ...linked(link),
          lead: quiet(IconAsk),
          key: link,
          at: 0,
          state: returnRecapWords.waited,
        }))
  );
  /** The changelog's lists, in the order it reads, each named for a screen reader. */
  const changes = $derived(
    [
      { name: returnRecapWords.landed, list: landed },
      { name: returnRecapWords.pulls, list: pulls },
      { name: returnRecapWords.commits, list: commits },
      { name: returnRecapWords.tasks, list: moved },
    ].filter((one) => one.list.length > 0)
  );
  const questions = $derived([...asked, ...waited]);
</script>

<!-- A mark, in a 16px box. -->
{#snippet look(mark: Look)}
  {#if "agent" in mark}
    <AgentMark
      agent={mark.agent.agent ?? ""}
      bare
      size="dot"
      state={mark.agent.state}
    />
  {:else if "dot" in mark}
    <LiveDot status={mark.dot} tone={mark.tone} />
  {:else}
    <span class="contents" style:--stage-hue={mark.hue}
      ><mark.glyph class="block size-icon-16 {mark.ink}" /></span
    >
  {/if}
{/snippet}

<!-- A line: its mark centred on its first line, its words, and its chip at
     its end on that line. -->
{#snippet face(one: Line)}
  <span
    aria-hidden="true"
    class="flex h-lh w-icon-16 flex-none items-center"
    {@attach anchor(one.chip ? `${one.key}:lead` : one.key)}
  >
    {@render look(one.lead)}
  </span>
  <span
    class={cn(
      "min-w-0 flex-auto self-baseline text-pretty wrap-break-word",
      one.clamp && "line-clamp-2"
    )}
    ><bdi>{one.words}</bdi>{#if one.state}<span class="sr-only"
        >, {one.state}</span
      >{/if}</span
  >
  {#if one.chip}
    <span
      aria-hidden="true"
      class={chipVariants({
        variant: "state",
        class:
          "pointer-events-none -my-space-1 flex-none gap-space-1 px-space-1",
      })}
      {@attach anchor(one.key)}
    >
      {#each one.chip.marks as mark, n (n)}
        {#if one.chip.move && n > 0}
          <IconArrowRight class="block size-icon-16 text-tx-3" />
        {/if}
        <span class="grid size-icon-16 place-items-center"
          >{@render look(mark)}</span
        >
      {/each}
    </span>
  {/if}
{/snippet}

{#snippet pressed(one: Line, tip: Record<string, unknown>)}
  {#if one.href}
    <a
      {...tip}
      class="focus-inset press-tint -mx-space-2 flex items-start gap-space-2 rounded-sm px-space-2 py-space-1 text-start text-tx no-underline"
      data-recap-open
      href={one.href}
      rel="noopener noreferrer"
      target="_blank"
    >
      {@render face(one)}
    </a>
  {:else if one.open}
    <button
      {...tip}
      class="focus-inset press-tint -mx-space-2 flex items-start gap-space-2 rounded-sm border-none bg-transparent px-space-2 py-space-1 text-start text-inherit text-tx"
      data-recap-open
      onclick={one.open}
      type="button"
    >
      {@render face(one)}
    </button>
  {:else}
    <div {...tip} class="flex items-start gap-space-2 py-space-1 text-tx">
      {@render face(one)}
    </div>
  {/if}
{/snippet}

<!-- Lines of one kind, each pressed whole where it opens somewhere, its
     state's words over its chip on hover and focus. -->
{#snippet lines(list: Line[], name?: string, ink = "text-tx")}
  <ol
    aria-label={name}
    class="m-0 flex list-none flex-col gap-space-1 p-0 {ink}"
  >
    {#each list as one (one.key)}
      <li class="flex flex-col">
        {#if one.state}
          <Tip anchor={anchors[one.key]} label={one.state} lazy side="top">
            {#snippet children(tip)}
              {@render pressed(one, tip)}
            {/snippet}
          </Tip>
        {:else}
          {@render pressed(one, {})}
        {/if}
        <RowFault again={() => one.open?.()} reason={one.fault} />
      </li>
    {/each}
  </ol>
{/snippet}

<!-- Two columns where the room holds them: the questions and what the
     session said on the leading side, the changelog across a rule on the
     other; one column under that, in the same order. -->
{#if questions.length + said.length + changes.length > 0}
  <div
    class={cn(
      "@container relative grid grid-cols-1 gap-space-4 @tiles-pair:grid-cols-(--recap-cols) @tiles-pair:items-baseline",
      className
    )}
    style:--recap-cols={changes.length > 0 && questions.length + said.length > 0
      ? "minmax(0, 1fr) minmax(0, 1fr)"
      : "minmax(0, 1fr)"}
    {@attach highlight({ rows: "[data-recap-open]" })}
  >
    {#if questions.length + said.length > 0}
      <div class="flex min-w-0 flex-col gap-space-3 type-body">
        {#if questions.length > 0}
          {@render lines(questions, returnRecapWords.questions)}
        {/if}
        {#if said.length > 0}
          <!-- What the session said needs no name: its agent's mark leads each line. -->
          {@render lines(said, undefined, "text-tx-2")}
        {/if}
      </div>
    {/if}
    {#if changes.length > 0}
      <div
        class="flex min-w-0 flex-col gap-space-3 type-meta {questions.length +
          said.length >
        0
          ? 'border-t border-line pt-space-4 @tiles-pair:border-t-0 @tiles-pair:border-s @tiles-pair:ps-space-4 @tiles-pair:pt-0'
          : ''}"
      >
        {#each changes as group (group.name)}
          {@render lines(group.list, group.name)}
        {/each}
      </div>
    {/if}
  </div>
{/if}
