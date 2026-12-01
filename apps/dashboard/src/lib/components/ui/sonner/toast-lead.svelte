<script lang="ts" module>
  import type { IconTileTone } from "#lib/components/ui/icon-tile/index.js";
  import type { ToastKind } from "#lib/platform/toasts.js";

  /** Each kind's tile tone: the status it says, in the tile's ink. */
  const KIND_TONE: Record<ToastKind, IconTileTone> = {
    success: "success",
    error: "danger",
    warning: "caution",
    info: "live",
  };
</script>

<script lang="ts">
  /**
   * A toast's lead: the kit's icon tile, as a notice and a row lead with
   * it, holding an icon of what the toast is about (the machine that
   * joined, the file a draft was of), its status told by the tile's tone.
   * Given no icon, a status's tile holds that status's glyph (IconTile); a
   * toast that says no status and is given no icon has no lead.
   */
  import type { Component } from "svelte";
  import type { SVGAttributes } from "svelte/elements";
  import { IconTile } from "#lib/components/ui/icon-tile/index.js";

  let {
    kind,
    icon,
  }: {
    /** The status it says; none, the tile's plain lifted look. */
    kind?: ToastKind;
    /** What the toast is about. */
    icon?: Component<SVGAttributes<SVGSVGElement>>;
  } = $props();
</script>

<IconTile {icon} tone={kind ? KIND_TONE[kind] : "default"} />
