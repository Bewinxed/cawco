<script lang="ts" module>
  import type { ViewTask } from "@cawco/core/views";
  import type { TaskSummary } from "#lib/cawco/project-tasks.js";

  /** A moment fixed for every mock time: the fixture reads no clock. */
  const AT = Date.UTC(2026, 10, 24, 9, 30);

  /** A card on the board as its column draws it; two alike make the column's fixture. */
  const card = (id: string): TaskSummary => ({
    archivedAt: null,
    attempts: [],
    builtOn: [],
    closeReason: null,
    completedAt: null,
    createdAt: AT,
    createdBy: null,
    droppedAt: null,
    duplicateOf: null,
    fields: {},
    foundIn: null,
    heldBy: null,
    id,
    kind: "active",
    labels: [],
    lastAttemptFailed: false,
    lastAttemptStopped: false,
    links: [],
    liveAttempt: false,
    needsYou: false,
    number: 41,
    outputs: [],
    partOf: null,
    parts: [],
    path: `tasks/${id}.md`,
    problem: null,
    queuedStart: false,
    rank: null,
    ready: true,
    stage: "Doing",
    startedAt: AT,
    startProblem: null,
    title: "Put the postcode first on the checkout's address step",
    todos: { done: 2, total: 5 },
    type: null,
    unblocks: [],
    updatedAt: AT,
    updatedBy: null,
    waits: [],
    waitsOn: [],
  });

  const MARKDOWN = `## Release checklist

The hub ships from \`main\` once every check below is green and the changelog names each change a person will notice.

- Run the migration check on a copy of last night's database.
- Build the binary for Linux and macOS, and smoke-test each on a fresh machine.
- Write the release notes: what changed, what to do after updating, and what is known to be broken.`;

  /** The Calendar's week: a fixed one, its tasks placed on it by their `due`. */
  const WEEK = new Date(Date.UTC(2026, 9, 12, 9, 0));
  const dated = (
    id: string,
    title: string,
    due: string,
    kind: ViewTask["kind"]
  ): ViewTask => ({
    dates: { due: Date.parse(due) },
    fields: { due },
    id,
    kind,
    labels: [],
    liveAttempt: false,
    needsYou: kind === "you",
    number: Number(id.slice(4)),
    rank: null,
    stage: "Doing",
    title,
    todos: { done: 0, total: 0 },
    type: null,
    waits: [],
  });
  const DATED: ViewTask[] = [
    dated(
      "tsk-41",
      "Postcode lookup on the address step",
      "2026-10-13T10:00:00Z",
      "active"
    ),
    dated("tsk-44", "Review the checkout copy", "2026-10-14T14:00:00Z", "you"),
    dated("tsk-47", "Ship the address step", "2026-10-16", "done"),
  ];

  const TEXT = `[hub]
listen = "0.0.0.0:3455"
data = "~/.cawco/hub"

[hub.backups]
every = "6h"
keep = 28
to = "/mnt/backup/cawco"`;
</script>

<script lang="ts">
  /**
   * The project page's pieces: the board's column and the empty board, a
   * setup draft's column, a folder file's words, every section of the
   * Settings view, and the tie setup's picks.
   */
  import { settingsViewWords } from "@cawco/core/words/settings-view";
  import Markdown from "#lib/cawco/Markdown.svelte";
  import CawEmptyBoard from "#lib/cawco/project/CawEmptyBoard.svelte";
  import CawSeat from "#lib/cawco/project/CawSeat.svelte";
  import type { SeatedLead } from "#lib/cawco/project/caw-lead.svelte.js";
  import DraftColumn from "#lib/cawco/project/DraftColumn.svelte";
  import AccountColumn from "#lib/cawco/project/settings/AccountColumn.svelte";
  import { stageArgs } from "#lib/cawco/project/settings/fixtures/stage-args.js";
  import PlacesList from "#lib/cawco/project/settings/PlacesList.svelte";
  import RepoGit from "#lib/cawco/project/settings/RepoGit.svelte";
  import SessionReview from "#lib/cawco/project/settings/SessionReview.svelte";
  import TasksEnter from "#lib/cawco/project/settings/TasksEnter.svelte";
  import TieOptions from "#lib/cawco/project/settings/TieOptions.svelte";
  import WhatWaits from "#lib/cawco/project/settings/WhatWaits.svelte";
  import TaskColumn from "#lib/cawco/tasks/TaskColumn.svelte";
  import ViewCalendar from "#lib/cawco/views/ViewCalendar.svelte";
  import Piece from "../Piece.svelte";

  const none = () => undefined;
  const settings = stageArgs("At rest");
  const record = { ...settings.record, asOf: new Date(AT).toISOString() };

  /** Caw seated over an empty board, at rest. */
  const lead: SeatedLead = {
    anchor: null,
    holds: true,
    inPanel: false,
    open: false,
    seat: () => none,
    sentence: "Caw is idle.",
    shown: true,
    status: "idle",
  };
