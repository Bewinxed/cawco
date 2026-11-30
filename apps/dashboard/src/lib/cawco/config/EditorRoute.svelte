<script lang="ts">
  /**
   * What an editor URL shows: the editor's captured skeleton (SkeletonOf,
   * `views-editor`) while its section's rows are read, then the editor, or,
   * for a row that is not there, the shared empty state. The skeleton
   * stands in the editor's layout and hands its place to what lands in the
   * same place, so nothing moves; an editor opened with its rows already
   * read (a drill from its list) shows at once. If the hub refused the read,
   * the editor's frame says so where its sections would be.
   */
  import type { Snippet } from "svelte";
  import * as Alert from "#lib/components/ui/alert/index.js";
  import viewsEditorBones from "#lib/components/ui/skeleton/bones/views-editor.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import { goto } from "$app/navigation";
  import EditorFrame from "./EditorFrame.svelte";
  import Missing from "./Missing.svelte";
  import type { ConfigSection } from "./sections";

  let {
    section,
    loaded,
    found,
    problem,
    what,
    saveLabel,
    children,
  }: {
    section: ConfigSection;
    /** The section's rows have been read. */
    loaded: boolean;
    /** The row the URL names is among them, or the URL is for a new one. */
    found: boolean;
    /** Why the rows could not be read, or null. */
    problem: string | null;
    /** What the row is called, for "That rule is gone". */
    what: string;
    /** The label the editor's Save carries, for the frame that says a refused read. */
    saveLabel: string;
    children: Snippet;
  } = $props();
</script>

{#snippet nothing()}{/snippet}

<!-- The skeleton's box and the box it holds its content in continue the
     route's column, so the editor's own scroll and held footer stand as
     they do outside it. -->
<div
  class="relative flex flex-auto flex-col min-w-0 min-h-0 [&>[data-slot=skeleton-of]]:flex [&>[data-slot=skeleton-of]]:flex-auto [&>[data-slot=skeleton-of]]:flex-col [&>[data-slot=skeleton-of]]:min-h-0 [&>[data-slot=skeleton-of]>.flow-root]:flex [&>[data-slot=skeleton-of]>.flow-root]:flex-auto [&>[data-slot=skeleton-of]>.flow-root]:flex-col [&>[data-slot=skeleton-of]>.flow-root]:min-h-0"
>
  {#if !loaded && problem}
    <EditorFrame
      canSave={false}
      header={nothing}
      oncancel={() => goto(`/config/${section.slug}`)}
      onsubmit={() => undefined}
      {saveLabel}
      saving={false}
      title={section.label}
    >
      <Alert.Root variant="destructive">
        <Alert.Description>{problem}</Alert.Description>
      </Alert.Root>
    </EditorFrame>
  {:else}
    <SkeletonOf
      loading={!loaded}
      bones={viewsEditorBones}
      place="views:editor:{section.slug}"
    >
      {#if !found}
        <div class="flex flex-auto flex-col min-w-0 min-h-0">
          <Missing {section} {what} />
        </div>
      {:else}
        <!-- Every editor here keeps its unsaved fields (`keepDraft`). -->
        <div class="flex flex-auto flex-col min-w-0 min-h-0" data-keeps-draft>
          {@render children()}
        </div>
      {/if}
    </SkeletonOf>
  {/if}
</div>
