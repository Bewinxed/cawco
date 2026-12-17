<script lang="ts">
  /**
   * What a return's recap says happened (core `ReturnRecap`), so it catches
   * the person up with nothing to open:
   *
   * 1. Where the session left off: its last reply's first sentence, as a plain
   *    lead line flush on the card's edge with no quote chrome, pressed to jump
   *    to that reply.
   * 2. Sections: Open questions (blocking first with a `Blocking` chip), then
   *    the changelog — Landed, Pull requests (with commits pushed to a PR's
   *    branch folded into it, showing one standing chip from core
   *    `pullStanding`), remaining Commits, and moved Tasks. Each kind is headed
   *    once by its icon and name (`type-label text-tx`); its rows start flush
   *    on the section head's edge with no repeated icons, every status uses the
   *    kit's inline `Chip` (`name` for its title, `trail` for its status icon;
   *    `lead` omitted because the section head already names the kind), and
   *    tooltips appear only where they add information not already drawn in
   *    words on the row.
   *
   * On a desk (`@tiles-pair`), sections balance across two measured columns
   * (`5fr` / `9fr` when questions or landings stand beside status-chipped
   * changelog sections, or `3fr` / `2fr` when only changelog sections exist)
   * so lines stay in a comfortable reading measure, status chips sit close to
   * their titles, and the whole card fits without overflowing. On narrow
   * screens they stack in reading order with status chips directly beneath
   * each title. Both RecapCard (over the composer) and SystemLine (in the
   * transcript) draw it.
   */
  import { referenceRuns } from "@cawco/core/reference-faces";
  import {
    commitId,
    landingId,
    type ReturnRecap,
    standingRecap,
  } from "@cawco/core/return-recap";
  import { pullStanding, type SessionPull } from "@cawco/core/session-pulls";
  import { askLinkWords } from "@cawco/core/words/ask-link";
  import { returnRecapWords } from "@cawco/core/words/return-recap";
  import { sessionPullWords } from "@cawco/core/words/session-pulls";
  import type { Component } from "svelte";
  import type { SVGAttributes } from "svelte/elements";
  import { Chip, chipVariants } from "#lib/components/ui/chip/index.js";
  import { highlight } from "#lib/components/ui/highlight/highlight.svelte.js";
  import type { GlyphStatus } from "#lib/components/ui/live-dot/glyph.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  import {
    IconCommit,
    IconGitMerge,
    IconLaptop,
    IconPullRequest,
    IconQuestion,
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
    recap: kept,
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

  /** The recap, each thing it tells told once (a delegate that landed the same commit twice): what keys the rows. */
  const recap = $derived(standingRecap([kept]) ?? kept);

  /** Equal left/right stage tracks with a centred arrow inside each kit inline chip. */
  const MOVE_CHIP_COLS =
    "minmax(max-content, 1fr) auto minmax(max-content, 1fr)";

  /** A section's heading mark: a Solar glyph in its ink. */
  interface Mark {
    glyph: Component<{ class?: string }>;
    ink: string;
  }

  /** One status chip at a row's end edge: kit inline Chip (`name` title, `trail` status mark — `lead` omitted under a section head that names the kind) or an aligned task stage move on the same inline chip recipe. */
  type StatusChip =
    | {
        name: string;
        trail?:
          | { glyph: GlyphStatus; sr?: string; tone?: "muted" }
          | { icon: Component<SVGAttributes<SVGSVGElement>>; ink: string };
      }
    | { from: string; to: string };

  /** One line in a section: its words, optional end-aligned status chip, and where it opens. */
  interface Line {
    at: number;
    /** Single non-default standing shown as a kit inline chip on the trailing edge. */
    chip?: StatusChip;
    /** Why its last open did not go. */
    fault: string | null;
    /** External page opened in a new tab. */
    href?: string;
    key: string;
    /** Dashboard action on press. */
    open: (() => unknown) | null;
    /** Extra standing not already shown on the row, for a hover/focus tooltip and screen readers. */
    tip?: string;
    /** Whether `tip` already states the chip's standing too, so screen readers hear it once. */
    tipReplacesChip?: boolean;
    words: string;
  }

  /** One named section of lines with its leading mark. */
  interface Section {
    /** Share stage-move columns across every row so arrows align down the list. */
    alignedMoves?: boolean;
    list: Line[];
    mark: Mark;
    name: string;
  }

  const here = sessionHere();
  const beside = besideHere();
  /** Why a line's last open did not go, by its key. */
  const refused = $state<Record<string, string | null>>({});
  /** What each line's tooltip anchors beside: its status badges, else its words. */
  const anchors = $state<Record<string, Element>>({});
  const anchor = (key: string) => (node: Element) => {
    anchors[key] = node;
    return () => {
      if (anchors[key] === node) {
        delete anchors[key];
      }
    };
  };

  const quiet = (glyph: Component<{ class?: string }>): Mark => ({
    glyph,
    ink: "text-tx-2",
  });

  /** A record by its link: a question's own words, else the dashboard's name for it, and its open. */
  function linked(link: string): Pick<Line, "open" | "words" | "fault"> {
    const run = referenceRuns(link).find((one) => "href" in one);
    if (!(run && "href" in run)) {
      return { words: link, open: null, fault: null };
    }
    const { href, label } = run;
    const face = referenceFace(href);
    return {
      words: askLinkWords.asked(label) ?? face?.words ?? label,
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

  /** Where the session left off: its last reply's first line, opening in the transcript. */
  const said = $derived(
    recap.reply
      ? {
          key: `reply:${recap.reply.record}`,
          words: recap.reply.line,
          open: () => askOpenAt(instanceId, recap.reply?.record ?? ""),
        }
      : null
  );

  const landed = $derived(
    inOrder(
      recap.landed.map((one): Line => {
        const work = linked(one.work);
        return {
          ...work,
          key: landingId(one),
          at: one.at ?? 0,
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
          chip: { from, to },
        };
      })
    )
  );

  /** A pull request's single standing chip (core `pullStanding`), following `icon | title | status`. */
  const pullChip = (pull: SessionPull): StatusChip | undefined => {
    const words = returnRecapWords.chip;
    switch (pullStanding(pull)) {
      case "reading":
      case "review":
        return undefined;
      case "unread":
        return { name: words.unread, trail: { glyph: "failed" } };
      case "merged":
        return {
          name: words.merged,
          trail: { icon: IconGitMerge, ink: "text-success" },
        };
      case "closed":
        return { name: words.closed, trail: { glyph: "done", tone: "muted" } };
      case "changes":
        return {
          name: words.review,
          trail: { glyph: "needs", sr: sessionPullWords.review.changes },
        };
      case "failed":
        return { name: words.checks, trail: { glyph: "failed", sr: "failed" } };
      case "draft":
        return { name: words.draft, trail: { glyph: "idle" } };
      case "checks":
        return {
          name: words.checks,
          trail: { glyph: "loading", sr: "running" },
        };
      case "approved":
        return {
          name: words.review,
          trail: { glyph: "done", sr: sessionPullWords.review.approved },
        };
    }
  };

  /** Review and checks words for an open or draft pull request, once either adds information past the chip's title. */
  const openPullTipParts = (
    pull: SessionPull
  ): { parts: string[]; replacesChip: boolean } => {
    const review =
      pull.state === "open" || pull.review === "changes"
        ? sessionPullWords.review[pull.review ?? "none"]
        : null;
    const checks = pull.checks ? sessionPullWords.checks[pull.checks] : null;
    const standing = pullStanding(pull);
    if (standing === "draft" && !review && !checks) {
      return { parts: [], replacesChip: false };
    }
    return {
      parts: [...(review ? [review] : []), ...(checks ? [checks] : [])],
      replacesChip: standing !== "review" && standing !== "draft",
    };
  };

  /** Full standing (review + checks together, unread reason, folded commits) whenever the row's single chip does not say it in words. */
  const pullTip = (
    pull: SessionPull,
    holds: number
  ): { replacesChip: boolean; tip: string } | undefined => {
    let base: { parts: string[]; replacesChip: boolean } = {
      parts: [],
      replacesChip: false,
    };
    if (pull.state === null) {
      base = {
        parts: [pull.problem ?? sessionPullWords.unread],
        replacesChip: false,
      };
    } else if (pull.state === "open" || pull.state === "draft") {
      base = openPullTipParts(pull);
    }
    const parts = [
      ...base.parts,
      ...(holds > 0 ? [returnRecapWords.holds(holds)] : []),
    ];
    const words = parts.join(", ");
    return words
      ? {
          tip: words.charAt(0).toUpperCase() + words.slice(1),
          replacesChip: base.replacesChip,
        }
      : undefined;
  };

  /** Whether `at` is in the stretch the recap tells of. */
  const inStretch = (at: number | null): boolean =>
    at !== null && at >= recap.since && at <= recap.back;

  /** Pull requests the session opened, or whose standing moved, while away, live from the board. */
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
      const chip = pullChip(pull);
      const tip = pullTip(pull, holds);
      return {
        key: pull.url,
        at: pull.ownedAt,
        words: pull.title || pull.ref,
        href: pull.url,
        ...(chip ? { chip } : {}),
        ...(tip ? { tip: tip.tip, tipReplacesChip: tip.replacesChip } : {}),
        open: null,
        fault: null,
      };
    })
  );

  /** Commits no pull request holds: unpushed ones wear a Local chip with laptop status in trail; pushed ones name their branch in a tooltip. */
  const commits = $derived(
    (recap.commits ?? [])
      .filter((one) => !(one.pushedTo && held.has(one.pushedTo)))
      .map((one): Line => ({
        key: `commit:${commitId(one)}`,
        at: one.at,
        words: one.subject,
        ...(one.pushedTo
          ? { tip: returnRecapWords.pushedTo(one.pushedTo) }
          : {
              chip: {
                name: returnRecapWords.notPushed,
                trail: { icon: IconLaptop, ink: "text-caution" },
              },
            }),
        ...(one.url ? { href: one.url } : {}),
        open: null,
        fault: null,
      }))
  );

  /** What waits on the person now, blocking questions first with a Blocking chip and needs status mark. */
  const asked = $derived(
    (waits?.rows ?? [])
      .map((row): Line & { blocks: boolean } => {
        const blocks = blocksWork(row);
        return {
          key: row.key,
          at: 0,
          words: row.words,
          ...(blocks
            ? {
                chip: {
                  name: returnRecapWords.blocking,
                  trail: { glyph: "needs" as const },
                },
              }
            : {}),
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
        }))
  );

  const questions = $derived([...asked, ...waited]);

  /**
   * Sections split across two balanced desk columns (`@tiles-pair`):
   * - Narrative / action column: Open questions, then what Landed, by its work's title.
   * - Status changelog column: Pull requests, Commits, Tasks.
   * When only changelog sections exist (e.g. a quiet night with PRs and
   * commits), the first section takes the wider leading column and the rest
   * stand beside it, so neither column sits empty and badges stay close to
   * their titles.
   */
  const columns = $derived.by(() => {
    const narrative: Section[] = [
      ...(questions.length > 0
        ? [
            {
              name: returnRecapWords.questions,
              mark: { glyph: IconQuestion, ink: "text-needs" },
              list: questions,
            },
          ]
        : []),
      ...(landed.length > 0
        ? [
            {
              name: returnRecapWords.landed,
              mark: { glyph: IconStatusCheck, ink: "text-success" },
              list: landed,
            },
          ]
        : []),
    ];
    const status: Section[] = [
      ...(pulls.length > 0
        ? [
            {
              name: returnRecapWords.pulls,
              mark: quiet(IconPullRequest),
              list: pulls,
            },
          ]
        : []),
      ...(commits.length > 0
        ? [
            {
              name: returnRecapWords.commits,
              mark: quiet(IconCommit),
              list: commits,
            },
          ]
        : []),
      ...(moved.length > 0
        ? [
            {
              alignedMoves: true,
              name: returnRecapWords.tasks,
              mark: quiet(IconTaskList),
              list: moved,
            },
          ]
        : []),
    ];
    if (narrative.length > 0 && status.length > 0) {
      return {
        lead: narrative,
        trail: status,
        tracks: "minmax(0, 5fr) minmax(0, 9fr)",
      };
    }
    if (narrative.length === 0 && status.length > 1) {
      const [first, ...rest] = status;
      return {
        lead: first ? [first] : [],
        trail: rest,
        tracks: "minmax(0, 3fr) minmax(0, 2fr)",
      };
    }
    return {
      lead: [...narrative, ...status],
      trail: [] as Section[],
      tracks: "minmax(0, 1fr)",
    };
  });

  const hasSections = $derived(
    columns.lead.length > 0 || columns.trail.length > 0
  );
