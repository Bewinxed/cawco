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

  // What the hub kept wins over the draft, so a reload draws the rename.
  let editing = false;
  $effect(() => {
    const kept = picks.now.name?.value;
    if (!editing) {
      setupName.now = typeof kept === "string" && kept ? kept : drafted;
    }
  });
  let before = "";
</script>

<Input
  aria-label={words.name}
  class="-mx-space-1 min-w-0 grow"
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
  oninput={(event) => renameTo(event.currentTarget.value)}
  onkeydown={(event) => {
    if (event.key === "Enter") {
      event.currentTarget.blur();
    } else if (event.key === "Escape") {
      renameTo(before);
      event.currentTarget.value = before;
      event.currentTarget.blur();
    }
  }}
  value={setupName.now}
/>
