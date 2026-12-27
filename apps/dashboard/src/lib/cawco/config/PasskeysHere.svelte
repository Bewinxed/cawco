<script lang="ts">
  /**
   * Whether this browser can answer an agent's sign-in with a passkey on
   * this computer (preview/passkey-here.svelte.ts), and the way to have it
   * before the first one asks. Drawn only where it could.
   */
  import type { PasskeyConnected } from "@cawco/core/passkey-extension";
  import { passkeyHereWords } from "@cawco/core/words/browser";
  import RowList from "#lib/cawco/config/RowList.svelte";
  import SectionRow from "#lib/cawco/config/SectionRow.svelte";
  import { sectionOf } from "#lib/cawco/config/sections.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import { IconLaptop } from "#lib/icons.js";

  let {
    connected,
    onadd,
  }: {
    /** The CawCo its extension answers; null where the extension isn't added. */
    connected: PasskeyConnected | null;
    onadd: () => void;
  } = $props();

  const words = passkeyHereWords.setting;
  const said = $derived.by(() => {
    if (connected === null) {
      return words.away;
    }
    return connected === "elsewhere"
      ? passkeyHereWords.failed.elsewhere
      : words.here;
  });
</script>

{#snippet add()}
  <Button label={words.add} onclick={onadd} size="sm" />
{/snippet}

<RowList label={words.name}>
  <SectionRow
    hue={sectionOf("browsers").hue}
    icon={IconLaptop}
    meta={said}
    name={words.name}
    trailing={connected === null ? add : undefined}
    whole
  />
</RowList>
