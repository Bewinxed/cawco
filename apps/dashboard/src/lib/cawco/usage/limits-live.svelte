<script lang="ts" module>
  import { seedSidebar } from "../sidebar-fixture";

  // The sessions that run on the accounts, as the sidebar's own states file seeds them.
  seedSidebar();
</script>

<script lang="ts">
  /** The Usage page's Limits card at the page's own width, on the fleet of accounts its story stands (runway-fleet.ts). */
  import { untrack } from "svelte";
  import * as accounts from "../stores/accounts.svelte";
  import * as board from "../stores/board.svelte";
  import * as limits from "../stores/usage.svelte";
  import * as forecast from "./forecast.svelte";
  import LimitsBlock from "./LimitsBlock.svelte";
  import { type FleetKind, standFleet } from "./runway-fleet";

  let { fleet }: { fleet: FleetKind } = $props();

  $effect.pre(() => {
    const kind = fleet;
    untrack(() => standFleet(kind, { accounts, board, forecast, limits }));
  });
</script>

<div class="px-inset py-groups">
  <LimitsBlock />
</div>
