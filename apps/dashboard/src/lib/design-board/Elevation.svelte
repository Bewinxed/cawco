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
      "flex items-center mark-inside rounded-xs px-items type-label",
    ]}
  >
    <Icon class="size-icon-16" data-box />
    {label}
  </div>
{/snippet}

<div class="grid gap-groups @phone:grid-cols-2">
  <figure class="flex min-w-0 flex-col gap-items">
    <figcaption class="text-tx-2 type-meta">
      A menu from a popover over a panel
    </figcaption>
    <div class="relative rounded-lg p-inset">
      <LevelTag />
      <p class="text-tx-2 type-meta">The page</p>
      <Elevated look="panel" class="mt-items">
        <LevelTag />
        <p class="type-label">Machines</p>
        <p class="text-tx-2 type-meta">A panel in the page's flow</p>
        <div class="ms-inset mt-items w-60">
          <Elevated>
            <LevelTag />
            {@render item("build-box", IconCpu)}
            {@render item("studio-mac", IconCpu)}
            <div class="ms-inset mt-items w-52">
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

  <figure class="flex min-w-0 flex-col gap-items">
    <figcaption class="text-tx-2 type-meta">A list from a dialog</figcaption>
    <div class="relative rounded-lg p-inset">
      <LevelTag />
      <p class="text-tx-2 type-meta">The page</p>
      <Elevated look="dialog" class="mt-items">
        <LevelTag />
        <p class="type-title">Add a machine</p>
        <p class="text-tx-2 type-body">Pick where it joins from.</p>
        <div class="ms-inset mt-items w-56">
          <Elevated>
            <LevelTag />
            {@render item("Tailnet", IconCpu)}
            {@render item("This network", IconCpu)}
          </Elevated>
        </div>
      </Elevated>
    </div>
  </figure>

  <figure class="flex min-w-0 flex-col gap-items @phone:col-span-2">
    <figcaption class="text-tx-2 type-meta">
      A well sunk into the page, and into a panel
    </figcaption>
    <div class="relative grid gap-groups rounded-lg p-inset @phone:grid-cols-2">
      <Well class="relative">
        <span
          class="absolute end-items top-items text-tx-2 tabular-nums type-meta"
          >level -1</span
        >
        <p class="type-label">Logs</p>
        <p class="text-tx-2 type-meta">A well in the page</p>
      </Well>
      <Elevated look="panel">
        <LevelTag />
        <p class="type-label">build-box</p>
        <Well class="relative mt-items">
          <span
            class="absolute end-items top-items text-tx-2 tabular-nums type-meta"
            >level 0</span
          >
          <p class="type-meta">bun run check</p>
        </Well>
      </Elevated>
    </div>
  </figure>
</div>
