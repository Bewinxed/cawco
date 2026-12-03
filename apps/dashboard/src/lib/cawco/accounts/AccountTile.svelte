<script lang="ts">
  /**
   * An account's tile: the kit's icon tile (IconTile) holding its
   * provider's mark in one ink, the account's colour.
   */
  import type { AccountHue } from "@cawco/core/accounts/kinds";
  import { IconTile } from "#lib/components/ui/icon-tile/index.js";
  import { accountMark, markColour } from "../mark";
  import ProviderMark from "./ProviderMark.svelte";

  let { hue, provider }: { hue: AccountHue; provider: string } = $props();
</script>

<IconTile aria-hidden="true" data-slot="tile">
  <span
    class="contents text-(color:--c)"
    style:--c={markColour(accountMark(hue))}
  >
    <ProviderMark mono {provider} />
  </span>
</IconTile>
