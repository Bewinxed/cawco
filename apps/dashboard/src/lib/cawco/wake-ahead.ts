/**
 * A design graph's stage asleep starts waking as the person comes to
 * something that opens it (openers.ts): its machine starts the project's
 * dev server and compiles the graph while they are still on their way, so
 * the panel opens on a stage already waking (hub artifacts `wakeAhead`).
 */
import { wakeArtifact } from "./artifact-api";
import { artifactNamed } from "./artifact-names.svelte";

/** Artifact `id`'s stage starts waking, unless this page knows it opens with none. */
export function wakeAhead(id: string): void {
  if ((artifactNamed(id)?.kind ?? "component") !== "component") {
    return;
  }
  wakeArtifact(id).catch((error: unknown) => {
    // The open itself says what is wrong with it.
    console.warn(`[cawco] ${id} was not woken ahead of its open:`, error);
  });
}
