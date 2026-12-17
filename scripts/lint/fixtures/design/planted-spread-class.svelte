<script lang="ts">
  import { Popover } from "bits-ui";
  import { own } from "#lib/components/ui/floating-presence.js";
</script>

<Popover.Content class="rounded-md" style="--gap: 0px">
  {#snippet child({ props })}
    <div {...own(props)} class="isolate" style="--row: 1px"></div>
    <div {...props} class={["isolate", props.class]} style:--row="1px"></div>
    <div class="isolate" {...props}></div>
  {/snippet}
</Popover.Content>
<Popover.Trigger>
  {#snippet child({ props })}
    <button {...props} class="isolate" type="button"></button>
  {/snippet}
</Popover.Trigger>
