<script lang="ts">
  /**
   * The kit's Tooltip open on every side and slid off its centre, in a light
   * pane and a dark pane, each frame the states file's own (tooltip-frame):
   * where its bubble's arrow join is read at any zoom, in any browser, with
   * no stage between.
   */
  import TooltipFrame from "#lib/components/ui/tooltip/tooltip-frame.svelte";

  /** The frame opened above its trigger stands last, at the window's foot, so the side with more room is the one above it. */
  const FRAMES = [
    {
      name: "off-centre",
      side: "bottom",
      align: "start",
      label: "Move this session to another machine",
      keys: undefined,
    },
    {
      name: "left",
      side: "left",
      align: "center",
      label: "New session",
      keys: "⇧⌘N",
    },
    {
      name: "right",
      side: "right",
      align: "center",
      label: "New session",
      keys: "⇧⌘N",
    },
    {
      name: "bottom",
      side: "bottom",
      align: "center",
      label: "New session",
      keys: "⇧⌘N",
    },
    {
      name: "top",
      side: "top",
      align: "center",
      label: "New session",
      keys: "⇧⌘N",
    },
  ] as const;
</script>

<div class="grid grid-cols-2">
  {#each ["light", "dark"] as scheme (scheme)}
    <div
      class={[
        "flex flex-col gap-space-8 bg-bg px-space-8 pt-space-8 pb-space-2 text-tx",
        scheme === "dark" ? "scheme-dark" : "scheme-light",
      ]}
      data-scheme={scheme}
    >
      {#each FRAMES as one (one.name)}
        <div data-probe="{scheme}-{one.name}">
          <TooltipFrame
            align={one.align}
            keys={one.keys}
            label={one.label}
            room={64}
            side={one.side}
          />
        </div>
      {/each}
    </div>
  {/each}
</div>
