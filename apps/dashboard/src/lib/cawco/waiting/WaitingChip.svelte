<script lang="ts">
  import { changingWords } from "@cawco/core/words/changing";
  import { waitingWords } from "@cawco/core/words/waiting";
  /**
   * What the session waits on the person for, as the tray row's chip that
   * opens its list over the row (WaitingCard), and shuts it again: the
   * delegate chips' and the plan ring's own recipe (ui/chip, `tray`), so
   * the row is one height on one line.
   *
   * It wears the needs-you hand and says how many ("3 need you", the
   * fleet's Needs you words). What he answered leaves it, and at none it is
   * gone (DESIGN.md, The Earned Count Rule). Those whose subject is being
   * worked on, and those that only wait, stand after it by the marks their
   * rows wear, each with its figure; with none that needs him the chip is that alone, so what he was
   * asked is always a press away. Where the tray row is narrower than
   * a phone's (its `tray` container: a phone, Caw's panel) the words fold
   * away and the glyph and the figure stand, so a folded question's bar
   * beside it keeps the room to say what it asks; the aria-label says it
   * whole.
   */
  import { chipVariants } from "#lib/components/ui/chip/index.js";
  import { IconNeedsYou } from "#lib/icons.js";
  import type { WaitingRow } from "./rows";
  import WorkMark from "./WorkMark.svelte";

  let {
    rows,
    shown,
    onopen,
  }: {
    rows: WaitingRow[];
    /** The list stands open over the row. */
    shown: boolean;
    onopen: () => void;
  } = $props();

  /** The rest, by their state. */
  const off = $derived(
    (["working", "waiting"] as const).flatMap((state) => {
      const n = rows.filter((row) => row.workedOn?.state === state).length;
      return n > 0 ? [{ n, state }] : [];
    })
  );
  const waiting = $derived(rows.filter((row) => !row.workedOn).length);
</script>

{#if rows.length > 0}
  <button
    data-slot="waiting-chip"
    aria-label={[
      waiting > 0 ? waitingWords.triggerLabel(waiting) : "",
      ...off.map(({ n, state }) => `${n} ${changingWords.countWord(state)}`),
    ]
      .filter(Boolean)
      .join(", ")}
    aria-pressed={shown}
    class={chipVariants({
      variant: "tray",
      class: "text-tx",
    })}
    data-tray-chip
    onclick={onopen}
    type="button"
  >
    {#if waiting > 0}
      <IconNeedsYou aria-hidden="true" class="text-needs" />
      <span aria-hidden="true" class="num whitespace-nowrap"
        >{waiting}<span class="@max-phone/tray:hidden"
          >{` ${waitingWords.needYouWord(waiting)}`}</span
        ></span
      >
    {/if}
    {#each off as { n, state } (state)}
      <WorkMark {state} />
      <span aria-hidden="true" class="num whitespace-nowrap"
        >{n}<span class="@max-phone/tray:hidden"
          >{` ${changingWords.countWord(state)}`}</span
        ></span
      >
    {/each}
  </button>
{/if}