</script>

<Piece name="projects-board-column">
  <TaskColumn
    cards={[card("t-41"), card("t-42")]}
    hrefOf={(id) => `/projects/lantern-web?task=${id}`}
    kind="active"
    label="Doing"
    onopen={none}
  />
</Piece>

{#snippet cawAt80()}
  <div class="grid justify-items-center">
    <CawSeat
      {lead}
      projectId="lantern-web"
      projectName="Lantern web"
      size={80}
    />
  </div>
{/snippet}

<!-- The Calendar tab: a fixed week, so every capture draws the same. -->
<Piece name="projects-calendar">
  <ViewCalendar field="due" onopen={none} tasks={DATED} today={WEEK} />
</Piece>

<Piece name="projects-empty-board">
  <CawEmptyBoard
    line="Tell Caw what to do: the tasks Caw files move through To do, Doing, Review and Done. One waiting on you shows in Review."
    onsuggestion={none}
    open={false}
    seat={cawAt80}
    suggestions={[
      {
        glyph: "brief",
        text: "Write a brief for the checkout redesign",
        place: "board",
        reason: null,
      },
      {
        glyph: "bug",
        text: "Find why the address step drops shoppers",
        place: "board",
        reason: null,
      },
      {
        glyph: "explore",
        text: "Explore three ways to show delivery slots",
        place: "board",
        reason: null,
      },
    ]}
  />
</Piece>

<Piece name="projects-draft-column">
  <DraftColumn
    at={1}
    delegates={[
      {
        id: "builder",
        name: "Builder",
        brief: "Builds the change the task describes and lands it on main.",
      },
    ]}
    of={4}
    onchange={none}
    onmove={none}
    onremove={none}
    stage={{ name: "Doing", kind: "active" }}
  />
</Piece>

<Piece name="projects-folder-file-markdown">
  <Markdown source={MARKDOWN} />
</Piece>
<Piece name="projects-folder-file-text">
  <pre
    class="m-0 type-code wrap-anywhere whitespace-pre-wrap text-tx"
    data-slot="text">{TEXT}</pre>
</Piece>

<Piece name="projects-settings-tasks">
  <TasksEnter {...settings} {record} onsync={none} syncing={false} />
</Piece>
<Piece name="projects-settings-places">
  <PlacesList {...settings} {record} />
</Piece>
<Piece name="projects-settings-git">
  <RepoGit {...settings} {record} />
</Piece>
<Piece name="projects-settings-account">
  <AccountColumn {...settings} {record} />
</Piece>
<Piece name="projects-settings-waits">
  <WhatWaits {...settings} onreread={none} {record} />
</Piece>
<Piece name="projects-settings-review">
  <SessionReview {...settings} {record} />
</Piece>

<Piece name="projects-tie-connections">
  <TieOptions
    labelledby="tie-connections"
    onpick={none}
    options={[
      {
        id: "Lantern GitHub",
        name: "Lantern GitHub",
        account: "lantern-studio",
      },
      { id: "Mara GitHub", name: "Mara GitHub", account: "mara-dev" },
    ]}
    value="Lantern GitHub"
  />
</Piece>
<Piece name="projects-tie-teams">
  <TieOptions
    labelledby="tie-teams"
    onpick={none}
    options={[
      { id: "LAN", name: "Lantern Web (LAN)" },
      { id: "ENG", name: "Platform (ENG)" },
      { id: "DES", name: "Design Systems (DES)" },
    ]}
    value="LAN"
  />
</Piece>
<Piece name="projects-tie-boards">
  <TieOptions
    labelledby="tie-boards"
    onpick={none}
    options={[
      { id: "__none__", name: settingsViewWords.tasks.githubProjectNone },
      { id: "proj-7", name: "Lantern roadmap" },
      { id: "proj-12", name: "Q4 launch" },
    ]}
    value="proj-7"
  />
</Piece>
