<script lang="ts">
  /** What an editor URL shows when the row it names is not in the list. */
  import { configureWords as words } from "@cawco/core/words/configure";
  import { EmptyState } from "#lib/components/ui/empty/index.js";
  import SectionFrame from "./SectionFrame.svelte";
  import type { ConfigSection } from "./sections";

  let { section, what }: { section: ConfigSection; what: string } = $props();
</script>

<SectionFrame section={{ label: section.label }}>
  <EmptyState
    kind="failed"
    line={words.goneLine}
    scene="config-missing"
    primary={{
      href: `/config/${section.slug}`,
      label: words.backTo(section.label),
    }}
    title={words.gone(what)}
  />
</SectionFrame>
