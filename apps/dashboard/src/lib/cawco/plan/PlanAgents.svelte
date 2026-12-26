<script lang="ts">
  /** Whose sessions are on a task, each by its agent's mark, held still: what they do, or that they have gone quiet, stands with them elsewhere. One that ended is said by the task's own mark. */
  import { AgentMark } from "#lib/components/ui/agent-mark/index.js";
  import { sessionAgentMark } from "../session-status";
  import type { PlanTask } from "./plan-line";

  let { task }: { task: PlanTask } = $props();

  const sessions = $derived([
    ...task.workers.flatMap((one) => (one.ended ? [] : [one.id])),
    ...task.todos.flatMap((todo) =>
      todo.session && todo.state !== "done" ? [todo.session] : []
    ),
  ]);
</script>

{#if sessions.length > 0}
  <span class="flex flex-none items-center gap-inside self-center">
    {#each sessions as id (id)}
      {const mark = $derived(sessionAgentMark(id))}
      <AgentMark
        agent={mark.agent ?? ""}
        bare
        size="dot"
        state={mark.state}
        still
      />
    {/each}
  </span>
{/if}
