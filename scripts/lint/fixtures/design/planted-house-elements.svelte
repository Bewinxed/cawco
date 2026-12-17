<script lang="ts">
  import { BarItem } from "#lib/components/ui/bar-glass/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Kbd } from "#lib/components/ui/kbd/index.js";
</script>

<!-- The house's element rules' planted mistakes (scripts/lint/design/house-elements.mjs), each with the way the kit writes it beside it. -->
<kbd>⌘</kbd>
<Kbd name="⌘" />
<input type="radio" aria-label="One" />
<input type="text" aria-label="Words" />
{#snippet drawn()}
  <button type="button">Search</button>
{/snippet}
<header data-slot="top-bar">
  <Button label="Search" />
  <BarItem label="Search" />
  {@render drawn()}
</header>
<Button label="Search" />
