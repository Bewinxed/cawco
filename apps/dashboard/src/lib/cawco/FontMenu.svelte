<script lang="ts">
  /**
   * The Font menu, beside the theme switch in the rail's settings: the font
   * set the words and the code are drawn in (core house-faces.ts
   * `FONT_SETS`), the kit's radio items, one per set. A pick turns the whole
   * page at once (lib/platform/font-set.svelte.ts) and is kept as the theme
   * is, so the next visit's first paint is drawn in it.
   */
  import { FONT_SETS, isFontSet } from "@cawco/core/font-sets";
  import { shellWords } from "@cawco/core/words/shell";
  import { Button } from "#lib/components/ui/button/index.js";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.js";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  // The type glyph: the faces the words are set in.
  import { IconTypeSize as IconFont } from "#lib/icons.js";
  import { fontSet } from "#lib/platform/font-set.svelte.js";
</script>

<DropdownMenu.Root>
  <Tip label={shellWords.font}>
    {#snippet children(tip)}
      <DropdownMenu.Trigger>
        {#snippet child({ props })}
          <Button
            {...tip}
            {...props}
            aria-label={shellWords.font}
            data-font-menu
            shape="inset"
            size="icon-sm"
            variant="ghost"
          >
            <IconFont class="size-icon-md" />
          </Button>
        {/snippet}
      </DropdownMenu.Trigger>
    {/snippet}
  </Tip>
  <DropdownMenu.Content align="end" side="top">
    <DropdownMenu.RadioGroup
      onValueChange={(value) => {
        if (isFontSet(value)) {
          fontSet.set(value);
        }
      }}
      value={fontSet.current}
    >
      {#each FONT_SETS as set (set)}
        <DropdownMenu.RadioItem
          closeOnSelect={false}
          data-font-set={set}
          value={set}>{shellWords.fontSets[set]}</DropdownMenu.RadioItem
        >
      {/each}
    </DropdownMenu.RadioGroup>
  </DropdownMenu.Content>
</DropdownMenu.Root>
