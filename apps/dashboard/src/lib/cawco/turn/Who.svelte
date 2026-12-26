<script lang="ts">
  /**
   * The role label leading every turn — a mark (the agent's live mark, the
   * reader's person drawn in the same dot matrix on the same 16px tile), the
   * speaker's name at the body step, and the turn's clock time held back
   * until the reader asks for it.
   */
  import type { Snippet } from "svelte";
  import { AgentMark } from "#lib/components/ui/agent-mark/index.js";
  import { elevatedVariants } from "#lib/components/ui/elevated/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import { keepDevicePixel } from "#lib/platform/device-ratio.svelte.js";
  import { formatAgeShort } from "#lib/utils/time.js";
  import { speakerAgent } from "../transcript/speaker";
  import { TURN_CLOCK } from "./clock";
  import { useVoice } from "./voice";

  let {
    you = false,
    grouped = false,
    name,
    timestamp,
    note,
    live = false,
    working = false,
    noteLive = false,
    shown = false,
    actions,
    end,
  }: {
    /**
     * Controls on the speaker line, before its clock: the reader's message's
     * own actions (MessageRow's strip). They take their room whether shown or
     * not, so showing them changes paint only.
     */
    actions?: Snippet;
    /** A control after the clock, at the line's end: a touch screen's handle to them. */
    end?: Snippet;
    you?: boolean;
    /**
     * The turn in flight: a pane's own face for its speaker (`voice`) draws
     * it at work.
     */
    live?: boolean;
    /**
     * The speaker is at work on what it says next and has said none of it
     * yet: its live mark plays its own working motion (ui/agent-mark),
     * where its words will come.
     */
    working?: boolean;
    /**
     * The speaker's turn right above said who this is: no mark and no name on
     * screen (the name stays for a screen reader, so every turn is still a
     * heading that says who). What is left — the clock, or the note in its
     * place — floats into the end of the turn's first line and adds no height.
     * The reader's later message in a run has a line of its own for it (its
     * part line, MessageRow), and there the clock stands at rest: the line
     * says when that message was sent, never stands empty.
     */
    grouped?: boolean;
    name: string;
    timestamp?: Date | string;
    /**
     * A word in the clock's place, for a turn that has no clock: a queued
     * message has not happened yet, so it has no time to show and this says
     * what it is instead. Always visible — unlike the clock, which is context
     * the reader hovers for, this is the row's whole status.
     */
    note?: string;
    /** The note says something on its way ("sending…"): the live dot stands before it. */
    noteLive?: boolean;
    /**
     * The clock stands at rest and says the turn's age ("2h"), the string a
     * list row says for the same moment: in a short thread (a pin's, a Caw
     * thread of two turns, a quoted turn) when each turn was is a fact the
     * reader needs without asking for it.
     */
    shown?: boolean;
  } = $props();

  // The reader's mark is a dot matrix of its own (tokens/dot-matrix.css).
  keepDevicePixel();

  /** Who answers here, when a pane says (a project's Caw): its face is the mark. */
  const voice = useVoice();

  /** A transcript may arrive with its timestamp already serialised to a string. */
  const at = $derived(timestamp ? new Date(timestamp) : null);
  const validAt = $derived(at && !Number.isNaN(at.getTime()) ? at : null);
  const clock = $derived.by(() => {
    if (!validAt) {
      return "";
    }
    return shown
      ? formatAgeShort(validAt.getTime())
      : TURN_CLOCK.format(validAt);
  });
</script>

<!-- The speaker line arrives with its row: it moves with the row's own
     entrance and has no motion of its own. -->
<!-- With its mark the line stands on the lead grid's axis (design.css
     `lead-axis`): one line, so the mark centres on the name's capitals,
     and the name, the note and the clock stand on the name's baseline (the
     owner's pins: "it's not even aligned to the agent's name", "the
     agent's name should be centerely aligned to the icon"). Grouped it has no mark, and its clock
     stands on the baseline of the body's first line: a strut in the body's
     size and leading (`--who-lead`, the words' own where a host floats it
     beside rendered prose) sets the line's baseline, and the clock aligns
     to it. -->
