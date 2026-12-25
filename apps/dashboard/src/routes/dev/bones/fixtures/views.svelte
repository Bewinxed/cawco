<script lang="ts" module>
  import { HOUR_MS, MINUTE_MS } from "@cawco/core/time";
  import type { ListedVersion } from "#lib/cawco/config/PreviousVersions.svelte";
  import type {
    Routine,
    RoutineRun,
    RoutinesPage,
  } from "#lib/cawco/routines/routines-api.js";

  /**
   * The views area's pieces with mock data: a project's routines page, a
   * skill's kept versions, a marketplace's listing, a Configure section's
   * rows, an editor's sections and an editor whole. Every time is counted
   * from one fixed moment, so the page draws the same every time.
   */
  const NOW = Date.UTC(2026, 10, 30, 12, 0, 0);
  const PROJECT = { id: "70ac3d41", name: "Cawco-Dev" };

  const run = (id: string, ago: number): RoutineRun => ({
    attempt: 1,
    endedAt: NOW - ago + 6 * MINUTE_MS,
    filed: null,
    id,
    instanceId: null,
    outcome: "delivered",
    output: "Proposed folding two lines of decisions.md.",
    place: null,
    reason: null,
    slot: String(NOW - ago),
    startedAt: NOW - ago,
    state: "ended",
    usd: 0.42,
    verdict: null,
    workItemId: null,
  });

  /** Daily at 06:00: its next week's runs. */
  const DAILY = Array.from(
    { length: 7 },
    (_, day) => NOW + 18 * HOUR_MS + day * 24 * HOUR_MS
  );

  /** One routine, twice alike: the ledger's two rows. */
  const routine = (id: string): Routine => ({
    budget: null,
    check: null,
    condition: null,
    createdAt: NOW - 30 * 24 * HOUR_MS,
    createdBy: "hub",
    dailyCapUsd: null,
    delegateType: null,
    disabledReason: null,
    expiresAt: null,
    keep: true,
    lands: "main",
    lastSlot: null,
    madeIn: null,
    madeWhy: null,
    mode: null,
    projectId: PROJECT.id,
    timeZone: "Europe/London",
    id,
    name: "Unused skills and servers",
    cron: "0 6 * * *",
    enabled: true,
    target: "trim",
    prompt:
      "Proposes unlisting the skills and servers no session called in 30 days.",
    nextRuns: DAILY,
    nextRunsCut: false,
    nextSlot: DAILY[0] ?? NOW,
    schedule: {
      cron: "0 6 * * *",
      nextAt: DAILY[0] ?? NOW,
      timeZone: "Europe/London",
      words: "At 06:00, every day (Europe/London)",
    },
    runs: [run(`${id}-1`, 5 * HOUR_MS)],
    runsTotal: 1,
  });

  const page = (routines: Routine[]): RoutinesPage => ({
    actions: [],
    actionsMore: 0,
    polls: [],
    relays: [],
    routes: [],
    routines,
    trimOffered: false,
  });

  const ROUTINES = page([routine("curator-a"), routine("curator-b")]);
  const NO_ROUTINES = page([]);

  /** A skill's kept versions: two alike. */
  const VERSION: Omit<ListedVersion, "id"> = {
    createdAt: "2026-11-24T16:42:00.000Z",
    hash: "9f3c2a7e81d4b6c05e2f",
    name: "release-notes",
    source: "fleet",
  };
  const VERSIONS: ListedVersion[] = [
    { ...VERSION, id: 41 },
    { ...VERSION, id: 40 },
  ];

  /** A marketplace's plugins: two alike. */
  const PLUGIN = {
    name: "commit-commands",
    version: "1.4.2",
    category: "Development",
    description:
      "Commit, push and open a pull request from a session, with messages written from the staged diff.",
  };
</script>

<script lang="ts">
  import { ProjectBlocks } from "#lib/cawco/blocks/arrangement.svelte.js";
  import Choice from "#lib/cawco/config/Choice.svelte";
  import EditorFrame from "#lib/cawco/config/EditorFrame.svelte";
  import EditorHead from "#lib/cawco/config/EditorHead.svelte";
  import EditorSection from "#lib/cawco/config/EditorSection.svelte";
  import { EditorForm } from "#lib/cawco/config/editor-form.svelte.js";
  import Field from "#lib/cawco/config/Field.svelte";
  import PreviousVersions from "#lib/cawco/config/PreviousVersions.svelte";
  import ReadingWell from "#lib/cawco/config/ReadingWell.svelte";
  import RowList from "#lib/cawco/config/RowList.svelte";
  import SectionRow from "#lib/cawco/config/SectionRow.svelte";
  import SwitchField from "#lib/cawco/config/SwitchField.svelte";
  import {
    RESTING_LEAD,
    sitDownNowhere,
  } from "#lib/cawco/project/caw-lead.fixture.js";
  import RoutinesBoard from "#lib/cawco/views/RoutinesBoard.svelte";
  import { Input } from "#lib/components/ui/input/index.js";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import { Well } from "#lib/components/ui/well/index.js";
  import { IconBolt, IconEye, IconPlain } from "#lib/icons.js";
  import MarketplaceListing from "../../../(app)/config/skills/MarketplaceListing.svelte";
  import Piece from "../Piece.svelte";

  const blocks = new ProjectBlocks(
    () => PROJECT.id,
    () => []
  );
  const read = () => Promise.resolve();
  const form = new EditorForm(
    "/config/rules",
    { drop: () => undefined },
    { mark: () => undefined }
  );
  const HUE = "var(--color-label-yellow)";
