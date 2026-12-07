<script lang="ts">
  /**
   * A task's facts as TaskPane's head says them once the task is read,
   * after its id: its stage, a picker offering the moves the project's
   * stages allow from it (the rest listed, disabled, so the stages read in
   * order), Working or Queued, its dates, and its labels at the line's end.
   */
  import { Badge } from "#lib/components/ui/badge/index.js";
  import { Facts } from "#lib/components/ui/facts/index.js";
  import * as Select from "#lib/components/ui/select/index.js";
  import { IconNeedsYou, IconWorking } from "#lib/icons.js";
  import { formatDistanceToNow, formatTimestamp } from "#lib/utils/time.js";
  import { type StagesView, stageLabel, type TaskView } from "../project-tasks";

  let {
    task,
    stages,
    allowed,
    moving,
    live,
    queued,
    onmove,
  }: {
    task: TaskView;
    stages: StagesView;
    /** The stages it may move to from where it is. */
    allowed: Set<string>;
    /** A move is on its way to the hub. */
    moving: boolean;
    /** A session works on it. */
    live: boolean;
    /** A session waits to start on it. */
    queued: boolean;
    onmove: (stage: string) => void;
  } = $props();

  const when = (at: number) => new Date(at).toLocaleString();
</script>

<span class="flex min-w-0 flex-auto flex-wrap items-center gap-space-2">
  <Select.Root
    disabled={moving}
    onValueChange={onmove}
    type="single"
    value={task.stage}
  >
    <Select.Trigger aria-label="Stage">
      {stageLabel(task.stage)}
    </Select.Trigger>
    <Select.Content>
      {#each stages.stages as stage (stage.name)}
        <Select.Item
          disabled={stage.name !== task.stage && !allowed.has(stage.name)}
          label={stageLabel(stage.name)}
          value={stage.name}
        >
          <span>{stageLabel(stage.name)}</span>
          {#if stage.kind === "you"}
            <IconNeedsYou class="text-orange" />
          {/if}
        </Select.Item>
      {/each}
    </Select.Content>
  </Select.Root>
  {#if live}
    <Badge icon={IconWorking} variant="live"><span>Working</span></Badge>
  {:else if queued}
    <Badge variant="secondary"><span>Queued</span></Badge>
  {/if}
  <Facts line="one">
    <span
      >Created <time
        datetime={new Date(task.createdAt).toISOString()}
        title={when(task.createdAt)}
        >{formatTimestamp(new Date(task.createdAt))}</time
      ></span
    >
    <span
      >Updated <time
        datetime={new Date(task.updatedAt).toISOString()}
        title={when(task.updatedAt)}
        >{formatDistanceToNow(new Date(task.updatedAt))}</time
      ></span
    >
  </Facts>
  {#if task.labels.length > 0}
    <!-- Its labels, as the board's card draws them: facts at the
         line's end, never a row of their own. -->
    <span class="flex flex-wrap gap-space-1 ms-auto">
      {#each task.labels as label (label)}
        <Badge variant="secondary"><span>{label}</span></Badge>
      {/each}
    </span>
  {/if}
</span>
