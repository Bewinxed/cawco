<script lang="ts">
  import { changingWords } from "@cawco/core/words/changing";
  import { waitingWords } from "@cawco/core/words/waiting";
  /**
   * What a session waits on the person for, one row per question (rows.ts):
   * the asks its tree's turns are parked on, then the questions its tree
   * put to him and he has not answered. Once he answers one it leaves.
   *
   * Every row reads down the same columns (DESIGN.md, The Row Grid Rule):
   * its kind's glyph centred in the 28px lead column (a decision, a preview
   * to judge (Preview), a pin, a permission, a question, a sign-in, each Solar's
   * duotone tile), then the question in body over its facts in meta (the
   * artifact, and the session under this one that asked, whole: who asked
   * is never cut). One whose subject is being worked on is the same row, the
   * mark of that in its glyph's place (WorkMark). The words alone wrap, from one x, to the row's end.
   *
   * A press opens what asks it where it asks (`onopen`): an artifact in its
   * session's panel at its card, its pin or its top; a permission or a
   * question in the composer that holds it; a sign-in at its card in the transcript.
   * An open that did not go says why under its row, with Try again
   * (`faultOf`, RowFault). A row's button is named by what it shows: its
   * question and its facts.
   */
  import type { Component } from "svelte";
  import { Facts } from "#lib/components/ui/facts/index.js";
  import {
    IconDecisions,
    IconEye,
    IconKey,
    IconQuestion,
    IconShieldKeyhole,
  } from "#lib/icons.js";
  import RowFault from "../RowFault.svelte";
  import { isAsk, type WaitingKind, type WaitingRow } from "./rows";
  import WorkMark from "./WorkMark.svelte";

  let {
    rows,
    onopen,
    faultOf = () => null,
  }: {
    rows: WaitingRow[];
    onopen: (row: WaitingRow) => void;
    /** Why the row's last open did not go; null once it went. */
    faultOf?: (row: WaitingRow) => string | null;
  } = $props();

  const KIND_GLYPH: Record<WaitingKind, Component<Record<string, unknown>>> = {
    card: IconDecisions,
    judge: IconEye,
    permission: IconShieldKeyhole,
    question: IconQuestion,
    connect: IconKey,
  };

  /** The row's facts: the artifact that asks it, and the session under this one that did. */
  const facts = (row: WaitingRow): string[] =>
    [
      isAsk(row) ? null : row.artifact.title,
      row.from ? waitingWords.fromSession(row.from.title) : null,
    ].filter((one): one is string => !!one);
</script>

<ul data-slot="waiting-list" class="flex flex-col">
  {#each rows as row (row.key)}
    {const Glyph = $derived(KIND_GLYPH[row.kind])}
    {const kind = $derived(
      row.workedOn
        ? changingWords.stateOf(row.workedOn)
        : waitingWords.kind[row.kind]
    )}
    {const said = $derived(facts(row))}
    <li class="relative" data-waiting-row>
      <!-- The face is the row: hover, press and focus draw on its one rounded box. -->
      <button
        class="focus-inset row-fill press-tint row-inset grid grid-cols-(--waiting-cols) items-start gap-x-items rounded-sm py-items text-start"
        data-kind={row.kind}
        data-worked-on={row.workedOn ? "" : undefined}
        data-waiting-face
        onclick={() => onopen(row)}
        style:--waiting-cols="var(--spacing-row-compact) minmax(0, 1fr)"
        type="button"
      >
        <span
          class="mark-cell type-body w-row-compact text-tx-2"
          title={kind}
          data-box
        >
          {#if row.workedOn}
            <WorkMark state={row.workedOn.state} />
            <span class="sr-only">{kind}</span>
          {:else}
            <Glyph aria-hidden="true" class="size-icon-16" />
          {/if}
        </span>
        <span class="flex min-w-0 flex-col gap-inside">
          <span class="type-body line-clamp-3 wrap-anywhere text-tx"
            >{row.words}</span
          >
          {#if said.length > 0}
            <Facts facts={said} />
          {/if}
        </span>
      </button>
      <RowFault
        again={() => onopen(row)}
        end="var(--inset)"
        indent="calc(var(--inset) + var(--spacing-row-text))"
        reason={faultOf(row)}
      />
    </li>
  {/each}
</ul>
