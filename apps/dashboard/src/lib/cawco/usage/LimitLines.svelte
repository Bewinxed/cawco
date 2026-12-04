<script lang="ts">
  /**
   * The limits as one line per account (UsageMeter `lines`), on the
   * sidebar rows' grid and type: each account's dial (Rings) in the mark's
   * 16px column, its name in the body face where a row's title starts, and
   * at the line's end, where a row's age stands, the share used of the
   * window that binds it in the muted ink, its figures one column down the
   * lines, in the fail ink at its limit. The time to that
   * window's reset (at its limit, to when it is back) stands before the
   * share once the lines are a small container wide (`@xs`); narrower, the
   * name keeps the room and the reset is the breakdown's to say.
   */
  import { IconRefresh } from "#lib/icons.js";
  import Rings from "./Rings.svelte";
  import { fmt, type RingAccount } from "./rings";

  let {
    lines,
    now,
  }: {
    /** Each account's ring and the name it is shown by, in carrying order. */
    lines: { name: string; ring: RingAccount }[];
    /** The minute clock the reset times count down by. */
    now: number;
  } = $props();

  /** The share used of the window that binds an account, in whole percent. */
  const usedOf = (ring: RingAccount): number =>
    ring.state === "limit" ? 100 : Math.round(100 - (ring.binds?.left ?? 100));
  /** How long until that window resets; at its limit, until it is back. */
  const resetOf = (ring: RingAccount): string | null => {
    const at =
      ring.state === "limit" ? ring.backAt : (ring.binds?.resetsAt ?? null);
    return at === null ? null : fmt(Math.max(0, at - now));
  };
</script>

<span
  data-slot="lines"
  class="@container/rows rows-grid w-full gap-x-space-2 gap-y-0"
  style:--row-cols="var(--spacing-space-4) minmax(0, 1fr) auto"
>
  {#each lines as line, i (line.ring.id)}
    {@const reset = resetOf(line.ring)}
    <span
      class="row-cells min-h-row-compact"
      data-account={line.ring.id}
      data-bones-row
    >
      <span class="col-start-1 grid place-items-center"
        ><Rings index={i} reveal ring={line.ring} size={16} /></span
      >
      <span class="col-start-2 min-w-0 truncate type-body">{line.name}</span>
      <span
        class="col-start-3 mark-line flex items-center justify-self-end gap-space-3 num type-meta text-tx-2"
      >
        {#if reset}
          <span
            class="hidden items-center gap-space-1 text-tx-2 @xs/rows:inline-flex"
            ><IconRefresh
              aria-hidden="true"
              class="size-icon-sm"
            />{reset}</span
          >
        {/if}
        <span
          class="data-limit:text-danger"
          data-limit={line.ring.state === "limit" || undefined}
          >{usedOf(line.ring)}%</span
        >
      </span>
    </span>
  {/each}
</span>
