<script lang="ts">
  /**
   * The kit's Button running a flow of its own (its states file's), to be
   * pressed: its work is mock work on a timer, so each press plays the flow
   * through as the product does.
   *
   * - `succeeds`: a press runs the work; the slot spins, then draws a check.
   * - `fails`: a press runs the work; the slot spins, then draws a cross.
   * - `confirms`: a first press arms it (its words turn, a line runs out
   *   along its rim); a second press in time runs the work.
   * - `icon`: a toggle whose icon shows it is on (a pin while pinned): each
   *   press turns it on or off, the icon arriving or leaving; the button
   *   holds its width (`holdsIcon`).
   */
  import type { Component } from "svelte";
  import type { SVGAttributes } from "svelte/elements";
  import type { GlyphSide } from "#lib/components/ui/glyph-swap/index.js";
  import type { ButtonVariant } from "./button.svelte";
  import Button from "./button.svelte";
  import type { PrimaryClaim } from "./primary-claim.js";

  let {
    flow,
    label,
    pendingLabel,
    confirm,
    doneLabel,
    failedLabel,
    icon,
    iconFrom,
    variant,
    primary,
    work = 1400,
  }: {
    flow: "succeeds" | "fails" | "confirms" | "icon";
    label: string;
    pendingLabel?: string;
    confirm?: string;
    doneLabel?: string;
    failedLabel?: string;
    icon?: Component<SVGAttributes<SVGSVGElement>>;
    iconFrom?: GlyphSide;
    variant?: ButtonVariant;
    /** Its surface's claim on the primary. */
    primary?: PrimaryClaim;
    /** How long the mock work runs, ms. */
    work?: number;
  } = $props();

  let pending = $state(false);
  let failed = $state(false);
  let iconOn = $state(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => () => clearTimeout(timer));

  const run = () => {
    if (flow === "icon") {
      iconOn = !iconOn;
      return;
    }
    failed = false;
    pending = true;
    timer = setTimeout(() => {
      failed = flow === "fails";
      pending = false;
    }, work);
  };
</script>

<Button
  aria-pressed={flow === "icon" ? iconOn : undefined}
  {confirm}
  {doneLabel}
  {failed}
  {failedLabel}
  holdsIcon={flow === "icon"}
  icon={flow === "icon" && !iconOn ? undefined : icon}
  {iconFrom}
  {label}
  onclick={run}
  {pending}
  {pendingLabel}
  {primary}
  {variant}
/>
