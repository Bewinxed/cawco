<script lang="ts">
  /**
   * A project's name on Home, opening its page (the owner's pin 7 on Home:
   * "why aren't these hyperlinking?"): a link to the project, whose plain
   * press with the workspace in front opens its tab where it is, as the
   * sidebar's project rows do (project-press `openProjectPress`). It keeps
   * the words' own ink and size; the pointer underlines it and focus rings
   * it, as the card's title does. It stands over a row's cover link
   * (HomeRow), so it takes its own press there.
   */
  import { openProjectPress } from "../../project-press";
  import { projectHref, type ShapeProject } from "./home-shape";

  let { project }: { project: ShapeProject } = $props();
</script>

<a
  class="pointer-events-auto relative rounded-xs focus-inset hover:underline"
  data-slot="project"
  href={projectHref(project)}
  onclick={(event) => openProjectPress(event, project.id, false)}
  >{project.name}</a
>
