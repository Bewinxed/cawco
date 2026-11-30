<script lang="ts">
  import { IconAlertBold as Exclamation } from "@cawco/icons";
  /**
   * The info status's bare mark (ui/icon-tile/status.ts): Solar ships info
   * only inside a circle or a square, so this is its bare exclamation mark
   * (the solid bold cut, the warning status's glyph) turned over, at the
   * same weight as the bare check, close and exclamation it stands beside.
   */
  import type { SVGAttributes } from "svelte/elements";
  import { cn } from "#lib/utils.js";

  let { class: className, ...rest }: SVGAttributes<SVGSVGElement> = $props();
</script>

<Exclamation class={cn("rotate-180", className)} {...rest} />
