<script lang="ts" module>
  /** A ready-made one, by its title. */
  export interface Starter {
    title: string;
  }
</script>

<script generics="S extends Starter" lang="ts">
  /**
   * A fleet list with nothing in it yet (Hooks, Rules): its one action asks
   * a new session for one (The Empty Starts Work Rule); with no machine
   * online or its agent signed out it says why, the starters and "Or write one from scratch" under
   * it being the way by hand. Each starter's Add is pending on its row and,
   * refused, said under it (row-acts.svelte.ts).
   */
  import type { Component } from "svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { EmptyState } from "#lib/components/ui/empty/index.js";
  import {
    askHeld,
    askLabel,
    askNewSession,
    EMPTY_LINES,
    FLEET_ASKS,
  } from "../empty-asks";
  import RowFault from "../RowFault.svelte";
  import RowList from "./RowList.svelte";
  import type { RowActs } from "./row-acts.svelte";
  import SectionRow from "./SectionRow.svelte";
  import type { ConfigSection } from "./sections";

  let {
    kind,
    title,
    label,
    starters,
    meta,
    add,
    acts,
    section,
    icon,
  }: {
    kind: "hooks" | "rules";
    /** The empty state's title. */
    title: string;
    /** The starters' list's name. */
    label: string;
    starters: readonly S[];
    /** A starter's line under its name. */
    meta: (starter: S) => string;
    /** Saves a starter and puts its new row, marked, in the list. */
    add: (starter: S) => Promise<void>;
    acts: Pick<RowActs<never>, "seed" | "seedFailed" | "seeding">;
    /** The page's section: its hue the rows. */
    section: ConfigSection;
    /** A starter's row's glyph. */
    icon: Component;
  } = $props();

  const held = $derived(askHeld());

  const seed = (starter: S) => acts.seed(starter.title, () => add(starter));
</script>

<EmptyState
  cant={held?.cant}
  line={EMPTY_LINES.starters(kind, held === null)}
  primary={{
    label: askLabel(FLEET_ASKS[kind].what),
    onclick: (anchor) => askNewSession(FLEET_ASKS[kind].words, anchor),
  }}
  scene={kind}
  secondary={held?.secondary}
  {title}
/>
<RowList {label}>
  {#each starters as starter (starter.title)}
    <SectionRow
      hue={section.hue}
      {icon}
      meta={meta(starter)}
      name={starter.title}
    >
      {#snippet trailing()}
        <Button
          disabled={acts.seeding !== null && acts.seeding !== starter.title}
          failed={acts.seedFailed?.title === starter.title}
          label="Add"
          onclick={() => seed(starter)}
          pending={acts.seeding === starter.title}
          pendingLabel="Adding…"
          size="sm"
          variant="neutral"
        />
      {/snippet}
      {#snippet below()}
        <RowFault
          again={() => seed(starter)}
          reason={acts.seedFailed?.title === starter.title
            ? acts.seedFailed.reason
            : null}
        />
      {/snippet}
    </SectionRow>
  {/each}
</RowList>
<div>
  <Button href="/config/{kind}/new" variant="neutral">
    Or write one from scratch
  </Button>
</div>