</script>

<!-- The empty page draws no starter chips: they are the project's own,
     their count and words unknown until it is read. -->
{#snippet routines(shown: RoutinesPage)}
  <RoutinesBoard
    {blocks}
    canTalk
    lead={RESTING_LEAD}
    now={NOW}
    page={shown}
    project={PROJECT}
    {read}
    sitDown={sitDownNowhere}
    suggestions={[]}
    askCaw={async () => undefined}
    viewItems={{}}
  />
{/snippet}

{#snippet sections()}
  <ReadingWell
    text="When a session writes “should work” in a message, reply “Run it and say what it printed.”"
  />
  <EditorSection hue={HUE} icon={IconEye} label="What to watch for">
    <p data-slot="note" class="type-meta max-w-measure text-tx-2">
      CawCo reads what a session writes, not what you write to it.
    </p>
    <Choice
      label="Match"
      onchange={() => undefined}
      options={[
        { value: "phrase", label: "A phrase" },
        { value: "regex", label: "A regular expression" },
        { value: "meaning", label: "Meaning" },
      ]}
      value="phrase"
    />
    <Field id="bones-pattern" label="Phrase">
      <Input id="bones-pattern" value="should work" />
    </Field>
    <SwitchField id="bones-case" label="Case sensitive" />
  </EditorSection>
  <EditorSection hue={HUE} icon={IconPlain} label="What CawCo sends back">
    <Field id="bones-reply" label="Reply">
      <Textarea
        id="bones-reply"
        rows={3}
        value="Run it and say what it printed, before you call it done."
      />
    </Field>
  </EditorSection>
{/snippet}

<Piece name="views-routines">{@render routines(ROUTINES)}</Piece>
<Piece name="views-routines.empty">{@render routines(NO_ROUTINES)}</Piece>

<Piece name="views-skill-versions">
  <PreviousVersions
    onrestore={() => undefined}
    restoreFailed={null}
    restoring={null}
    versions={VERSIONS}
  />
</Piece>
<Piece name="views-skill-versions.empty">
  <PreviousVersions
    onrestore={() => undefined}
    restoreFailed={null}
    restoring={null}
    versions={[]}
  />
</Piece>

<Piece name="views-marketplace-listing">
  <MarketplaceListing
    busy={{}}
    installed={() => false}
    installFailed={{}}
    marketplace="claude-plugins-official"
    oninstall={() => undefined}
    plugins={[PLUGIN, PLUGIN]}
  />
</Piece>
<Piece name="views-marketplace-listing.empty">
  <MarketplaceListing
    busy={{}}
    installed={() => false}
    installFailed={{}}
    marketplace="claude-plugins-official"
    oninstall={() => undefined}
    plugins={[]}
  />
</Piece>

<Piece name="views-config-rows">
  <RowList label="Skills">
    <SectionRow
      hue="var(--color-label-purple)"
      icon={IconBolt}
      meta={["v2.1.0", "14 KB", "on every machine"]}
      name="release-notes"
    />
    <SectionRow
      hue="var(--color-label-purple)"
      icon={IconBolt}
      meta={["v0.9.3", "6 KB", "on build-box and cloud-runner"]}
      name="effect-ts"
    />
    <SectionRow
      hue="var(--color-label-purple)"
      icon={IconBolt}
      meta={["3f9a1c2", "9 KB", "on every machine"]}
      name="svelte-house-rules"
    />
  </RowList>
</Piece>

<!-- Its reply's field fits its words a frame after its width changes
     (autosize), so it is read once that frame has landed. -->
<Piece name="views-editor-sections" settle>
  <div class="flex flex-col gap-groups">{@render sections()}</div>
</Piece>

<Piece name="views-editor" settle>
  <div class="flex flex-col">
    <EditorFrame
      deleteLabel="Delete rule"
      oncancel={() => undefined}
      ondelete={() => undefined}
      onsubmit={() => undefined}
      saveLabel="Save changes"
      saving={false}
      title="Call out unproven claims"
    >
      {#snippet header()}
        <EditorHead
          duplicate={undefined}
          enabled
          {form}
          label="Rule name"
          name="Call out unproven claims"
          off="Off, it watches nothing"
          on="Watching every session it applies to"
          placeholder="Name this rule"
          problem={undefined}
          switchId="bones-rule-enabled"
        />
      {/snippet}
      {@render sections()}
    </EditorFrame>
  </div>
</Piece>

<!-- A view's frame: what it draws is the project's own program, so its
     skeleton is the well it stands in, as tall as its place gives it
     (`data-bones-stretch`, SkeletonOf's `fill`). -->
<Piece name="views-frame">
  <div class="flex h-40 flex-col" data-bones-stretch>
    <Well class="flex-auto" flush look="lane"><span></span></Well>
  </div>
</Piece>
