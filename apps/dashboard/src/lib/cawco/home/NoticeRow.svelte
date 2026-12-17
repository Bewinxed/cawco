<script lang="ts">
  /**
   * One notice as a row of Caw's panel (NeedsCaw): its leading mark in the
   * panel's one lead column, what it says in its one text column, and its ✕
   * in the first line's trailing cell, where lists put a row's dismiss
   * (Windows, Slack, Linear, GitHub). Only that cell is the ✕'s: every line
   * under the first, a footer's buttons too, runs to the row's trailing
   * edge, the panel's one trailing edge. The first line keeps the ✕'s room
   * clear (`pe-x-room`, which each caller's first line pads by).
   *
   * The ✕ is the one way it leaves: acknowledging is global
   * (`notices.acknowledge`), so there is no swipe and no light dismiss of a
   * single notice. It always shows, to a mouse as to a finger, so leaving is
   * never something to find; under the pointer it takes the kit's hover
   * fill and strong ink. A finger gets a 44px area (`hitbox`).
   *
   * `nested`: an entry of a group of notices (MovedLogins), the same columns
   * with less air above and below.
   */
  import type { Snippet } from "svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { IconClose } from "#lib/icons.js";

  let {
    label,
    dismissLabel,
    ondismiss,
    nested = false,
    lead,
    children,
  }: {
    label: string;
    dismissLabel: string;
    ondismiss: () => void;
    nested?: boolean;
    lead: Snippet;
    children: Snippet;
  } = $props();
</script>

<!-- An entry of
     a group (`nested`): the same columns, less air between entries. The ✕
     stands a notch from the row's trailing edge, where a row's fill ends,
     its ring inside it (`focus-inset`), clear of the list's clip. -->
<article
  data-slot="notice"
  aria-label={label}
  class="group relative grid min-h-control-lg grid-cols-(--columns) items-box-start gap-x-items px-inset py-items data-nested:min-h-0 data-nested:py-inside"
  data-flip="box"
  data-nested={nested || undefined}
  style:--columns="var(--spacing-row-compact) minmax(0, 1fr)"
>
  <span data-slot="lead" class="grid size-row-compact place-items-center"
    >{@render lead()}</span
  >
  <!-- The first line keeps the ✕'s room clear (`pe-x-room`), its words an
       item's room short of the ✕'s box. -->
  <div data-slot="body" class="flex min-w-0 flex-col gap-inside">
    {@render children()}
  </div>
  <!-- The first line's trailing cell: as tall as the line, its middle the
       line's. -->
  <span
    data-slot="end"
    class="absolute end-inside top-items flex group-data-nested:top-inside"
  >
    <Button
      data-slot="x"
      aria-label={dismissLabel}
      onclick={ondismiss}
      ring="inset"
      size="icon-xs"
      tone="quiet"
      variant="ghost"
    >
      <IconClose aria-hidden="true" />
    </Button>
  </span>
</article>
