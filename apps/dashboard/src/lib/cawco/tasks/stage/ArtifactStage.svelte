<script lang="ts">
  import { commentWords } from "@cawco/core/words/comments";
  import { waitWords } from "@cawco/core/words/waits";
  import { untrack } from "svelte";
  import insetBones from "#lib/components/ui/skeleton/bones/files-artifact-inset.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import LateModule from "#lib/platform/LateModule.svelte";
  /**
   * A presented artifact (`kind: "artifact"`: a page, a preview, a canvas)
   * drawn by the artifact panel's own renderer (PreviewPane, inset): its own
   * artifact, followed on its own socket (artifact-session.svelte.ts),
   * whatever its session's panel shows, which it never moves. Until the hub sends its first frame
   * it waits as the inset well's bones, and hands over to the pane there.
   */
  import { ArtifactSession } from "../../preview/artifact-session.svelte";
  import { fleetPane } from "../../preview/fleet-pane.svelte";
  import { setPaneFleet } from "../../preview/pane-fleet";
  import { previewPaneModule } from "../../preview/preview-pane-module";
  import RowFault from "../../RowFault.svelte";

  let { artifactId }: { artifactId: string } = $props();

  /** The artifact's session, the pane's store: the pane reads it, never the fleet's, but for its threads' questions, the fleet's asks. */
  const session = new ArtifactSession(fleetPane);
  setPaneFleet(session);
  $effect(() => {
    const id = artifactId;
    untrack(() => session.follow(id));
    return () => session.end();
  });
  /** The artifact's session, as the hub's first frame names it. */
  const staged = $derived(session.instanceId);
  /** The hub has sent its artifact's first frame. */
  const drawn = $derived(!!staged && session.preview(staged)?.state === "open");
</script>

{#if session.refused}
  <RowFault reason={session.refused} />
{:else if session.late}
  <RowFault
    again={() => session.follow(artifactId)}
    reason={commentWords.hubAway}
  />
{:else}
  <SkeletonOf
    label={waitWords.artifact}
    bones={insetBones}
    class="min-w-0 flex-1"
    column
    fill
    loading={!drawn}
    place="files:artifact-stage"
  >
    {#if staged}
      <LateModule load={previewPaneModule}>
        {#snippet children({ default: PreviewPane })}
          <PreviewPane inset instanceId={staged} />
        {/snippet}
      </LateModule>
    {/if}
  </SkeletonOf>
{/if}
