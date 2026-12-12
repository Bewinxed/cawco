<script lang="ts">
  /**
   * The page the session's preview shows, standing in for the stage's own
   * page in the pane's frames (as PricingHeroStandIn stands in for a
   * design's directions on Home): the session's sidebar page, laid out at
   * the preview's width with the kit's own rows, the folders and the sessions under them on one
   * lead column, the ages on one end column.
   */
  import SessionMark from "#lib/cawco/SessionMark.svelte";
  import { Row, RowList } from "#lib/components/ui/row/index.js";
  import { IconFolder } from "#lib/icons.js";

  const PROJECTS = [
    {
      name: "cockpit",
      sessions: [
        {
          title: "Why does the hub's migration check refuse a nightly branch",
          age: "3m",
          agent: "claude",
          status: "attn",
        },
        {
          title: "Move the sidebar onto the kit's row grid and glyphs",
          age: "1m",
          agent: "claude",
          status: "live",
        },
      ],
    },
    {
      name: "caw-landing",
      sessions: [
        {
          title:
            "Cut the hero video to six seconds and caption it in four languages",
          age: "1m",
          agent: "codex",
          status: "live",
        },
        {
          title: "Pricing page copy pass",
          age: "1d",
          agent: "claude",
          status: "idle",
        },
      ],
    },
    {
      name: "agent-evals",
      sessions: [
        {
          title: "Nightly eval run on the long-context suite",
          age: "5h",
          agent: "pi",
          status: "away",
        },
      ],
    },
  ] as const;
</script>

<!-- The page at the well's own width, as a frame lays a page out: its rows
     across the whole well, scrolling under the card's floating head and
     clearing it at rest (SideSurface `--side-room`). -->
<div
  class="h-full overflow-y-auto bg-bg px-space-2 pt-(--side-room) pb-space-16"
>
  <div class="flex flex-col gap-space-3">
    {#each PROJECTS as project (project.name)}
      <RowList aria-label={project.name}>
        <Row>
          {#snippet lead()}
            <IconFolder class="size-icon-16 text-tx-2" />
          {/snippet}
          <span class="line-clip type-label text-tx">{project.name}</span>
        </Row>
        {#each project.sessions as one (one.title)}
          <Row>
            {#snippet lead()}
              <SessionMark agent={one.agent} status={one.status} />
            {/snippet}
            <span class="line-clip type-label text-tx">{one.title}</span>
            {#snippet trail()}
              <span class="type-label num text-tx-2">{one.age}</span>
            {/snippet}
          </Row>
        {/each}
      </RowList>
    {/each}
  </div>
</div>
