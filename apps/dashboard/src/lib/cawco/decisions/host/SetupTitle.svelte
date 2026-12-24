<!--
  A setup page's title: the project's name, renamed where it stands, as a
  document's title is (the project head's name, `ProjectHead.svelte`): the
  kit Input in its heading look, in the title role its heading gives it; a
  pointer over it tints it, focus puts the caret in it (DESIGN.md, The Caret Rule),
  Enter or a press away keeps it, Escape puts back what it said. Its field
  is named "Project name" for a screen reader.
-->
<script lang="ts">
  import { setupPageWords as words } from "@cawco/core/words/onboarding";
  import { Input } from "#lib/components/ui/input/index.js";
  import { picks } from "./page.svelte.js";
  import { renameTo, setupName } from "./setup-name.svelte.js";

  let { drafted }: { drafted: string } = $props();

  /** What the hub kept wins over the draft, so a reload draws the rename. */
  const kept = (): string => {
    const name = picks.now.name?.value;
    return typeof name === "string" && name ? name : drafted;
  };
  let editing = false;
  $effect(() => {
    const now = kept();
    if (!editing) {
      setupName.now = now;
    }
  });
  let before = "";
</script>

<Input
  aria-label={words.name}
  class="-mx-inside min-w-0 grow"
  data-cawco-keeps="name"
  data-slot="setup-name"
  look="heading"
  onblur={() => {
    editing = false;
  }}
  onfocus={() => {
    editing = true;
    before = setupName.now;
  }}
  oninput={(event) => renameTo(event.currentTarget.value, kept)}
  onkeydown={(event) => {
    if (event.key === "Enter") {
      event.currentTarget.blur();
    } else if (event.key === "Escape") {
      renameTo(before, kept);
      event.currentTarget.value = before;
      event.currentTarget.blur();
    }
  }}
  value={setupName.now}
/>
