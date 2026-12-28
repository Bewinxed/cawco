<script lang="ts" module>
  import { openField } from "#lib/platform/open-field.js";

  /** The title field of the form that stands: one does at a time. */
  let titleField: HTMLElement | null = null;

  /** Opens the form by `open`, from the press that asks for it, its title in hand. */
  export const openNewTask = (open: () => void): void =>
    openField(open, () => titleField);
</script>

<script lang="ts">
  /**
   * A new task, inline where it will appear: a title, and the stage it
   * starts in. On the board the column is the stage; the table asks for one
   * (`stages`), starting from the project's first to-do stage. The form stays
   * open after an add, so a run of tasks is typed one after another, and the
   * hub's refusal is said under the field, in its own words.
   */
  import { type Stage, stageLabel } from "#lib/cawco/project-tasks.js";
  import { ActRow } from "#lib/components/ui/act-row/index.js";
  import {
    Button,
    type PrimaryClaim,
  } from "#lib/components/ui/button/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import * as Select from "#lib/components/ui/select/index.js";
  import { IconPlus } from "#lib/icons.js";
  import { failureWords } from "#lib/platform/hub-read.js";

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

  const start = () =>
    openNewTask(() => {
      open = true;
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
  <form class="flex w-full flex-col gap-groups" onsubmit={submit}>
    <Input
      aria-label="Task title"
      onkeydown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          close();
        }
      }}
      placeholder="What needs doing?"
      bind:ref={
        () => field,
        (node) => {
          // One leaving as another comes takes only itself away.
          if (node || titleField === field) {
            titleField = node;
          }
          field = node;
        }
      }
      bind:value={title}
    />
    {#if problem}
      <p class="type-meta text-danger" role="alert">{problem}</p>
    {/if}
    <div data-slot="actions" class="flex items-center justify-end gap-inside">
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
      <div class="flex-none">
        <ActRow
          likely={{
            disabled: !title.trim(),
            label: "Add task",
            pending,
            pendingLabel: "Adding…",
            type: "submit",
          }}
          other={{ label: "Cancel", onclick: close }}
          size="default"
        />
      </div>
    </div>
  </form>
{:else if primary}
  <Button {primary} onclick={start}>
    <IconPlus />
    <span>Add task</span>
  </Button>
{:else}
  <Button align="row" onclick={start} tone="muted" size="sm" variant="ghost">
    <IconPlus />
    <span>Add task</span>
  </Button>
{/if}
