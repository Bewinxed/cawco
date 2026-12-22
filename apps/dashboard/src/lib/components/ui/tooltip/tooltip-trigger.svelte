<script generics="T = never" lang="ts">
  import { Tooltip as TooltipPrimitive } from "bits-ui";
  import { triggerAnchor } from "#lib/components/ui/trigger-anchor.js";

  let {
    ref = $bindable(null),
    style,
    ...restProps
  }: TooltipPrimitive.TriggerProps<T> = $props();

  const uid = $props.id();
</script>

<TooltipPrimitive.Trigger
  data-slot="tooltip-trigger"
  {...triggerAnchor(uid, style)}
  bind:ref
  {...restProps}
/>
