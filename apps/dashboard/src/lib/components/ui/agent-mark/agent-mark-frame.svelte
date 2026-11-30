<script lang="ts">
  /**
   * The kit's AgentMark in a frame of its own (its states file's): every
   * agent in one state, at the agent list's size and at a transcript row's
   * size beside its name.
   */
  import { AGENT_MARKS, AgentMark, type AgentMarkState } from "./index.js";

  let { state = "idle" }: { state?: AgentMarkState } = $props();

  /** Each agent and the name a row says beside it; the last has no mark of its own. */
  const AGENTS: { key: string; name: string }[] = [
    ...AGENT_MARKS.map((key) => ({
      key,
      name: {
        caw: "Caw",
        claude: "Claude",
        codex: "Codex",
        opencode: "OpenCode",
        pi: "Pi",
        gemini: "Gemini",
      }[key],
    })),
    { key: "heron", name: "Heron" },
  ];
</script>

<div class="flex flex-col gap-space-4">
  <div class="flex flex-wrap gap-space-3">
    {#each AGENTS as one (one.key)}
      <AgentMark agent={one.key} size="list" {state} />
    {/each}
  </div>
  <div class="flex flex-wrap gap-x-space-6 gap-y-space-3">
    {#each AGENTS as one (one.key)}
      <span class="mark-line flex items-center gap-space-2 type-label">
        <AgentMark agent={one.key} {state} />
        <span>{one.name}</span>
      </span>
    {/each}
  </div>
</div>
