<script lang="ts">
  /**
   * A tray's surface: on a desk a dialog, on a phone the drawer's bottom
   * sheet, full-bleed (ui/elevated's `dialog` and `sheet`). The body's props
   * are TrayBody's.
   */
  import type { ComponentProps } from "svelte";
  import { Elevated } from "#lib/components/ui/elevated/index.js";
  import TrayBody from "./TrayBody.svelte";

  let { form, ...body }: ComponentProps<typeof TrayBody> = $props();
</script>

<Elevated
  class="min-w-0"
  data-slot="surface"
  flush
  look={form === "desk" ? "dialog" : "sheet"}
>
  <TrayBody {form} {...body} />
</Elevated>
