<script lang="ts">
  import { Button } from "#lib/components/ui/button/index.js";
  import { UseClipboard } from "#lib/hooks/use-clipboard.svelte.js";
  import { IconCheck, IconClose, IconCopyLinear } from "#lib/icons.js";
  import type { CopyButtonProps } from "./types";

  let {
    ref = $bindable(null),
    text,
    icon,
    variant = "ghost",
    size: sizeProp = "icon",
    onCopy,
    class: className,
    tabindex = 0,
    children,
    ...rest
  }: CopyButtonProps = $props();

  // this way if the user passes text then the button will be the default size
  const size = $derived(sizeProp === "icon" && children ? "default" : sizeProp);

  const clipboard = new UseClipboard();

  const label = $derived.by(() => {
    if (clipboard.status === "success") {
      return "Copied";
    }
    if (clipboard.status === "failure") {
      return "Failed to copy";
    }
    return "Copy";
  });
</script>

<!-- Its glyph and words stand as the kit Button's do: the mark box's gap
     between them, the same room a Button given `icon` and `label` keeps. -->
<Button
  {...rest}
  class={className}
  name="copy"
  onclick={async () => {
    const status = await clipboard.copy(text);

    onCopy?.(status);
  }}
  {size}
  {tabindex}
  type="button"
  {variant}
  bind:ref
>
  <!-- The icon cross-fades to the result over --duration-fast, holds it for
       --duration-loop (the clipboard hook), then fades back. -->
  <span class="icon-swap" style="--icon-swap-dur: var(--duration-fast)">
    <span data-active={clipboard.status === "success"}
      ><IconCheck tabindex={-1} /></span
    >
    <span data-active={clipboard.status === "failure"}
      ><IconClose tabindex={-1} /></span
    >
    <span data-active={clipboard.status === undefined}>
      {#if icon}
        {@render icon()}
      {:else}
        <IconCopyLinear tabindex={-1} />
      {/if}
    </span>
  </span>
  <span class="sr-only">{label}</span>
  {@render children?.()}
</Button>