<!-- mark-line: the line stands on the lead grid's axis (lead-axis), its mark a lead-mark centred on the name's capitals -->
<h2
  aria-label={actions || end
    ? [name, note, clock].filter(Boolean).join(", ")
    : undefined}
  data-turn-who
  data-grouped={grouped || undefined}
  class={[
    "flex gap-items type-label text-tx-2 mb-items data-grouped:float-end data-grouped:items-baseline data-grouped:justify-end data-grouped:type-meta data-grouped:min-w-ch-9 data-grouped:min-h-who-line-h data-grouped:mb-0 data-grouped:ms-items",
    !grouped && "lead-axis",
  ]}
>
  {#if grouped}
    <span class="sr-only">{name}</span>
    <span
      aria-hidden="true"
      class="w-0 overflow-clip fold-flat type-body leading-who-line"
      data-slot="strut">&#8203;</span
    >
  {:else}
    {#if !you && voice?.face}
      <!-- A pane's own face for its speaker stands bare in the mark's box. -->
      <span
        data-slot="dot"
        aria-hidden="true"
        class="lead-mark size-icon-16 rounded-xs flex-none overflow-visible"
        data-face
        data-box>{@render voice.face(live)}</span
      >
    {:else if !you}
      <!-- The agent's live mark (ui/agent-mark, the live avatars' pick):
           its 5×5 in square LEDs on its tile, idle blinking a square, at
           work playing its own motion; it replaces the solid mark and the
           ring of dots round its corners. Its name is said beside it. -->
      <AgentMark
        agent={speakerAgent(name)}
        data-slot="dot"
        size="dot"
        state={working ? "working" : "idle"}
      />
    {:else}
      <!-- The reader's mark: a person in the agent marks' dot matrix, on
           their tile at its dot size (ui/agent-mark `dot`), lifted, its
           ring and squares in the accent's ink; still, as the reader's
           turns are said, never at work. -->
      <span
        data-u
        data-slot="dot"
        aria-hidden="true"
        class={elevatedVariants({
          look: "tint",
          class: "lead-mark dm-tile dm-tile-dot ink-accent mx-well-x",
        })}
        data-box
      >
        <span class="dm-win dm-you-dot"><span class="dm-strip"></span></span>
      </span>
    {/if}
    <span data-slot="role" class="lead-words type-label text-tx">{name}</span>
  {/if}
  {#if note}
    {#if noteLive}
      <!-- At the note's size, so it centres on the note's words, not the name's. -->
      <span class="lead-mark ms-auto type-meta"><LiveDot /></span>
    {/if}
    <span
      data-slot="note"
      class={["type-meta text-tx-2", !noteLive && "ms-auto"]}>{note}</span
    >
  {/if}
  <!-- The controls name themselves; the heading says who, the note and
       the clock (its label), never the controls' names. -->
  {#if actions}
    <span
      data-slot="who-actions"
      data-after-note={note || undefined}
      class="ms-auto flex flex-none items-center data-after-note:ms-0"
      data-box>{@render actions()}</span
    >
  {/if}
  {#if validAt}
    <time
      data-slot="when"
      data-after-note={note || (actions ? "" : undefined)}
      data-shown={shown || undefined}
      data-part={(grouped && you) || undefined}
      class="ms-auto type-meta text-tx-2 tabular-nums opacity-0 data-shown:opacity-100 data-part:opacity-100 group-hover/turn:opacity-100 group-focus-within/turn:opacity-100 no-hover:opacity-100 coarse:opacity-100 motion-safe:transition-[opacity] motion-safe:duration-(--duration-fast) motion-safe:ease-out data-after-note:ms-0"
      datetime={validAt.toISOString()}>{clock}</time
    >
  {/if}
  {#if end}
    {@render end()}
  {/if}
</h2>
