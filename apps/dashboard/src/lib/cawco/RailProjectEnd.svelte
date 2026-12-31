<script lang="ts">
  /**
   * A project's end (ProjectEndTray) under a row of the rail that stands
   * for the project: its row in Projects, its group in Recent. A line there
   * (a fault, the read, a parked stop) starts and ends where the row's words
   * do; the tray, a card, steps in with the row and stands a notch off the
   * rail's edges (theme.css `project-end-under`). The row is a box of the
   * rail's `reflow` list, which makes the room of what unfolds here.
   */
  import ProjectEndTray from "./ProjectEndTray.svelte";
  import { notesRow } from "./row-noted";

  let {
    at,
    projectId,
    parks = false,
    opener,
  }: {
    /** This place: an end asked from this row's menu shows here. */
    at: string;
    projectId: string;
    /** This row is where the project's stops park (its row in Projects). */
    parks?: boolean;
    /** The row: the focus goes back to it as the tray is put away. */
    opener: () => HTMLElement | null | undefined;
  } = $props();
</script>

<div
  data-slot="sidebar-end"
  class="contents project-end-under"
  {@attach notesRow}
>
  <ProjectEndTray {at} listed {opener} {parks} {projectId} />
</div>