</script>

{#snippet sectionHead(mark: Mark, name: string)}
  <h3
    class="m-0 flex items-center gap-space-2 type-label text-tx"
    data-recap-head
  >
    <span aria-hidden="true" class="flex flex-none items-center">
      <mark.glyph class="block size-icon-16 {mark.ink}" />
    </span>
    <span>{name}</span>
  </h3>
{/snippet}

{#snippet statusChip(part: StatusChip)}
  {#if "name" in part}
    {#snippet chipTrail()}
      {#if part.trail && "icon" in part.trail}
        {@const Icon = part.trail.icon}
        <Icon
          aria-hidden="true"
          class={cn("block size-icon-16 flex-none", part.trail.ink)}
        />
      {:else if part.trail}
        <LiveDot
          aria-hidden="true"
          status={part.trail.glyph}
          tone={part.trail.tone}
        />
        {#if part.trail.sr}<span class="sr-only"> {part.trail.sr}</span>{/if}
      {/if}
    {/snippet}
    <Chip
      as="span"
      name={part.name}
      trail={part.trail ? chipTrail : undefined}
      variant="inline"
    />
  {:else}
    <span class={chipVariants({ variant: "inline", class: "w-full" })}>
      <span
        class="grid w-full grid-cols-(--move-chip-cols) items-center gap-x-space-1"
        style:--move-chip-cols={MOVE_CHIP_COLS}
      >
        <span aria-hidden="true" class="justify-self-start">{part.from}</span>
        <span aria-hidden="true" class="justify-self-center text-tx-2">→</span>
        <span aria-hidden="true" class="justify-self-end">{part.to}</span>
      </span>
      <span class="sr-only">{returnRecapWords.moved(part.from, part.to)}</span>
    </span>
  {/if}
{/snippet}

<!-- One flush-left row: its words on the section head's start edge. On desk
     columns (`@tiles-pair`), every row's status chip stays pinned on the
     first line at the trailing end edge while longer titles wrap beside it,
     so chips never zig-zag between inline and dropped positions. On narrow
     phones, the chip sits flush-left directly beneath the title. Each title
     decides its own writing direction (`dir="auto"`) so RTL text lays out
     from the right edge of its own column while keeping the row's end rail. -->
{#snippet face(one: Line)}
  {@const chip = one.chip}
  <span
    class={cn(
      "flex min-w-0 flex-auto gap-x-space-2 gap-y-space-1",
      chip
        ? "flex-col @tiles-pair:flex-row @tiles-pair:items-start @tiles-pair:justify-between"
        : "items-start"
    )}
    {@attach !chip && anchor(one.key)}
  >
    <span
      class="min-w-0 flex-1 text-start text-pretty wrap-break-word in-data-recap-cut:line-clamp-(--cut-lines)"
      data-recap-words
      dir="auto"
      >{one.words}{#if chip && !one.tipReplacesChip}<span class="sr-only"
          >,
        </span>{/if}{#if one.tip && one.tipReplacesChip}<span class="sr-only"
          >, {one.tip}</span
        >{/if}</span
    >
    {#if chip}
      <span
        aria-hidden={one.tipReplacesChip ? "true" : undefined}
        class="pointer-events-none flex flex-none items-center justify-start self-start @tiles-pair:h-lh @tiles-pair:justify-end"
        data-recap-chip
        {@attach anchor(one.key)}
      >
        {@render statusChip(chip)}
      </span>
    {/if}
    {#if one.tip && !one.tipReplacesChip}
      <span class="sr-only">, {one.tip}</span>
    {/if}
  </span>
{/snippet}

<!-- A task stage-move row sharing the section's 2 grid tracks so every
     `from → to` chip takes one uniform width, `from` hugs the left edge, `to`
     hugs the right edge, and every arrow aligns down the list. -->
{#snippet alignedMoveFace(one: Line)}
  {@const chip = one.chip}
  <span
    class="col-span-full min-w-0 text-start text-pretty wrap-break-word in-data-recap-cut:line-clamp-(--cut-lines) @tiles-pair:col-span-1"
    data-recap-words
    dir="auto"
    >{one.words}{#if chip}<span class="sr-only">, </span>{/if}</span
  >
  {#if chip}
    <span
      class="pointer-events-none flex items-center self-start @tiles-pair:col-start-2 @tiles-pair:h-lh"
      data-recap-chip
      {@attach anchor(one.key)}
    >
      {@render statusChip(chip)}
    </span>
  {/if}
{/snippet}

{#snippet pressed(
  one: Line,
  tip: Record<string, unknown>,
  alignedMoves = false
)}
  {#if alignedMoves}
    {#if one.href}
      <a
        {...tip}
        class="focus-inset press-tint col-span-full grid grid-cols-subgrid items-start gap-y-space-1 rounded-sm px-space-2 py-space-1 text-start text-inherit no-underline coarse:min-h-control-lg coarse:py-space-2"
        data-recap-open
        href={one.href}
        rel="noopener noreferrer"
        target="_blank"
      >
        {@render alignedMoveFace(one)}
      </a>
    {:else if one.open}
      <button
        {...tip}
        class="focus-inset press-tint col-span-full grid grid-cols-subgrid items-start gap-y-space-1 rounded-sm border-none bg-transparent px-space-2 py-space-1 text-start text-inherit coarse:min-h-control-lg coarse:py-space-2"
        data-recap-open
        onclick={one.open}
        type="button"
      >
        {@render alignedMoveFace(one)}
      </button>
    {:else}
      <div
        {...tip}
        class="col-span-full grid grid-cols-subgrid items-start gap-y-space-1 px-space-2 py-space-1 text-inherit"
      >
        {@render alignedMoveFace(one)}
      </div>
    {/if}
  {:else if one.href}
    <a
      {...tip}
      class="focus-inset press-tint -mx-space-2 flex items-start rounded-sm px-space-2 py-space-1 text-start text-inherit no-underline coarse:min-h-control-lg coarse:items-center coarse:py-space-2"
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
      class="focus-inset press-tint -mx-space-2 flex items-start rounded-sm border-none bg-transparent px-space-2 py-space-1 text-start text-inherit coarse:min-h-control-lg coarse:items-center coarse:py-space-2"
      data-recap-open
      onclick={one.open}
      type="button"
    >
      {@render face(one)}
    </button>
  {:else}
    <div {...tip} class="flex items-start py-space-1 text-inherit">
      {@render face(one)}
    </div>
  {/if}
{/snippet}

{#snippet sectionBlock(group: Section)}
  <section class="flex min-w-0 flex-col gap-space-1">
    {@render sectionHead(group.mark, group.name)}
    <ol
      aria-label={group.name}
      class={cn(
        "m-0 list-none p-0 type-body text-tx-2 @max-tiles-pair:gap-y-space-1",
        group.alignedMoves
          ? "-mx-space-2 grid grid-cols-(--move-cols-phone) gap-x-space-2 @tiles-pair:grid-cols-(--move-cols-desk)"
          : "flex flex-col"
      )}
      style:--move-cols-desk={group.alignedMoves
        ? "minmax(0, 1fr) auto"
        : undefined}
      style:--move-cols-phone={group.alignedMoves
        ? "auto minmax(0, 1fr)"
        : undefined}
    >
      {#each group.list as one (one.key)}
        <li
          class={cn(
            "data-recap-cut:pb-recap-cut",
            group.alignedMoves
              ? "col-span-full grid grid-cols-subgrid"
              : "flex flex-col"
          )}
          data-recap-row
        >
          {#if one.tip}
            <Tip anchor={anchors[one.key]} label={one.tip} lazy side="top">
              {#snippet children(tip)}
                {@render pressed(one, tip, group.alignedMoves)}
              {/snippet}
            </Tip>
          {:else}
            {@render pressed(one, {}, group.alignedMoves)}
          {/if}
          {#if one.fault}
            <div
              class={group.alignedMoves
                ? "col-span-full px-space-2"
                : undefined}
            >
              <RowFault again={() => one.open?.()} reason={one.fault} />
            </div>
          {/if}
        </li>
      {/each}
    </ol>
  </section>
{/snippet}

{#if said || hasSections}
  <div
    class={cn("@container relative flex flex-col gap-space-3", className)}
    data-recap-records
    {@attach highlight({ rows: "[data-recap-open]" })}
  >
    {#if said}
      <button
        class="focus-inset press-tint -mx-space-2 flex items-start rounded-sm border-none bg-transparent px-space-2 py-space-1 text-start text-tx-2 coarse:min-h-control-lg coarse:items-center coarse:py-space-2"
        data-recap-open
        data-recap-row
        onclick={said.open}
        type="button"
      >
        <span
          class="min-w-0 max-w-measure flex-auto text-start type-body text-pretty wrap-break-word line-clamp-2"
          dir="auto"
        >
          {said.words}
        </span>
      </button>
      {#if hasSections}
        <hr class="m-0 border-0 border-t border-ui" />
      {/if}
    {/if}

    {#if hasSections}
      <div
        class="grid grid-cols-1 gap-x-space-4 gap-y-space-3 @tiles-pair:grid-cols-(--recap-cols)"
        style:--recap-cols={columns.tracks}
      >
        <div class="flex min-w-0 flex-col gap-space-3">
          {#each columns.lead as group (group.name)}
            {@render sectionBlock(group)}
          {/each}
        </div>
        {#if columns.trail.length > 0}
          <div
            class="flex min-w-0 flex-col gap-space-3 border-t border-ui pt-space-3 @tiles-pair:border-t-0 @tiles-pair:border-s @tiles-pair:ps-space-4 @tiles-pair:pt-0"
          >
            {#each columns.trail as group (group.name)}
              {@render sectionBlock(group)}
            {/each}
          </div>
        {/if}
      </div>
    {/if}
  </div>
{/if}
