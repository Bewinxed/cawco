<script lang="ts">
  /**
   * Who keeps the sign-in a person makes in an agent's browser: the asking
   * agent alone, whoever shares its browser (its project, or the other chats
   * with no project on its machine), or every project. Three worded segments,
   * and under them what the picked one's name leaves out.
   */
  import type { BrowserSharers, SignInShare } from "@cawco/core/browser";
  import { signInShareWords } from "@cawco/core/words/asks";
  import Choice from "../config/Choice.svelte";

  let {
    value,
    onchange,
    suggested,
    sharers,
    machine,
    disabled = false,
  }: {
    value: SignInShare;
    onchange: (value: SignInShare) => void;
    /** What the agent asked for, and why. */
    suggested: { share: SignInShare; why?: string };
    /** Who shares the agent's browser. */
    sharers: BrowserSharers;
    /** The machine the agent runs on, by its name. */
    machine: string;
    disabled?: boolean;
  } = $props();

  const id = $props.id();
  const SHARES: readonly SignInShare[] = ["agent", "project", "everyone"];
  /** What the pick's name leaves out, and why the agent suggested it. */
  const said = $derived(
    [
      signInShareWords.means(value, sharers, machine),
      suggested.why && suggested.share === value
        ? signInShareWords.suggested(suggested.why)
        : null,
    ]
      .filter(Boolean)
      .join(" ")
  );
</script>

<div class="flex flex-col gap-items" data-slot="sign-in-share">
  <span aria-hidden="true" class="type-label text-tx"
    >{signInShareWords.label}</span
  >
  <Choice
    describedby={said ? `${id}-means` : undefined}
    label={signInShareWords.label}
    {onchange}
    options={SHARES.map((share) => ({
      disabled,
      label: signInShareWords.name(share, sharers),
      value: share,
    }))}
    {value}
  />
  {#if said}
    <p
      id="{id}-means"
      class="m-0 type-body text-pretty wrap-anywhere text-tx-2"
      aria-live="polite"
    >
      {said}
    </p>
  {/if}
</div>
