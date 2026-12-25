<script lang="ts">
  /**
   * A design graph's direction as its stage draws it, standing in for the
   * live stage page in a states fixture (parked-prompt-live,
   * home/chat-asks-live): the real controls a hover grey reaches (a bar's
   * ghost buttons, a menu's rows, a field), in the direction's grey at
   * night, in the graph's own well. Where the directions are the answers of
   * one drawing (`answers`), it is drawn once with a button for each: a press
   * puts that grey on the controls and answers, as the real story does.
   */
  import type { ParkedDirection } from "@cawco/core/parked";
  import type { AnswerHeard } from "#lib/cawco/decisions/host/page.svelte.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import * as Command from "#lib/components/ui/command/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import { IconArchive, IconCopy, IconFolder, IconPen } from "#lib/icons.js";
  import DirectionWell, {
    type DirectionDrawing,
  } from "../../graph/DirectionWell.svelte";
  import { DIRECTION_GREYS } from "../parked-fixtures";

  let {
    answers = [],
    direction,
    onanswer,
    drawing = { state: "drawn" },
    onretry = () => undefined,
  }: {
    /** The directions this one drawing answers with; none where it is one of several. */
    answers?: ParkedDirection[];
    direction: ParkedDirection;
    /** Hears its answer. */
    onanswer?: AnswerHeard | undefined;
    /** How the stage draws it: drawn, on its way, or failed. */
    drawing?: DirectionDrawing;
    onretry?: () => void;
  } = $props();

  /** The grey put on the controls, by its direction's key. */
  let tried = $state<string | null>(null);
</script>

<DirectionWell {drawing} name={direction.name} {onretry}>
  <div
    class="flex flex-col gap-items p-inset"
    style:--color-ui={DIRECTION_GREYS[
      tried ?? answers[0]?.key ?? direction.file
    ]}
  >
    {#if answers.length > 0}
      <div class="flex flex-wrap items-center gap-items">
        {#each answers as one (one.key)}
          <Button
            aria-pressed={one.key === (tried ?? answers[0]?.key)}
            label={one.name}
            onclick={() => {
              tried = one.key;
              onanswer?.(one.key, true);
            }}
            size="sm"
            variant="neutral"
          />
        {/each}
      </div>
    {/if}
    <div class="flex flex-wrap items-center gap-items">
      <!-- Its menu open: the ghost's look under the pointer. -->
      <Button
        aria-expanded={true}
        icon={IconArchive}
        label="Archive"
        size="sm"
        variant="ghost"
      />
      <Button icon={IconPen} label="Rename" size="sm" variant="ghost" />
    </div>
    <Command.Root value="move">
      <Command.List>
        <Command.Item value="move"
          ><IconFolder /><span>Move to project</span></Command.Item
        >
        <Command.Item value="copy"
          ><IconCopy /><span>Duplicate</span></Command.Item
        >
      </Command.List>
    </Command.Root>
    <Input aria-label="Session name" value="Nightly release notes" />
  </div>
</DirectionWell>
