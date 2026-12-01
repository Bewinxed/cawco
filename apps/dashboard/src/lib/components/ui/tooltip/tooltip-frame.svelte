<script lang="ts">
  /**
   * The kit's Tooltip in a frame of its own (its states file's): open over
   * the kit Button it names, drawn in place (the portal off) in a box with
   * room for it (`contain: layout`: its fixed layer stands in the frame and takes its side by the frame's room, not the page's),
   * its words and the keys that do the same, on the side it
   * opens to, centred on its trigger or aligned to its start (its arrow
   * then slid off its centre, onto the trigger's).
   */
  import { Button } from "#lib/components/ui/button/index.js";
  import { KbdGroup } from "#lib/components/ui/kbd/index.js";
  import { IconSessionAdd } from "#lib/icons.js";
  import * as Tooltip from "./index.js";

  let {
    label,
    keys,
    room,
    side = "top",
    align = "center",
  }: {
    /** What it says. */
    label: string;
    /** The keys that do the same, as they are drawn. */
    keys?: string;
    /** The room round the trigger, px, that the tooltip stands in. */
    room: number;
    /** The side of its trigger it opens on. */
    side?: "top" | "bottom" | "left" | "right";
    /** Where along that side it stands. */
    align?: "start" | "center" | "end";
  } = $props();

  /**
   * Opened once its trigger stands, as a resting pointer opens it: open
   * from the first frame, it was placed before its trigger was there to
   * place it against, and stood at the frame's corner. The frame holds a
   * provider of its own, so its tooltip stands open beside another frame's
   * (the app's one provider keeps one open at a time).
   */
  let rested = $state(false);
  $effect(() => {
    const frame = requestAnimationFrame(() => {
      rested = true;
    });
    return () => cancelAnimationFrame(frame);
  });
  /**
   * It stands open while the frame does: a close bits-ui asks for (the page
   * scrolling under its trigger, the pointer leaving) is not taken, so the
   * tooltip is never let go and drawn again as its frame scrolls.
   */
  const open = () => rested;
  const kept = () => undefined;
</script>

<div
  class={[
    "relative flex w-sm max-w-full contain-layout",
    side === "top" && "justify-center pt-(--frame-room)",
    side === "bottom" && "justify-center pb-(--frame-room)",
    side === "left" && "justify-end py-space-2",
    side === "right" && "justify-start py-space-2",
    align === "start" && "justify-start ps-space-6",
  ]}
  style:--frame-room={`${room}px`}
>
  <Tooltip.TooltipProvider>
    <Tooltip.Root bind:open={open, kept}>
      <Tooltip.Trigger>
        {#snippet child({ props })}
          <Button
            {...props}
            aria-label={label}
            icon={IconSessionAdd}
            size="icon-sm"
            variant="ghost"
          />
        {/snippet}
      </Tooltip.Trigger>
      <Tooltip.Content
        {align}
        forceMount
        portalProps={{ disabled: true }}
        {side}
      >
        <span>{label}</span>
        {#if keys}
          <KbdGroup {keys} />
        {/if}
      </Tooltip.Content>
    </Tooltip.Root>
  </Tooltip.TooltipProvider>
</div>
