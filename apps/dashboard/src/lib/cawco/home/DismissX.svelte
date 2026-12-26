<script lang="ts">
  /**
   * The ✕ of a row in Caw's panel, in its first line's trailing cell: a
   * notice's (NoticeRow), and a Needs you row's that the person may put away
   * (NeedsCard). It always shows, to a mouse as to a finger; under the
   * pointer it takes the kit's hover fill and strong ink, and a finger gets a
   * 44px area (`hitbox`). The row keeps its room clear.
   */
  import { Button } from "#lib/components/ui/button/index.js";
  import { IconClose } from "#lib/icons.js";

  let { label, ondismiss }: { label: string; ondismiss: () => void } = $props();
</script>

<!-- As tall as the line, its middle the line's. -->
<span
  data-slot="end"
  class="absolute end-inside top-items flex group-data-nested:top-inside"
>
  <Button
    data-slot="x"
    aria-label={label}
    onclick={ondismiss}
    ring="inset"
    size="icon-xs"
    tone="quiet"
    variant="ghost"
  >
    <IconClose aria-hidden="true" />
  </Button>
</span>
