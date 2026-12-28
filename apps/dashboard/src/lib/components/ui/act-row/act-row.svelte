<script lang="ts" module>
  import type { ButtonProps } from "#lib/components/ui/button/index.js";

  /** One answer: its words, its press and how its work stands. Its look is the pair's. */
  export type Act = Pick<
    ButtonProps,
    | "aria-describedby"
    | "aria-label"
    | "arrivals"
    | "disabled"
    | "failed"
    | "form"
    | "icon"
    | "inert"
    | "onclick"
    | "onkeydown"
    | "pending"
    | "pendingGlyph"
    | "progress"
    | "title"
    | "type"
  > & {
    label: string;
    /** The other wordings its label takes in place ("Saved"): the pair is as wide as the widest from the start. */
    words?: readonly string[];
    /** What a screen reader is told while its work runs ("Approving…"). */
    pendingLabel?: string | undefined;
    [key: `data-${string}`]: unknown;
  };
</script>

<script lang="ts">
  /**
   * The two answers to an ask (Approve and Deny, Connect and Not now), and
   * the act and the way back that end a confirmation or a form (Remove and
   * Cancel, Save and Cancel), drawn here and nowhere else, as Apple's Human Interface Guidelines hold two
   * buttons that form one set:
   * - They are one size, as wide as the widest of their words, and told apart
   *   by style (developer.apple.com/design/human-interface-guidelines/buttons,
   *   Style).
   * - The answer most people give (`likely`) is the prominent button, on the
   *   row's trailing side, the `other` plain directly before it; where the
   *   row has no room for both, `likely` stands on top
   *   (developer.apple.com/design/human-interface-guidelines/alerts, Buttons).
   * - Neither is prominent where the likely answer destroys something, which
   *   wears the kit's destructive look (`tone="destructive"`; Buttons, Role),
   *   or where the ask must be read before it is answered (`tone="plain"`;
   *   Alerts, Buttons). A grant wider than what was asked wears the kit's
   *   grant (`tone="grant"`).
   * - Cancel is always the `other`: on the leading side, or under the act
   *   (Alerts, Buttons).
   * - Each takes a press over 44×44 on every pointer; stacked, they stand
   *   far enough apart that the two areas never meet.
   * - While an answer is on its way the spinner takes its glyph's place, or
   *   its words' where it has none, and its words stay as they were, so the
   *   pair is no wider at rest than its words and never changes size.
   * What asks is a surface of its own, so the pair claims its primary itself.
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
    tone = "prominent",
    size = "sm",
  }: {
    /** The answer most people give: it lets the work go on. */
    likely?: Act | undefined;
    /** The other answer. */
    other?: Act | undefined;
    /** How `likely` is told apart from `other`, which is always plain. */
    tone?: "destructive" | "grant" | "plain" | "prominent";
    /** Both buttons' size, the one its surface's controls stand at. */
    size?: Extract<ButtonSize, "default" | "lg" | "sm">;
  } = $props();

  const primary = claimPrimary();
  const acts = $derived([likely, other].filter((act) => act !== undefined));
  /** Every wording either is drawn in: each button is as wide as the widest. */
  const words = $derived(
    acts.flatMap((act) => [act.label, ...(act.words ?? [])])
  );
  /** Room for a glyph in both where either has one, so they stay one size. */
  const holdsIcon = $derived(acts.some((act) => act.icon !== undefined));

  /** An act as its button takes it: its work's words are its name while it runs, never drawn. */
  const drawn = ({ pendingLabel, ...act }: Act) =>
    act.pending && pendingLabel ? { ...act, "aria-label": pendingLabel } : act;
</script>

<div
  class="flex min-w-0 flex-wrap-reverse justify-end gap-x-items gap-y-groups"
  data-slot="acts"
>
  {#if other}
    <!-- One nothing can call back any more (`inert`) fades where it stands,
         holding its room. -->
    <span
      class="inline-flex transition-[opacity] duration-(--duration-fast) ease-out inert:opacity-0"
      inert={other.inert}
    >
      <Button {...drawn(other)} hit="always" {holdsIcon} {size} {words} />
    </span>
  {/if}
  {#if likely}
    <Button
      {...drawn(likely)}
      hit="always"
      {holdsIcon}
      primary={tone === "prominent" ? primary : undefined}
      {size}
      variant={tone === "destructive" || tone === "grant" ? tone : "neutral"}
      {words}
    />
  {/if}
</div>
