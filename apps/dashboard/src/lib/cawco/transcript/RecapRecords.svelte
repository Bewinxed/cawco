<script lang="ts">
  /**
   * What a return's recap says happened (core `ReturnRecap`), so it catches
   * the person up with nothing to open. On the leading side, the questions
   * open to them, those that block work first, each pressed to answer it
   * where it asks, then where the session left off (its last reply's first
   * line). On the other side, a changelog: what landed, the pull requests it
   * opened or whose standing moved (live, from the board), the commits no
   * request holds, and its tasks' moves, a list each. A commit a push sent
   * to a request's branch is that request's: the request's head is the last
   * commit pushed there.
   *
   * Every line is its kind's mark, its words, and, where it stands somewhere
   * a person acts on, one chip at its end. Each mark carries its meaning
   * drawn, with no legend (the owner's pin 10: "all the icons are
   * meaningless here"): a request's mark is GitHub's for its state (open,
   * draft, merged, closed), its chip a reviewer's thumb up or down and its
   * checks as GitHub marks them (a check, a cross, a dot while they run); a
   * commit is git's commit mark, and one not pushed carries git's outgoing
   * arrow; a question work waits on is paused; a task's chip is the stage it
   * left and the stage it reached, by their names, since a stage is a column
   * its project names and no glyph reads for it. A state that is normal and
   * perpetual (a request waiting for review, a commit pushed, a question work
   * goes on without) draws no mark. What a chip or a mark says is its line's
   * tooltip and part of its accessible name. One column where the room is
   * narrow, in that order. Every line that opens somewhere is pressed whole.
   * The card over the composer (RecapCard) and the line where it happened
   * (SystemLine) both draw it.
   */
  import { referenceRuns } from "@cawco/core/reference-faces";
  import type { ReturnRecap } from "@cawco/core/return-recap";
  import type { SessionPull } from "@cawco/core/session-pulls";
  import { returnRecapWords } from "@cawco/core/words/return-recap";
  import { sessionPullWords } from "@cawco/core/words/session-pulls";
  import type { Component } from "svelte";
  import { chipVariants } from "#lib/components/ui/chip/index.js";
  import { highlight } from "#lib/components/ui/highlight/highlight.svelte.js";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  import {
    IconApproved,
    IconArrowRight,
    IconChangesRequested,
    IconCommit,
    IconPause,
    IconPullRequest,
    IconPullRequestClosed,
    IconPullRequestDraft,
    IconPullRequestMerged,
    IconReply,
    IconStatusAlert,
    IconStatusCheck,
    IconStatusClose,
    IconStatusPush,
    IconStatusRunning,
    IconTaskList,
  } from "#lib/icons.js";
  import { loopInStep } from "#lib/platform/motion/in-step.svelte.js";
  import { cn } from "#lib/utils.js";
  import { stageLabel } from "../project-tasks";
  import RowFault from "../RowFault.svelte";
  import { followReference, referenceFace } from "../references";
  import { sessionHere } from "../session-here";
  import { boardStore } from "../stores/board.svelte";
  import { besideHere } from "../tasks/beside-here";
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

  /** A mark: a glyph in its ink, breathing in step while what it says is running. */
  interface Look {
    glyph: Component<{ class?: string }>;
    ink: string;
    live?: boolean;
  }

  /** One line: its mark, its words, where it stands, and where it opens. */
  interface Line {
    at: number;
    /** Where it stands: its marks in one chip, or a move's two stages by name. */
    chip?: { marks: Look[] } | { from: string; to: string };
    /** A reply's words hold two lines. */
    clamp?: boolean;
    /** Why its last open did not go. */
    fault: string | null;
    /** A page it opens, in a tab of its own. */
    href?: string;
    key: string;
    /** Its mark; none where its state is the normal one and its words say what it is. */
    lead?: Look;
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

  /** Where it left off: a message, its words the session's last reply. */
  const said = $derived(
    recap.reply
      ? [
          {
            lead: quiet(IconReply),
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
          lead: { glyph: IconStatusCheck, ink: "text-success" },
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
        const from = stageLabel(one.from);
        const to = stageLabel(one.to);
        return {
          ...linked(one.task),
          lead: quiet(IconTaskList),
          key: one.task,
          at: one.at ?? 0,
          chip: { from, to },
          state: returnRecapWords.moved(from, to),
        };
      })
    )
  );

  /** A request's mark, GitHub's for its state: open, draft, merged or closed; the open one quiet until it is read. */
  const pullLead = (pull: SessionPull): Look => {
    switch (pull.state) {
      case "merged":
        return { glyph: IconPullRequestMerged, ink: "text-success" };
      case "closed":
        return quiet(IconPullRequestClosed);
      case "draft":
        return quiet(IconPullRequestDraft);
      case "open":
        return { glyph: IconPullRequest, ink: "text-live" };
      case null:
        return { glyph: IconPullRequest, ink: "text-tx-3" };
    }
  };
  /** A reviewer's decision, where one was made: waiting for review is an open request's normal state, and draws none. */
  const REVIEW: Partial<Record<NonNullable<SessionPull["review"]>, Look>> = {
    approved: { glyph: IconApproved, ink: "text-success" },
    changes: { glyph: IconChangesRequested, ink: "text-caution" },
  };
  /** Its checks as GitHub marks them. */
  const CHECKS: Record<NonNullable<SessionPull["checks"]>, Look> = {
    green: { glyph: IconStatusCheck, ink: "text-success" },
    red: { glyph: IconStatusClose, ink: "text-danger" },
    pending: { glyph: IconStatusRunning, ink: "text-caution", live: true },
  };
  /** An open or draft request's chip: its review, where decided, then its checks; a request the hub could not read, the alert alone; an ended one, none. */
  const pullMarks = (pull: SessionPull): Look[] => {
    if (pull.state === null) {
      return pull.problem === null
        ? []
        : [{ glyph: IconStatusAlert, ink: "text-danger" }];
    }
    if (pull.state === "merged" || pull.state === "closed") {
      return [];
    }
    const review = REVIEW[pull.review ?? "none"];
    const checks = pull.checks ? CHECKS[pull.checks] : undefined;
    return [review, checks].filter((one): one is Look => one !== undefined);
  };
  /** Where a request stands, as its marks say it: an open one's review and checks, its state alone otherwise. */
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
      const marks = pullMarks(pull);
      return {
        lead: pullLead(pull),
        key: pull.url,
        at: pull.ownedAt,
        words: pull.title || pull.ref,
        href: pull.url,
        ...(marks.length > 0 ? { chip: { marks } } : {}),
        state: words.charAt(0).toUpperCase() + words.slice(1),
        open: null,
        fault: null,
      };
    })
  );
  /** The commits no request holds: one not pushed carries git's outgoing arrow. */
  const commits = $derived(
    (recap.commits ?? [])
      .filter((one) => !(one.pushedTo && held.has(one.pushedTo)))
      .map((one, n): Line => ({
        lead: quiet(IconCommit),
        key: `commit:${one.sha ?? n}`,
        at: one.at,
        words: one.subject,
        ...(one.pushedTo
          ? {}
          : {
              chip: {
                marks: [{ glyph: IconStatusPush, ink: "text-caution" }],
              },
            }),
        state: one.pushedTo
          ? returnRecapWords.pushedTo(one.pushedTo)
          : returnRecapWords.notPushed,
        ...(one.url ? { href: one.url } : {}),
        open: null,
        fault: null,
      }))
  );
  /** What waits on them now, those work waits on first, paused; on the transcript's line, as it waited when the recap was drawn. */
  const asked = $derived(
    (waits?.rows ?? [])
      .map((row): Line & { blocks: boolean } => {
        const blocks = blocksWork(row);
        return {
          ...(blocks ? { lead: { glyph: IconPause, ink: "text-needs" } } : {}),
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
  {#if mark.live}
    <span class="breathe loops contents" {@attach loopInStep}
      ><mark.glyph class="block size-icon-16 {mark.ink}" /></span
    >
  {:else}
    <mark.glyph class="block size-icon-16 {mark.ink}" />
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
    {#if one.lead}
      {@render look(one.lead)}
    {/if}
  </span>
  <span
    class={cn(
      "min-w-0 self-baseline text-pretty wrap-break-word",
      one.clamp && "line-clamp-2",
      !one.chip && "col-span-2"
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
        class: cn(
          "pointer-events-none -my-space-1 gap-space-1 justify-self-start",
          // A move's names share the line's baseline; its marks centre on its first line.
          "marks" in one.chip ? "px-space-1" : "self-baseline px-space-2"
        ),
      })}
      {@attach anchor(one.key)}
    >
      {#if "marks" in one.chip}
        {#each one.chip.marks as mark, n (n)}
          <span class="grid size-icon-16 place-items-center"
            >{@render look(mark)}</span
          >
        {/each}
      {:else}
        <span class="text-tx-2">{one.chip.from}</span>
        <IconArrowRight class="block size-icon-16 text-tx-3" />
        <span class="text-tx">{one.chip.to}</span>
      {/if}
    </span>
  {/if}
{/snippet}

{#snippet pressed(one: Line, tip: Record<string, unknown>)}
  {#if one.href}
    <a
      {...tip}
      class="focus-inset press-tint -mx-space-2 row-cells items-start rounded-sm px-space-2 py-space-1 text-start text-tx no-underline"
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
      class="focus-inset press-tint -mx-space-2 row-cells items-start rounded-sm border-none bg-transparent px-space-2 py-space-1 text-start text-inherit text-tx"
      data-recap-open
      onclick={one.open}
      type="button"
    >
      {@render face(one)}
    </button>
  {:else}
    <div {...tip} class="row-cells items-start py-space-1 text-tx">
      {@render face(one)}
    </div>
  {/if}
{/snippet}

<!-- Lines of one kind, each pressed whole where it opens somewhere, its
     state's words over its chip on hover and focus: the list owns its
     columns (mark, words, chip), so its chips start on one edge, and each
     list's words keep the room its own chips leave. -->
{#snippet lines(list: Line[], name?: string, ink = "text-tx")}
  <ol
    aria-label={name}
    class="m-0 rows-grid list-none gap-x-space-2 gap-y-space-1 p-0 {ink}"
  >
    {#each list as one (one.key)}
      <li class="row-cells [&>*]:col-span-full">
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
    style:--row-cols="var(--spacing-icon-16) minmax(0, 1fr) auto"
    {@attach highlight({ rows: "[data-recap-open]" })}
  >
    {#if questions.length + said.length > 0}
      <div class="flex min-w-0 flex-col gap-space-3 type-body">
        {#if questions.length > 0}
          {@render lines(questions, returnRecapWords.questions)}
        {/if}
        {#if said.length > 0}
          <!-- What the session said needs no name: the message mark leads it. -->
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
