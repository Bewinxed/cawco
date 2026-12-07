<script lang="ts" module>
  import { noteReferenceArtifacts } from "#lib/cawco/reference-stand-in.js";
  import { CHIP_IDS, SESSIONS, seedParts } from "./fleet";
  import { answerResults, RESULT_ITEMS } from "./result-fixtures";

  // The parts' fleet, its hub's answers for the things the chips name (and
  // what finished work made), and the artifacts a fixture's words name,
  // once a page.
  seedParts();
  answerResults();
  noteReferenceArtifacts();
</script>

<script lang="ts">
  /**
   * Every inline chip a conversation draws, each in a line of an agent's
   * words as the transcript draws them (MessageBody), on the session pane's
   * ground, light beside dark: one line to a kind of `cawco:` reference,
   * named by its kind on the line's start, over the parts' fleet.
   */
  import MessageBody from "#lib/cawco/MessageBody.svelte";
  import { provideMarkdownFleet } from "#lib/cawco/markdown-fleet.js";
  import { liveMarkdown } from "#lib/cawco/markdown-live.js";
  import { standOnPane } from "#lib/components/ui/elevated/index.js";
  import SchemePair from "./SchemePair.svelte";

  provideMarkdownFleet(() => liveMarkdown);
  standOnPane();

  const ref = (kind: string, id: string, label: string) =>
    `[${label}](cawco:${kind}/${id})`;

  const LINES = [
    {
      kind: "Session",
      words: `${ref("session", SESSIONS.working, "Move the sidebar")} is still working, and ${ref("session", SESSIONS.failed, "Reconcile the ledger export")} failed overnight.`,
    },
    {
      kind: "Machine",
      words: `It runs on ${ref("machine", CHIP_IDS.machine, "build-box")}; ${ref("machine", CHIP_IDS.machineAway, "nimbus-build-02")} is away.`,
    },
    {
      kind: "Project",
      words: `Both belong to ${ref("project", CHIP_IDS.project, "cockpit")}.`,
    },
    {
      kind: "File",
      words: `The fix belongs in ${ref("file", CHIP_IDS.file, "migration-check.ts")}, not the hub.`,
    },
    {
      kind: "Task",
      words: `It's tracked as ${ref("task", CHIP_IDS.task, "the copy task")}.`,
    },
    {
      kind: "To-do",
      words: `Next is ${ref("todo", CHIP_IDS.todo, "run the check on the copy")}.`,
    },
    {
      kind: "Plan",
      words: `Here is ${ref("plan", CHIP_IDS.plan, "the plan")} for tonight.`,
    },
    {
      kind: "Step",
      words: `I'm on ${ref("step", CHIP_IDS.step, "the copy step")} now.`,
    },
    {
      kind: "Artifact",
      words: `I made ${ref("artifact", "art-page", "Release health")}, ${ref("artifact", "art-preview", "the phone preview")}, ${ref("artifact", "art-canvas", "the sign-in canvas")} and ${ref("artifact", "art-component", "the chips")}.`,
    },
    {
      kind: "Pin",
      words: `Your pin ${ref("pin", "art-page/2", "the heading")} is answered.`,
    },
    {
      kind: "Change",
      words: `Then ${ref("change", "art-page/h1", "the heading changed")} in the update.`,
    },
    {
      kind: "Decision",
      words: `Pick on ${ref("decision", "art-page/head", "Which head fits the phone page")} first.`,
    },
    {
      kind: "Routine",
      words: `${ref("routine", CHIP_IDS.routine, "The nightly check")} runs it every night.`,
    },
    {
      kind: "Workspace",
      words: `The copy is in ${ref("workspace", CHIP_IDS.workspace, "the hub-copy workspace")}.`,
    },
    {
      kind: "Commit",
      words: `It landed as ${ref("commit", CHIP_IDS.commit, "Copy the hub's database first")}, and ${ref("commit", `${RESULT_ITEMS.pull}/9b1d7e4`, "Keep the ledger cursor")} is pushed.`,
    },
    {
      kind: "Pull request",
      words: `Review ${ref("change-request", `${RESULT_ITEMS.pull}/https://github.com/robinvale/cockpit/pull/482`, "Keep the ledger cursor across a hub restart")} before it merges.`,
    },
    {
      kind: "Post",
      words: `The announcement went out as ${ref("message", `${RESULT_ITEMS.post}/https://x.com/cawco/status/1997301146829310311`, "the release post")}.`,
    },
    {
      kind: "Release",
      words: `${ref("release", `${RESULT_ITEMS.deploy}/https://vercel.com/robinvale/cockpit-dashboard/8KJ2mQ`, "The production deploy")} failed at its build.`,
    },
  ];
</script>

<SchemePair>
  {#snippet children()}
    <dl
      class="level-pane m-0 grid min-w-0 grid-cols-auto-fluid items-baseline gap-x-space-4 gap-y-space-3 bg-(--ground) p-space-6"
    >
      {#each LINES as line (line.kind)}
        <dt class="type-meta text-tx-2">{line.kind}</dt>
        <dd class="m-0 min-w-0">
          <MessageBody at="inline-chips-{line.kind}" source={line.words} />
        </dd>
      {/each}
    </dl>
  {/snippet}
</SchemePair>
