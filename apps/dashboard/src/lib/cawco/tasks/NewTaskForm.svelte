<script lang="ts">
  /**
   * A new task, inline where it will appear: a title, and the stage it
   * starts in. On the board the column is the stage; the table asks for one
   * (`stages`), starting from the project's first to-do stage. The form stays
   * open after an add, so a run of tasks is typed one after another, and the
   * hub's refusal is said under the field, in its own words.
   */
  import { tick } from "svelte";
  import { type Stage, stageLabel } from "#lib/cawco/project-tasks.js";
  import {
    Button,
    claimPrimary,
    type PrimaryClaim,
  } from "#lib/components/ui/button/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import * as Select from "#lib/components/ui/select/index.js";
  import { IconPlus } from "#lib/icons.js";
  import { failureWords } from "#lib/platform/hub-read.js";

  const claim = claimPrimary();

  let {
    open = $bindable(false),
    stage,
    stages,
    primary,
    oncreate,
  }: {
    open?: boolean;
    /** Closed, the form is the page's one action (a first-use empty state): the empty's claim on the primary. */
    primary?: PrimaryClaim;
    /** The stage a new task starts in. */
    stage: string;
    /** Offer a stage picker over these (the table); the board's column is the stage. */
    stages?: Stage[];
    oncreate: (title: string, stage: string) => Promise<unknown>;
  } = $props();

  let title = $state("");
  let picked = $state<string | null>(null);
  let pending = $state(false);
  let problem = $state<string | null>(null);
  let field = $state<HTMLInputElement | null>(null);
  const into = $derived(picked ?? stage);

  $effect(() => {
    if (open) {
      tick().then(() => field?.focus());
    }
  });

  async function submit(event: SubmitEvent) {
    event.preventDefault();
    const text = title.trim();
    if (!text || pending) {
      return;
    }
    pending = true;
    problem = null;
    try {
      await oncreate(text, into);
      title = "";
      field?.focus();
    } catch (error) {
      problem = failureWords(error);
    } finally {
      pending = false;
    }
  }

  function close() {
    open = false;
    title = "";
    problem = null;
  }
</script>

{#if open}
  <form class="flex w-full flex-col gap-space-2" onsubmit={submit}>
    <Input
      aria-label="Task title"
      autocomplete="off"
      onkeydown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          close();
        }
      }}
      placeholder="What needs doing?"
      bind:ref={field}
      bind:value={title}
    />
    {#if problem}
      <p class="type-meta text-danger" role="alert">{problem}</p>
    {/if}
    <div data-slot="actions" class="flex items-center justify-end gap-space-1">
      {#if stages}
        <Select.Root
          onValueChange={(value) => {
            picked = value;
          }}
          type="single"
          value={into}
        >
          <Select.Trigger aria-label="Stage" class="mr-auto">
            {stageLabel(into)}
          </Select.Trigger>
          <Select.Content>
            {#each stages as each (each.name)}
              <Select.Item label={stageLabel(each.name)} value={each.name} />
            {/each}
          </Select.Content>
        </Select.Root>
      {/if}
      <!-- One control height in the row: the stage's field is 36, so are these. -->
      <Button onclick={close} type="button" variant="ghost">Cancel</Button>
      <Button
        seat={claim}
        disabled={!title.trim()}
        label="Add task"
        {pending}
        pendingLabel="Adding…"
        type="submit"
      />
    </div>
  </form>
{:else if primary}
  <Button
    seat={primary}
    onclick={() => {
      open = true;
    }}
  >
    <IconPlus />
    <span>Add task</span>
  </Button>
{:else}
  <Button
    align="row"
    onclick={() => {
      open = true;
    }}
    tone="muted"
    size="sm"
    variant="ghost"
  >
    <IconPlus />
    <span>Add task</span>
  </Button>
{/if}
