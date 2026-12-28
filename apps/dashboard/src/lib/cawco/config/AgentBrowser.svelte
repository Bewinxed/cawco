<script lang="ts">
  /**
   * The browser agents use, on or off for the whole fleet: the switch of the
   * fleet's browser tool (core browser-tool.ts), a row of its MCP servers
   * that reads here as part of CawCo and stands in no list of servers. One
   * the person set up themselves is switched here too, keeps its settings,
   * and opens its editor. One removed is given again, CawCo's own, by the
   * switch.
   */
  import {
    BROWSER_TOOL,
    isOwnBrowserTool,
    OWN_BROWSER_TOOL,
  } from "@cawco/core/browser-tool";
  import type { FleetMcpServerView } from "@cawco/core/fleet-secrets";
  import { agentBrowserWords as words } from "@cawco/core/words/browser";
  import { hubDown } from "#lib/cawco/config/hub.svelte.js";
  import RolloutChip from "#lib/cawco/config/RolloutChip.svelte";
  import RowActFaults from "#lib/cawco/config/RowActFaults.svelte";
  import RowFaults from "#lib/cawco/config/RowFaults.svelte";
  import RowList from "#lib/cawco/config/RowList.svelte";
  import { RowActs } from "#lib/cawco/config/row-acts.svelte.js";
  import SectionRow from "#lib/cawco/config/SectionRow.svelte";
  import { sectionOf } from "#lib/cawco/config/sections.js";
  import { describeMcp, saveMcpServer } from "#lib/cawco/fleet.js";
  import type { Machine } from "#lib/cawco/stores/board.svelte.js";
  import { IconGlobe } from "#lib/icons.js";

  let {
    server,
    machines,
    onsaved,
    save = saveMcpServer,
  }: {
    /** The fleet's browser tool; none where it was removed. */
    server: FleetMcpServerView | undefined;
    machines: Machine[];
    /** Puts what the hub saved in the fleet's list. */
    onsaved: (row: FleetMcpServerView) => void;
    /** Writes the row at the hub. */
    save?: typeof saveMcpServer;
  } = $props();

  const row = $derived<FleetMcpServerView>(
    server ?? { name: BROWSER_TOOL, config: OWN_BROWSER_TOOL, enabled: false }
  );
  const theirs = $derived(!isOwnBrowserTool(row.config));

  const acts = new RowActs<FleetMcpServerView>("/config/browsers", {
    key: ({ name }) => name,
    // It has no Delete here: off is what a person means.
    remove: () => Promise.resolve(),
    toggle: async ({ config, name, projectId }, enabled) => {
      onsaved(await save(name, config, enabled, projectId ?? null));
    },
  });
</script>

<RowList label={words.name}>
  <SectionRow
    enabled={row.enabled}
    href={theirs ? `/config/mcp/${encodeURIComponent(row.name)}` : undefined}
    hue={sectionOf("browsers").hue}
    icon={IconGlobe}
    meta={theirs ? describeMcp(row.config) : words.what}
    name={words.name}
    ontoggle={(next) => acts.toggle(row, next)}
    toggling={hubDown() !== null || acts.busy[row.name] === true}
    whole
  >
    {#snippet rollout()}
      {#if server}
        <RolloutChip kind="mcp" {machines} name={row.name} what={words.name} />
      {/if}
    {/snippet}
    {#snippet below()}
      <RowActFaults {acts} {row} />
      <RowFaults key={row.name} kind="mcp" {machines} />
    {/snippet}
  </SectionRow>
</RowList>
