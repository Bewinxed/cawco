<script lang="ts" module>
  import type { Component } from "svelte";

  /** A states file's module as the stage loads it (CSF 3): its meta and its stories. */
  type StatesModule = Record<string, unknown> & {
    default: {
      args?: Record<string, unknown>;
      component: Component<Record<string, unknown>>;
    };
  };

  /** Every kit states file a fixture's design names, by its path from the dashboard's root (`src/lib/…`), as a canvas names it. */
  const MODULES = import.meta.glob<StatesModule>(
    "../../../components/ui/**/*.stories.ts",
    { eager: true }
  );

  /** A canvas's path's root (`src/lib/`), as this module reaches it. */
  const LIB = /^src\/lib\//u;

  /** A story as its states file writes it. */
  interface Story {
    args?: Record<string, unknown>;
    component?: Component<Record<string, unknown>>;
  }
  const storyOf = (value: unknown): Story =>
    typeof value === "object" && value !== null ? value : {};

  /** The component and args the stage mounts for story `story` of states file `file`; null for a file or story no states file holds. */
  const mountOf = (
    file: string,
    story: string | null
  ): {
    args: Record<string, unknown>;
    component: Component<Record<string, unknown>>;
  } | null => {
    const module = MODULES[file.replace(LIB, "../../../")];
    if (!module) {
      return null;
    }
    const name =
      story ?? Object.keys(module).find((key) => key !== "default") ?? null;
    if (name === null || !(name in module)) {
      return null;
    }
    const one = storyOf(module[name]);
    return {
      component: one.component ?? module.default.component,
      args: { ...module.default.args, ...one.args },
    };
  };
</script>

<script lang="ts">
  /**
   * One direction of a design in a states fixture (InlineBlock.stories.ts),
   * where no stage serves the graph's page: its states file's story mounted
   * as the stage mounts it, the real component with the story's args, in
   * the graph's own well (DirectionWell), where the product draws it from
   * the design's build (graph/DirectionDrawing).
   */
  import type { ParkedDirection } from "@cawco/core/parked";
  import DirectionWell from "../../graph/DirectionWell.svelte";

  let { direction }: { direction: ParkedDirection } = $props();

  const mount = $derived(mountOf(direction.file, direction.story));
</script>

<DirectionWell
  drawing={mount
    ? { state: "drawn" }
    : {
        state: "failed",
        why: `${direction.file} holds no story ${direction.story ?? ""}.`,
      }}
  name={direction.name}
>
  {#if mount}
    <div class="min-w-0 p-space-4">
      <mount.component {...mount.args} />
    </div>
  {/if}
</DirectionWell>
