<script lang="ts">
  /**
   * A member's face, one shape for every face: the identity mark's rounded
   * square at 0.28 of its side. Caw's flock wears a pose of his, framed in
   * that square on the neutral label; an added agent the agent glyph on its
   * mark; a person initials on theirs; You the person glyph on the neutral
   * label. A face always takes a label: its holder's hue, or the neutral.
   */
  import type { Member } from "@cawco/core/decides";
  import type { Snippet } from "svelte";
  import { IconToolGeneric, IconUser } from "#lib/icons.js";
  import CawPortrait from "../home/CawPortrait.svelte";
  import { markColour, markOfNumber } from "../mark";

  let {
    member,
    size,
  }: {
    member: Member;
    size: 18 | 24 | 28 | 48 | 56;
  } = $props();

  /** The first letters of the name's first two words. */
  const initials = $derived.by(() => {
    const [first = "", second = ""] = member.name.split(" ");
    return ((first[0] ?? "") + (second[0] ?? "")).toUpperCase();
  });
</script>

{#snippet tile(inner: Snippet)}
  <span
    aria-hidden="true"
    class={[
      "grid flex-none place-items-center overflow-hidden fold-flat rounded-(--corner) size-(--side)",
      member.hue === null
        ? "bg-label-neutral text-tx-2"
        : "bg-(--face) text-ground-here",
    ]}
    style:--corner="{size * 0.28}px"
    style:--side="{size}px"
    style:--face={member.hue === null
      ? undefined
      : markColour(markOfNumber(member.hue))}
  >
    {@render inner()}
  </span>
{/snippet}
{#snippet words()}
  <span class={size > 28 ? "type-title" : "type-label"}>{initials}</span>
{/snippet}
{#snippet agent()}
  <IconToolGeneric class={size > 28 ? "size-icon-24" : "size-icon-16"} />
{/snippet}
{#snippet person()}
  <IconUser class={size > 28 ? "size-icon-24" : "size-icon-16"} />
{/snippet}

{#snippet portrait()}
  {#if member.pose}
    <CawPortrait pose={member.pose} {size} />
  {/if}
{/snippet}

{#if member.pose}
  {@render tile(portrait)}
{:else if member.type === "person" || member.type === "channel"}
  {@render tile(words)}
{:else if member.type === "agent"}
  {@render tile(agent)}
{:else}
  {@render tile(person)}
{/if}
