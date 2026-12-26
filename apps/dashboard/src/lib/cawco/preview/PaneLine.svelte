<script lang="ts" module>
  /** What a frame's own line says went wrong, and its Try again where one helps. */
  export interface PaneLineSaid {
    again?: { onclick: () => void; pending?: boolean } | undefined;
    message: string;
  }
</script>

<script lang="ts">
  /**
   * A page's frame's own line, in words with Try again: the artifact panel's
   * over the page's foot (PreviewPane), the Decisions tab's in its composer,
   * which docks there (DecisionPage).
   */
  import { previewWords } from "@cawco/core/words/preview";
  import {
    Alert,
    AlertAction,
    AlertTitle,
  } from "#lib/components/ui/alert/index.js";
  import { TryAgain } from "#lib/components/ui/try-again/index.js";

  let { said }: { said: PaneLineSaid } = $props();
</script>

<Alert variant="destructive">
  <AlertTitle
    ><span class="text-pretty wrap-anywhere">{said.message}</span></AlertTitle
  >
  {#if said.again}
    <AlertAction>
      <TryAgain
        said={said.message}
        onclick={said.again.onclick}
        pending={said.again.pending ?? false}
        pendingLabel={previewWords.reloading}
        size="sm"
        variant="neutral"
      />
    </AlertAction>
  {/if}
</Alert>
