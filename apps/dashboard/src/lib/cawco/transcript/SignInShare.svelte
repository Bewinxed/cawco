<script lang="ts">
  /**
   * Who keeps the sign-in a person makes in an agent's browser: the asking
   * agent alone, its project, or every project. Three worded segments,
   * and under them what the picked one means, or why the agent suggests it.
   */
  import type { SignInShare } from "@cawco/core/act-asks";
  import { signInShareWords } from "@cawco/core/words/asks";
  import * as ToggleGroup from "#lib/components/ui/toggle-group/index.js";

  let {
    value,
    onchange,
    suggested,
    disabled = false,
  }: {
    value: SignInShare;
    onchange: (value: SignInShare) => void;
    /** What the agent asked for, and why. */
    suggested: { share: SignInShare; why?: string };
    disabled?: boolean;
  } = $props();

  const id = $props.id();
  const SHARES: readonly SignInShare[] = ["agent", "project", "everyone"];
</script>

<div class="flex flex-col gap-items" data-slot="sign-in-share">
  <span id="{id}-label" class="type-label text-tx"
    >{signInShareWords.label}</span
  >
  <ToggleGroup.Root
    class="self-start"
    aria-describedby="{id}-means"
    aria-labelledby="{id}-label"
    {disabled}
    type="single"
    bind:value={
      () => value,
      (next) => {
        const share = SHARES.find((one) => one === next);
        if (share) {
          onchange(share);
        }
      }
    }
  >
    {#each SHARES as share (share)}
      <ToggleGroup.Item value={share}
        >{signInShareWords.name[share]}</ToggleGroup.Item
      >
    {/each}
  </ToggleGroup.Root>
  <p
    id="{id}-means"
    class="m-0 type-body text-pretty wrap-anywhere text-tx-2"
    aria-live="polite"
  >
    {signInShareWords.means[value]}
    {#if suggested.why && suggested.share === value}
      {signInShareWords.suggested(suggested.why)}
    {/if}
  </p>
</div>
