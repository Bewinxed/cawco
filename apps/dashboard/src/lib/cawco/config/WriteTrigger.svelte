<script lang="ts">
  /**
   * A config section's button that opens its write popover (Fetch skill,
   * Link marketplace, New document): disabled, saying why as its title,
   * while the hub cannot take a write (`down`).
   */
  import type { Component } from "svelte";
  import type { SVGAttributes } from "svelte/elements";
  import {
    Button,
    type ButtonSize,
    type ButtonVariant,
    type PrimaryClaim,
  } from "#lib/components/ui/button/index.js";
  import * as Popover from "#lib/components/ui/popover/index.js";

  let {
    down,
    label,
    icon: Glyph,
    size,
    primary,
    variant,
  }: {
    down: string | null;
    label: string;
    icon: Component<SVGAttributes<SVGSVGElement>>;
    size?: ButtonSize;
    variant?: ButtonVariant;
    /** Its section's claim on the primary, where it is the section's prominent action. */
    primary?: PrimaryClaim;
  } = $props();
</script>

<Popover.Trigger disabled={down !== null}>
  {#snippet child({ props })}
    <Button
      {...props}
      disabled={down !== null}
      {primary}
      {size}
      title={down ?? undefined}
      {variant}
    >
      <Glyph />
      <span>{label}</span>
    </Button>
  {/snippet}
</Popover.Trigger>
