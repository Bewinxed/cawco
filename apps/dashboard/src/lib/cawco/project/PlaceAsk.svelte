<script lang="ts" module>
  import type { FleetMachine } from "./settings/records";

  /** A copy of the project on its way to a machine, as the question shows it. */
  export interface PlaceCopy {
    /** Why it stopped, with the tool's own line; null while it runs. */
    failed: { details: string | null; reason: string } | null;
    machine: string;
    /** "120 MB of 1.4 GB"; null before the first byte is counted. */
    progress: string | null;
  }
</script>

<script lang="ts">
  /**
   * The place question's form: a machine, then a new folder on it or one
   * that is there already, and Add folder. What it would do stands over the
   * button, read from the machine (place-ask.svelte.ts); what the hub
   * refused stands there in its words. A copy under way takes the form's
   * place, with its progress, and its failure the way to try again.
   *
   * A project's board draws it whole, in a card under its question (`card`);
   * in Needs you the row says the question and the form stands under it.
   */
  import { stepWords } from "@cawco/core/words/project-details";
  import { workPlaceWords as words } from "@cawco/core/words/work-place";
  import Field from "#lib/cawco/config/Field.svelte";
  import RowFault from "#lib/cawco/RowFault.svelte";
  import DirectoryPicker, {
    type FolderReader,
  } from "#lib/components/features/DirectoryPicker.svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Elevated } from "#lib/components/ui/elevated/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import * as ToggleGroup from "#lib/components/ui/toggle-group/index.js";
  import type { PlaceAskDraft, PlaceHow } from "./place-ask.svelte";
  import MachinePick from "./settings/MachinePick.svelte";
  import { FORM_FIELD, FORM_LABEL, OPENED_FORM } from "./settings/opened-form";

  let {
    draft,
    machines,
    folders,
    copy = null,
    card = false,
    suggested = false,
    disabled = false,
    onretry,
    oncalloff,
  }: {
    draft: PlaceAskDraft;
    /** The machines a folder can be on, those the waiting work fits. */
    machines: FleetMachine[];
    /** A machine's folders, for the one picked by hand; none where no fleet is read. */
    folders?: FolderReader;
    copy?: PlaceCopy | null;
    /** Drawn whole in a card of its own, its question over it: on a project's board. */
    card?: boolean;
    /** It opens on a folder a session named. */
    suggested?: boolean;
    disabled?: boolean;
    /** Runs a copy that stopped again. */
    onretry?: () => void;
    /** Stops the copy, which brings the form back for another folder. */
    oncalloff?: () => void;
  } = $props();

  const uid = $props.id();

  const picked = $derived(
    machines.find((one) => one.id === draft.machineId) ?? null
  );
  const isHow = (value: string): value is PlaceHow =>
    value === "new" || value === "existing";

  function submit(event: SubmitEvent) {
    event.preventDefault();
    draft.add();
  }
</script>

{#if card}
  <Elevated look="float" flush data-flip data-slot="place-question">
    <div class="flex max-w-measure min-w-0 flex-col gap-groups p-inset">
      <div class="flex min-w-0 flex-col gap-inside">
        <h3 class="m-0 type-label text-tx">{words.askHere}</h3>
        {#if suggested}
          <p class="m-0 type-meta text-tx-2">{words.suggested}</p>
        {/if}
      </div>
      {@render form()}
    </div>
  </Elevated>
{:else}
  {@render form()}
{/if}

{#snippet form()}
  {#if copy}
    <div aria-live="polite" class={FORM_FIELD} data-slot="place-copy">
      {#if copy.failed}
        <RowFault
          again={onretry}
          details={copy.failed.details ?? undefined}
          reason={copy.failed.reason}
        />
      {:else}
        <p class="mark-line m-0 flex min-w-0 items-center gap-items">
          <LiveDot />
          <span class="min-w-0 type-label text-tx"
            >{words.copying(copy.machine)}</span
          >
          {#if copy.progress}
            <span class="type-meta text-tx-2 num">{copy.progress}</span>
          {/if}
        </p>
      {/if}
      {#if oncalloff}
        <div class="flex justify-end">
          <Button
            {disabled}
            label={stepWords.callOff}
            onclick={oncalloff}
            size="sm"
            type="button"
            variant="neutral"
          />
        </div>
      {/if}
    </div>
  {:else}
    <form
      aria-label={words.askHere}
      class={OPENED_FORM}
      data-slot="place-ask"
      onsubmit={submit}
    >
      <div class={FORM_FIELD}>
        <p class={FORM_LABEL} id="{uid}-machine">{words.machine}</p>
        {#if machines.length > 0}
          <MachinePick
            {disabled}
            labelledby="{uid}-machine"
            {machines}
            onpick={([next]) => draft.pickMachine(next ?? null)}
            value={draft.machineId ? [draft.machineId] : []}
          />
        {:else}
          <p class="m-0 type-meta text-tx-2">{words.noMachines}</p>
        {/if}
      </div>
      <div class={FORM_FIELD}>
        <p class={FORM_LABEL} id="{uid}-how">{words.how}</p>
        <ToggleGroup.Root
          aria-labelledby="{uid}-how"
          class="self-start"
          {disabled}
          type="single"
          bind:value={
            () => draft.how,
            (next) => {
              if (isHow(next)) {
                draft.pickHow(next);
              }
            }
          }
        >
          <ToggleGroup.Item value="new">{words.howNew}</ToggleGroup.Item>
          <ToggleGroup.Item value="existing"
            >{words.howExisting}</ToggleGroup.Item
          >
        </ToggleGroup.Root>
      </div>
      <Field id="{uid}-path" label={words.path}>
        <Input
          id="{uid}-path"
          autocomplete="off"
          {disabled}
          face="mono"
          oninput={(event) => draft.type(event.currentTarget.value)}
          placeholder="~/"
          spellcheck="false"
          value={draft.path}
        />
      </Field>
      {#if draft.how === "existing" && picked?.online && folders}
        <DirectoryPicker
          {folders}
          machineId={picked.id}
          onSelect={(path) => draft.type(path)}
          value={draft.path}
        />
      {/if}
      <!-- What Add folder would do, read from the machine before anything runs. -->
      <div aria-live="polite" class="flex min-w-0 flex-col gap-inside">
        {#if draft.refused}
          <RowFault reason={draft.refused} />
        {:else if draft.plan.state === "refused"}
          <RowFault reason={draft.plan.why} />
        {:else if draft.plan.state === "checking" && picked}
          <p class="m-0 type-meta text-tx-2">
            {stepWords.checking(picked.name)}
          </p>
        {:else if draft.plan.state === "ready"}
          {#each draft.plan.lines as line (line)}
            <p class="m-0 max-w-measure text-pretty type-meta text-tx">
              {line}
            </p>
          {/each}
        {/if}
      </div>
      <div class="flex justify-end">
        <Button
          disabled={disabled || !(draft.ready || draft.sending)}
          label={words.add}
          pending={draft.sending}
          pendingLabel={words.adding}
          size="sm"
          type="submit"
          variant="neutral"
        />
      </div>
    </form>
  {/if}
{/snippet}
