<script lang="ts">
  /**
   * The Controls face's foot while Tune holds it: the widths a change
   * covers, every change not yet kept on any element (the review of round
   * three: a change on the tile vanished from the face when Retry change
   * was clicked, while the stage still drew it), Reset all and Keep, which
   * keeps them all. Where the keep stands elsewhere (On the drawing hangs
   * it by the element) the foot holds the count and Reset all alone.
   */
  import { Button } from "#lib/components/ui/button/index.js";
  import { IconMonitorLinear, IconReset } from "#lib/icons.js";
  import { widthsCovered } from "./tune";

  let {
    width,
    pending,
    writable,
    kept = null,
    keeps = true,
    onresetall,
    onkeep,
  }: {
    width: number;
    /** Changes not yet kept, on every element. */
    pending: number;
    /** How many of them their scopes can write. */
    writable: number;
    /** What the last Keep wrote, said once it landed. */
    kept?: string | null;
    /** The foot holds Keep; false where the keep stands by the element. */
    keeps?: boolean;
    onresetall: () => void;
    onkeep: () => void;
  } = $props();

  const changesSaid = (count: number) =>
    count === 1 ? "1 change" : `${count} changes`;
</script>

<footer
  class="flex min-w-0 flex-wrap items-center justify-between gap-x-space-3 gap-y-space-2 border-t border-border-hairline pt-space-3"
  data-slot="tune-foot"
>
  <div class="flex min-w-0 flex-col">
    {#if pending > 0}
      <p class="m-0 type-label text-ink-strong num">
        {changesSaid(pending)}
      </p>
    {/if}
    <p
      class="mark-line m-0 flex min-w-0 items-center gap-space-1 type-meta text-ink-muted"
    >
      <IconMonitorLinear class="size-icon-sm flex-none" data-box />
      <span class="num">{widthsCovered(width)}</span>
    </p>
  </div>
  <div class="flex flex-none items-center gap-space-2">
    {#if pending > 0}
      <Button
        icon={IconReset}
        label="Reset all"
        onclick={onresetall}
        size="sm"
        variant="ghost"
      />
    {/if}
    {#if keeps}
      <Button
        disabled={writable === 0}
        label={writable > 1 ? `Keep ${writable}` : "Keep"}
        onclick={onkeep}
        size="sm"
      />
    {/if}
  </div>
  {#if kept}
    <p class="m-0 basis-full type-meta text-ink-muted" role="status">{kept}</p>
  {/if}
</footer>
