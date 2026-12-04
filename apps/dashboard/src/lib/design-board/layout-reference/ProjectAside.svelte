<script lang="ts">
  /**
   * The reference layout's right panel, on the page's ground beside the
   * page: the project's recent activity at its top, each change a chip
   * (its release or commit), its date and a line, on the steps' dotted
   * line (ThinkingStep); Caw at rest in the middle; and at its foot his
   * composer (the session Composer, Caw's), scoped to the project in view
   * by a chip on its lead row that a press takes off.
   */
  import { conversationWords } from "@cawco/core/words/project-conversation";
  import CawMark from "#lib/cawco/home/CawMark.svelte";
  import Composer from "#lib/cawco/transcript/Composer.svelte";
  import type { ComposerDraft } from "#lib/cawco/transcript/composer-draft.svelte.js";
  import { composerFleet } from "#lib/cawco/transcript/composer-fleet.js";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import { chipVariants } from "#lib/components/ui/chip/index.js";
  import { ThinkingStep } from "#lib/components/ui/thinking-steps/index.js";
  import { IconClose, IconFolder } from "#lib/icons.js";
  import type { SpreadChange } from "./reference-project";

  let {
    changes,
    topic,
    draft,
    ontopicoff,
    onsend,
  }: {
    /** The project's activity, newest first. */
    changes: SpreadChange[];
    /** The project his words are about; none once its chip is taken off. */
    topic: string | null;
    draft: ComposerDraft;
    /** Takes the topic chip off. */
    ontopicoff: () => void;
    onsend: (text: string) => void;
  } = $props();
</script>

{#snippet lead()}
  {#if topic !== null}
    <button
      aria-label="Remove {topic}"
      class={[chipVariants({ variant: "setting" }), "max-w-full"]}
      data-slot="target-chip"
      onclick={ontopicoff}
      type="button"
      ><IconFolder /><span
        class="min-w-0 overflow-clip text-ellipsis whitespace-nowrap"
        data-slot="chip-label">{topic}</span
      ><IconClose data-slot="chevron" /></button
    >
  {/if}
{/snippet}

<div class="flex h-full min-w-0 flex-col" data-slot="reference-aside">
  <section
    aria-labelledby="reference-activity"
    class="flex flex-col gap-space-3 p-space-4"
  >
    <h2 class="type-label text-tx" id="reference-activity">Activity</h2>
    <ol class="flex flex-col">
      {#each changes as change, at (change.id)}
        <li>
          <ThinkingStep isLast={at === changes.length - 1}>
            <div class="flex items-center gap-space-2">
              <Badge variant="secondary">{change.chip}</Badge>
              <span class="ms-auto num type-meta text-tx-2">{change.at}</span>
            </div>
            <p class="type-body text-pretty text-tx-2">{change.line}</p>
          </ThinkingStep>
        </li>
      {/each}
    </ol>
  </section>

  <!-- Caw at rest, between what happened and what you ask him. -->
  <div class="grid min-h-0 flex-1 place-items-center opacity-50">
    <CawMark size={56} status="sleeping" />
  </div>

  <div class="p-space-3">
    <Composer
      agentName="Caw"
      attach={false}
      {draft}
      fleet={composerFleet}
      flush
      lead={topic === null ? undefined : lead}
      mentionsFrom={null}
      onstop={() => undefined}
      onsubmit={(text) => onsend(text)}
      placeholder={conversationWords.placeholder}
    />
  </div>
</div>
