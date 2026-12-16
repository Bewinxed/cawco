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
   * The changelog is sections, one per kind, each headed once by its mark
   * and its name; its rows are their words alone (the owner's pin 11:
   * "make it sections with the icon and just put the rows, with the status
   * chips aligned to end, no icons on statuses"). Where a row stands
   * somewhere other than its normal, lasting state, its status is a chip of
   * words at the column's end edge: a request's review once decided, its
   * checks while they run or once they failed, and its end (merged, closed)
   * or draft; a commit not pushed; a task's stage left and stage reached.
   * A request waiting for review with its checks passed, a pushed commit
   * and a landing draw none. On the leading side, a question work waits on
   * is paused, and the last reply wears a message. A line's standing whole
   * is its tooltip and the end of its accessible name. One column where the
   * room is narrow, in that order. Every line that opens somewhere is
   * pressed whole.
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
    IconCommit,
    IconPause,
    IconPullRequest,
    IconReply,
    IconStatusCheck,
    IconTaskList,
  } from "#lib/icons.js";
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

  /** A mark: a glyph in its ink. */
  interface Look {
    glyph: Component<{ class?: string }>;
    ink: string;
  }

  /** A status chip: its words in their status's ink, or a move's two stages by name. */
  type Chip = { ink: string; words: string } | { from: string; to: string };

  /** One line: its mark, its words, where it stands, and where it opens. */
  interface Line {
    at: number;
    /** Where it stands, where that is not its normal, lasting state: a chip each. */
    chips?: Chip[];
    /** A reply's words hold two lines. */
    clamp?: boolean;
    /** Why its last open did not go. */
    fault: string | null;
    /** A page it opens, in a tab of its own. */
    href?: string;
    key: string;
    /** Its mark on the leading side; none in the changelog, whose section's head wears it, nor where its words say what it is. */
    lead?: Look;
    /** Its press, where it opens in the dashboard. */
    open: (() => unknown) | null;
    /** Where it stands, whole: its tooltip, and its accessible name's end. */
    state?: string;
    words: string;
  }

  const here = sessionHere();
  const beside = besideHere();
  /** Why a line's last open did not go, by its key. */
  const refused = $state<Record<string, string | null>>({});
  /** What each line's tooltip stands beside: its chips, else its mark's place. */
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
  /** A chip of `words` in `ink`, a status's. */
  const chip = (words: string, ink = "text-tx-2"): Chip => ({ words, ink });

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
          key: one.task,
          at: one.at ?? 0,
          chips: [{ from, to }],
          state: returnRecapWords.moved(from, to),
        };
      })
    )
  );

  /** A reviewer's decision as its chip, once one was made. */
  const REVIEW_CHIP: Partial<Record<NonNullable<SessionPull["review"]>, Chip>> =
    {
      approved: chip(returnRecapWords.chip.approved, "text-success"),
      changes: chip(returnRecapWords.chip.changes, "text-needs"),
    };
  /** Its checks as their chip, while they run or once they failed. */
  const CHECKS_CHIP: Partial<Record<NonNullable<SessionPull["checks"]>, Chip>> =
    {
      pending: chip(returnRecapWords.chip.checksRunning, "text-live"),
      red: chip(returnRecapWords.chip.checksFailed, "text-danger"),
    };
  /** A request's chips: one the hub could not read; an ended one's end, or a draft; an open one's review once decided, then its checks while they run or once they failed. Waiting for review with its checks passed is its normal state, and has none. */
  const pullChips = (pull: SessionPull): Chip[] => {
    const words = returnRecapWords.chip;
    switch (pull.state) {
      case null:
        return pull.problem === null ? [] : [chip(words.unread, "text-danger")];
      case "merged":
        return [chip(words.merged, "text-success")];
      case "closed":
        return [chip(words.closed)];
      case "draft":
      case "open": {
        const review = REVIEW_CHIP[pull.review ?? "none"];
        const checks = pull.checks ? CHECKS_CHIP[pull.checks] : undefined;
        return [
          ...(pull.state === "draft" ? [chip(words.draft)] : []),
          ...(review ? [review] : []),
          ...(checks ? [checks] : []),
        ];
      }
    }
  };
  /** Where a request stands, whole: an open one's review and checks, its state alone otherwise. */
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
        key: pull.url,
        at: pull.ownedAt,
        words: pull.title || pull.ref,
        href: pull.url,
        chips: pullChips(pull),
        state: words.charAt(0).toUpperCase() + words.slice(1),
        open: null,
        fault: null,
      };
    })
  );
  /** The commits no request holds: one not pushed says so. */
  const commits = $derived(
    (recap.commits ?? [])
      .filter((one) => !(one.pushedTo && held.has(one.pushedTo)))
      .map((one, n): Line => ({
        key: `commit:${one.sha ?? n}`,
        at: one.at,
        words: one.subject,
        chips: one.pushedTo
          ? []
          : [chip(returnRecapWords.notPushed, "text-caution")],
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
  /** The changelog's sections, in the order it reads, each headed by its kind's mark and name. */
  const changes = $derived(
    [
      {
        name: returnRecapWords.landed,
        mark: { glyph: IconStatusCheck, ink: "text-success" },
        list: landed,
      },
      {
        name: returnRecapWords.pulls,
        mark: quiet(IconPullRequest),
        list: pulls,
      },
      {
        name: returnRecapWords.commits,
        mark: quiet(IconCommit),
        list: commits,
      },
      { name: returnRecapWords.tasks, mark: quiet(IconTaskList), list: moved },
    ].filter((one) => one.list.length > 0)
  );
  const questions = $derived([...asked, ...waited]);
</script>

<!-- A mark, in a 16px box. -->
{#snippet look(mark: Look)}
  <mark.glyph class="block size-icon-16 {mark.ink}" />
{/snippet}

<!-- A line: its mark's place, centred on its first line (none in a list
     whose head wears its mark, its words on the head's edge), its words,
     and its chips on the column's end edge, the first on the words' first
     baseline and any other under it. -->
{#snippet face(one: Line, marked: boolean)}
  {@const chips = one.chips ?? []}
  {#if marked}
    <span
      aria-hidden="true"
      class="flex h-lh w-icon-16 flex-none items-center"
      {@attach anchor(chips.length > 0 ? `${one.key}:lead` : one.key)}
    >
      {#if one.lead}
        {@render look(one.lead)}
      {/if}
    </span>
  {/if}
  <span
    class="flex min-w-0 flex-auto items-baseline gap-space-2 self-baseline"
    {@attach !marked && chips.length === 0 && anchor(one.key)}
  >
    <span
      class={cn(
        "min-w-0 flex-auto text-pretty wrap-break-word",
        one.clamp && "line-clamp-2"
      )}
      ><bdi>{one.words}</bdi>{#if one.state}<span class="sr-only"
          >, {one.state}</span
        >{/if}</span
    >
    {#if chips.length > 0}
      <span
        aria-hidden="true"
        class="pointer-events-none -my-space-1 flex flex-none flex-col items-end gap-space-1"
        {@attach anchor(one.key)}
      >
        {#each chips as part, n (n)}
          <span
            class={chipVariants({
              variant: "state",
              class: cn("gap-space-1 px-space-2", "ink" in part && part.ink),
            })}
          >
            {#if "ink" in part}
              {part.words}
            {:else}
              <span class="text-tx-2">{part.from}</span>
              <span class="text-tx-3">→</span>
              <span class="text-tx">{part.to}</span>
            {/if}
          </span>
        {/each}
      </span>
    {/if}
  </span>
{/snippet}

{#snippet pressed(one: Line, tip: Record<string, unknown>, marked: boolean)}
  {#if one.href}
    <a
      {...tip}
      class="focus-inset press-tint -mx-space-2 flex items-start gap-space-2 rounded-sm px-space-2 py-space-1 text-start text-tx no-underline"
      data-recap-open
      href={one.href}
      rel="noopener noreferrer"
      target="_blank"
    >
      {@render face(one, marked)}
    </a>
  {:else if one.open}
    <button
      {...tip}
      class="focus-inset press-tint -mx-space-2 flex items-start gap-space-2 rounded-sm border-none bg-transparent px-space-2 py-space-1 text-start text-inherit text-tx"
      data-recap-open
      onclick={one.open}
      type="button"
    >
      {@render face(one, marked)}
    </button>
  {:else}
    <div {...tip} class="flex items-start gap-space-2 py-space-1 text-tx">
      {@render face(one, marked)}
    </div>
  {/if}
{/snippet}

<!-- Lines of one kind, each pressed whole where it opens somewhere, its
     standing's words over its chips on hover and focus; its chips end on
     the column's end edge. -->
{#snippet lines(list: Line[], name?: string, ink = "text-tx", marked = true)}
  <ol
    aria-label={name}
    class="m-0 flex list-none flex-col gap-y-space-1 p-0 {ink}"
  >
    {#each list as one (one.key)}
      <li class="flex flex-col">
        {#if one.state}
          <Tip anchor={anchors[one.key]} label={one.state} lazy side="top">
            {#snippet children(tip)}
              {@render pressed(one, tip, marked)}
            {/snippet}
          </Tip>
        {:else}
          {@render pressed(one, {}, marked)}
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
          <!-- A section: its kind's mark and name once, then its rows. -->
          <section class="flex flex-col gap-space-1">
            <h3 class="m-0 flex items-start gap-space-2 type-meta text-tx-2">
              <span
                aria-hidden="true"
                class="flex h-lh w-icon-16 flex-none items-center"
                >{@render look(group.mark)}</span
              >
              <span class="self-baseline">{group.name}</span>
            </h3>
            {@render lines(group.list, group.name, "text-tx", false)}
          </section>
        {/each}
      </div>
    {/if}
  </div>
{/if}
