<script lang="ts">
  /** On a call a hook changed: the hook, cut at its end where the line is short of room, whole in its title. */

  import type { ToolChanged } from "@cawco/core/transcript-types";
  import { transcriptWords } from "@cawco/core/words/transcript";
  import { Badge } from "#lib/components/ui/badge/index.js";

  let { changed }: { changed: ToolChanged } = $props();

  const words = $derived(transcriptWords.changedBy(changed.by ?? null));
</script>

<Badge
  data-slot="changed-by"
  class="min-w-0 max-w-full"
  kind="meta"
  title={words}
  variant="secondary"><span class="truncate">{words}</span></Badge
>
