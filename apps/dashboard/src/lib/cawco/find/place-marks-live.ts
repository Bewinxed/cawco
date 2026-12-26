/** The places finder rows wear the marks of, off the app's stores (place-marks.ts). */
import { fleetPane } from "../preview/fleet-pane.svelte";
import { folderOf } from "../projects";
import { projectsStore } from "../stores/projects.svelte";
import type { Places } from "./place-marks";

export const livePlaces: Places = {
  folderOf: (id) => {
    const project = projectsStore.project(id);
    return project ? folderOf(project) : null;
  },
  machines: () => fleetPane.machines,
};
