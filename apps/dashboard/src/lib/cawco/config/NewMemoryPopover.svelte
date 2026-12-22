<script lang="ts">
  import { fleetMemoryLabel } from "@cawco/core/claude-dirs";
  /**
   * A new memory document, from the section's primary button: its path under
   * ~/.claude/memories/, then the editor. A write to a path the hub has never
   * seen is how a document comes into being.
   */
  import { memoryDocProblem } from "@cawco/core/fleet";
  import { memoryWords as words } from "@cawco/core/words/memory";
  import Coded from "#lib/cawco/Coded.svelte";
  import {
    Button,
    claimPrimary,
    type PrimaryClaim,
  } from "#lib/components/ui/button/index.js";
  import { Unfold } from "#lib/components/ui/collapsible/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import * as Popover from "#lib/components/ui/popover/index.js";
  import { IconPlus } from "#lib/icons.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import { goto } from "$app/navigation";
  import { type FleetMemoryDocRow, saveMemoryDoc } from "../fleet";
  import Field from "./Field.svelte";
  import { fileHref } from "./memory";
  import WriteTrigger from "./WriteTrigger.svelte";

  let {
    taken,
    down,
    onsaved,
    primary,
  }: {
    taken: string[];
    /** Its section's claim on the primary, where its trigger is the section's prominent action. */
    primary?: PrimaryClaim;
    /** Why the hub cannot take a write, or null: the trigger and the submit
        are disabled on it and say it as their title. */
    down: string | null;
    onsaved: (row: FleetMemoryDocRow) => void;
  } = $props();
  /** The popover is a surface of its own: its Create is its primary. */
  const popoverPrimary = claimPrimary();

  let expanded = $state(false);
  let path = $state("");
  let asked = $state(false);
  let busy = $state(false);
  let failed = $state<string | undefined>(undefined);

  const trimmed = $derived(path.trim());
  const problem = $derived.by(() => {
    if (trimmed === "") {
      return asked ? words.needsPath : undefined;
    }
    if (taken.includes(trimmed)) {
      return words.alreadyLinked(trimmed);
    }
    const said = memoryDocProblem(trimmed);
    return said === undefined
      ? undefined
      : `${said.charAt(0).toUpperCase()}${said.slice(1)}.`;
  });

  async function create(event: SubmitEvent) {
    event.preventDefault();
    asked = true;
    if (trimmed === "" || problem !== undefined || busy) {
      return;
    }
    busy = true;
    failed = undefined;
    try {
      const result = await saveMemoryDoc(trimmed, {
        text: { from: "", to: "" },
      });
      if (!result.ok) {
        onsaved(result.latest);
        failed = words.writtenElsewhere(trimmed);
        return;
      }
      onsaved(result.doc);
      expanded = false;
      await goto(fileHref(result.doc.path));
    } catch (error) {
      failed = failureWords(error);
    } finally {
      busy = false;
    }
  }
</script>

<Popover.Root
  onOpenChange={(next) => {
    if (!next) {
      path = "";
      asked = false;
      failed = undefined;
    }
  }}
  bind:open={expanded}
>
  <WriteTrigger {down} icon={IconPlus} label={words.newDocument} {primary} />
  <Popover.Content align="end" class="max-w-layer-room" width="widest">
    <form class="flex flex-col gap-groups" onsubmit={create}>
      <Field
        id="memory-path"
        label={words.pathUnder(fleetMemoryLabel("memories"))}
        {problem}
      >
        {#snippet hint()}
          <Coded text={words.pathHint} />
        {/snippet}
        <Input
          aria-invalid={problem ? "true" : undefined}
          autocomplete="off"
          face="mono"
          id="memory-path"
          placeholder={words.pathPlaceholder}
          spellcheck="false"
          bind:value={path}
        />
      </Field>
      {#if failed}
        <Unfold
          ><p class="type-meta text-danger" role="alert">
            {failed}
          </p></Unfold
        >
      {/if}
      <Button
        primary={popoverPrimary}
        class="self-end"
        disabled={down !== null}
        failed={failed !== undefined}
        label={words.create}
        pending={busy}
        pendingLabel={words.creating}
        title={down ?? undefined}
        type="submit"
      />
    </form>
  </Popover.Content>
</Popover.Root>
