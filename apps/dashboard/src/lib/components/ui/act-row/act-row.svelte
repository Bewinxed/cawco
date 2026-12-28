<script lang="ts" module>
  import type { ButtonProps } from "#lib/components/ui/button/index.js";

  /** One answer: its words, its press and how its work stands. Its look is the pair's. */
  export type Act = Pick<
    ButtonProps,
    | "aria-describedby"
    | "aria-label"
    | "disabled"
    | "failed"
    | "icon"
    | "onclick"
    | "onkeydown"
    | "pending"
    | "pendingGlyph"
    | "pendingLabel"
  > & { label: string; [key: `data-${string}`]: unknown };
</script>

<script lang="ts">
  /**
   * The two answers to an ask (Approve and Deny, Connect and Not now), drawn
   * here and nowhere else, as Apple's Human Interface Guidelines hold two
   * buttons that form one set:
   * - They are one size, as wide as the widest wording either takes, and
   *   told apart by style (developer.apple.com/design/human-interface-guidelines/buttons,
   *   Style).
   * - The answer most people give (`likely`) is the prominent button, on the
   *   row's trailing side, the `other` plain directly before it; where the
   *   row has no room for both, `likely` stands on top
   *   (developer.apple.com/design/human-interface-guidelines/alerts, Buttons).
   * - Neither is prominent (`led={false}`) where the likely answer destroys
   *   something (Buttons, Role), or where the ask must be read before it is
   *   answered (Alerts, Buttons).
   * - Each takes a press over 44×44 on every pointer; stacked, they stand
   *   far enough apart that the two areas never meet.
   * An ask is a surface of its own, so the pair claims its primary itself.
   * An ask with one answer for now draws that one in the pair's place and
   * style.
   */
  import {
    Button,
    type ButtonSize,
    claimPrimary,
  } from "#lib/components/ui/button/index.js";

  let {
    likely,
    other,
    led = true,
    size = "sm",
  }: {
    /** The answer most people give: it lets the work go on. */
    likely?: Act | undefined;
    /** The other answer. */
    other?: Act | undefined;
    /** Whether `likely` is prominent: not where it destroys something or must be read first. */
    led?: boolean;
    /** Both buttons' size, the one its surface's controls stand at. */
    size?: ButtonSize;
  } = $props();

  const primary = claimPrimary();
  const acts = $derived([likely, other].filter((act) => act !== undefined));
  /** Every wording either takes: both are as wide as the widest. */
  const words = $derived(
    acts.flatMap((act) => [act.label, act.pendingLabel ?? act.label])
  );
  /** Room for a glyph in both where either draws one, so they stay one size. */
  const holdsIcon = $derived(
    acts.some((act) => act.icon !== undefined || act.pendingLabel !== undefined)
  );
</script>

<div
  class="flex min-w-0 flex-wrap-reverse justify-end gap-x-items gap-y-groups"
  data-slot="acts"
>
  {#if other}
    <Button {...other} hit="always" {holdsIcon} {size} {words} />
  {/if}
  {#if likely}
    <Button
      {...likely}
      hit="always"
      {holdsIcon}
      primary={led ? primary : undefined}
      {size}
      {words}
    />
  {/if}
</div>
