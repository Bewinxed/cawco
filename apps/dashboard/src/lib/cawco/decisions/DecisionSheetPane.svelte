<script lang="ts">
  /**
   * What a phone's decision sheet holds (DecisionSheet): the artifact's pane,
   * head, tools, comments and card notes as a reply's sheet draws it, on the
   * page's own artifact, followed on its own socket
   * (artifact-session.svelte.ts) whichever session wrote it, asleep, ended or
   * gone, and whatever that session's panel shows, which it never moves. A
   * page that isn't there, or is taken away while open, is said here with
   * the sheet's Close.
   */
  import type { DecisionPageSummary } from "@cawco/core/decisions";
  import { commentWords } from "@cawco/core/words/comments";
  import { decisionsWords as words } from "@cawco/core/words/decisions";
  import { previewWords } from "@cawco/core/words/preview";
  import { waitWords } from "@cawco/core/words/waits";
  import { untrack } from "svelte";
  import { askOpen } from "#lib/cawco/artifact-names.svelte.js";
  import { ArtifactSession } from "#lib/cawco/preview/artifact-session.svelte.js";
  import { fleetPane } from "#lib/cawco/preview/fleet-pane.svelte.js";
  import { setPaneFleet } from "#lib/cawco/preview/pane-fleet.js";
  import { previewPaneModule } from "#lib/cawco/preview/preview-pane-module.js";
  import { openReference } from "#lib/cawco/reference-open.svelte.js";
  import SideSurface from "#lib/cawco/side/SideSurface.svelte";
  import { EmptyState } from "#lib/components/ui/empty/index.js";
  import insetBones from "#lib/components/ui/skeleton/bones/files-preview-tab.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import { failureWords } from "#lib/platform/hub-read.js";
  import LateModule from "#lib/platform/LateModule.svelte";
  import type PreviewPaneView from "../preview/PreviewPane.svelte";
  import { readDecision } from "./decisions-api";

  let {
    projectId,
    name,
    pages,
    card,
    onclose,
    onopenpage,
  }: {
    projectId: string;
    name: string;
    pages: DecisionPageSummary[] | null;
    card: string | null;
    onclose: () => void;
    onopenpage: (name: string) => void;
  } = $props();

  const session = new ArtifactSession({
    browserView: fleetPane.browserView,
    changing: fleetPane.changing,
    composers: false,
    decisionFoot: fleetPane.decisionFoot,
    links: {
      ...fleetPane.links,
      // Another of the project's pages opens in this sheet; anything else
      // where it lives.
      openArtifact: (pressed) => {
        const other = pages?.find((one) => one.artifactId === pressed);
        if (other) {
          onopenpage(other.name);
          return Promise.resolve(null);
        }
        return openReference(pressed, { top: true });
      },
    },
    threadQuestions: fleetPane.threadQuestions,
    wakeCaw: fleetPane.wakeCaw,
  });
  setPaneFleet(session);

  const summary = $derived(pages?.find((one) => one.name === name));
  /** The page as the list last had it with an artifact, kept: a list that drops the page takes nothing from under an open sheet, and its socket says what became of it. */
  let known = $state<DecisionPageSummary | null>(null);
  $effect.pre(() => {
    if (summary?.artifactId) {
      known = summary;
    }
  });
  const artifactId = $derived(known?.artifactId ?? null);
  const title = $derived(summary?.title ?? known?.title ?? name);
  $effect(() => {
    const id = artifactId;
    if (id) {
      untrack(() => session.follow(id));
      return () => session.end();
    }
  });
  // The card the address names is brought into view, as a card's chip does.
  $effect(() => {
    const [id, at] = [artifactId, card];
    if (id && at) {
      untrack(() => askOpen(id, { card: at }));
    }
  });

  /** Why a name the list doesn't hold opens nothing, in the hub's words. */
  let unread = $state<string | null>(null);
  const missing = $derived(pages !== null && !summary && artifactId === null);
  $effect(() => {
    if (missing) {
      untrack(() =>
        readDecision(projectId, name).then(
          () => undefined,
          (error) => {
            unread = failureWords(error);
          }
        )
      );
    }
  });
  /** Why nothing can be drawn: the hub's refusal, a page it doesn't hold, or one with nothing of it left to show. */
  const failed = $derived(
    session.refused ??
      unread ??
      (summary && summary.artifactId === null && artifactId === null
        ? words.gone
        : null)
  );

  const staged = $derived(session.instanceId);
  const drawn = $derived(!!staged && session.preview(staged)?.state === "open");

  let pane = $state<ReturnType<typeof PreviewPaneView>>();
  export function parentEscape(event: KeyboardEvent) {
    pane?.parentEscape(event);
  }
  export function holdsEscape(): boolean {
    return pane?.holdsEscape() ?? false;
  }
</script>

{#if drawn && staged && !failed}
  <LateModule load={previewPaneModule}>
    {#snippet children({ default: PreviewPane })}
      <PreviewPane bind:this={pane} instanceId={staged} {onclose} sheet />
    {/snippet}
  </LateModule>
{:else}
  <SideSurface label={title} {onclose} of="preview" placement="sheet" {title}>
    <div class="flex min-h-0 flex-1 flex-col pt-side-room">
      {#if failed}
        <EmptyState
          kind="failed"
          line={failed}
          pad="pane"
          scene="artifact-failed"
          title={words.notOpened}
        />
      {:else if session.late}
        <EmptyState
          kind="offline"
          line={previewWords.tryingAgain}
          pad="pane"
          reads={false}
          retry={() => artifactId && session.follow(artifactId)}
          scene="preview-hub"
          title={commentWords.hubAway}
        />
      {:else}
        <SkeletonOf
          label={waitWords.decisionPage}
          bones={insetBones}
          class="flex-1"
          column
          fill
          loading
          place="decisions:sheet"
        />
      {/if}
    </div>
  </SideSurface>
{/if}
