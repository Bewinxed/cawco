/**
 * A design graph the hub holds no build of is built as the person comes to
 * something that opens it (openers.ts), so the panel opens on that build, or
 * on one already on its way (hub artifacts `wakeAhead`).
 */
import { wakeArtifact } from "./artifact-api";
import { artifactNamed } from "./artifact-names.svelte";

/** What artifact `id`'s open would wait on is made ready, unless this page knows it waits on nothing. */
export function wakeAhead(id: string): void {
  if ((artifactNamed(id)?.kind ?? "component") !== "component") {
    return;
  }
  wakeArtifact(id).catch((error: unknown) => {
    // The open itself says what is wrong with it.
    console.warn(`[cawco] ${id} was not woken ahead of its open:`, error);
  });
}
