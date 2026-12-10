<script lang="ts">
  /**
   * The surface ladder in use: real surfaces (ui/elevated, the primitive every
   * kit popover, menu, dialog and sheet stands on) opened inside each other.
   * Each takes its level from the one it opens in, so the levels shown are
   * the ones the product draws, each read from the surface it stands in. A
   * well (`recess`) steps one level down instead: level -1 on the page,
   * the page's own ground in a panel.
   */
  import { Elevated } from "#lib/components/ui/elevated/index.js";
  import { menuItemVariants } from "#lib/components/ui/menu-item/index.js";
  import { Well } from "#lib/components/ui/well/index.js";
  import { IconCpu, IconFolder, IconKey } from "#lib/icons.js";
  import LevelTag from "./LevelTag.svelte";
</script>

{#snippet item(label: string, Icon: typeof IconCpu)}
  <div
    class={[
      menuItemVariants(),
      "flex items-center gap-space-2 rounded-xs px-space-2 type-label",
    ]}
  >
    <Icon class="size-icon-16" data-box />
    {label}
  </div>
{/snippet}

<div class="grid gap-space-6 @phone:grid-cols-2">
  <figure class="flex min-w-0 flex-col gap-space-2">
    <figcaption class="text-tx-2 type-meta">
      A menu from a popover over a panel
    </figcaption>
    <div class="relative rounded-lg p-space-4">
      <LevelTag />
      <p class="text-tx-2 type-meta">The page</p>
      <Elevated look="panel" class="mt-space-3">
        <LevelTag />
        <p class="type-label">Machines</p>
        <p class="text-tx-2 type-meta">A panel in the page's flow</p>
        <div class="ms-space-6 mt-space-3 w-60">
          <Elevated>
            <LevelTag />
            {@render item("build-box", IconCpu)}
            {@render item("studio-mac", IconCpu)}
            <div class="ms-space-8 mt-space-2 w-52">
              <Elevated>
                <LevelTag />
                {@render item("Move here", IconFolder)}
                {@render item("Sign in again", IconKey)}
              </Elevated>
            </div>
          </Elevated>
        </div>
      </Elevated>
    </div>
  </figure>

  <figure class="flex min-w-0 flex-col gap-space-2">
    <figcaption class="text-tx-2 type-meta">A list from a dialog</figcaption>
    <div class="relative rounded-lg p-space-4">
      <LevelTag />
      <p class="text-tx-2 type-meta">The page</p>
      <Elevated look="dialog" class="mt-space-3">
        <LevelTag />
        <p class="type-title">Add a machine</p>
        <p class="text-tx-2 type-body">Pick where it joins from.</p>
        <div class="ms-space-6 mt-space-3 w-56">
          <Elevated>
            <LevelTag />
            {@render item("Tailnet", IconCpu)}
            {@render item("This network", IconCpu)}
          </Elevated>
        </div>
      </Elevated>
    </div>
  </figure>

  <figure class="flex min-w-0 flex-col gap-space-2 @phone:col-span-2">
    <figcaption class="text-tx-2 type-meta">
      A well sunk into the page, and into a panel
    </figcaption>
    <div
      class="relative grid gap-space-4 rounded-lg p-space-4 @phone:grid-cols-2"
    >
      <Well class="relative">
        <span
          class="absolute end-space-2 top-space-2 text-tx-2 tabular-nums type-meta"
          >level -1</span
        >
        <p class="type-label">Logs</p>
        <p class="text-tx-2 type-meta">A well in the page</p>
      </Well>
      <Elevated look="panel">
        <LevelTag />
        <p class="type-label">build-box</p>
        <Well class="relative mt-space-3">
          <span
            class="absolute end-space-2 top-space-2 text-tx-2 tabular-nums type-meta"
            >level 0</span
          >
          <p class="type-meta">bun run check</p>
        </Well>
      </Elevated>
    </div>
  </figure>
</div>
