<script lang="ts">
  /**
   * Decision rules' and Decisions' pieces: a project's decision rules bar and
   * head, Kinds of choice's kinds, a member's record, the decision
   * pages' list and a decided page's record, each drawn on mock records
   * shaped like the hub's (Cawco-Dev's fleet as decides/preview holds it);
   * and the frames a page stands in, whose page is anyone's: a decision
   * page's own frame on the Decisions tab, and a live screen or a
   * component's picture in a card's well on the page itself, each well
   * marked to take its frame's height.
   */
  import type { Kind } from "@cawco/core/decides";
  import {
    type DecisionPageSummary,
    decisionOption,
    type RecordCard,
  } from "@cawco/core/decisions";
  import { HOUR_MS } from "@cawco/core/time";
  import { untrack } from "svelte";
  import { WhoDecides } from "#lib/cawco/decides/decides.svelte.js";
  import type { MemberRecord } from "#lib/cawco/decides/decides-client.js";
  import KindList from "#lib/cawco/decides/KindList.svelte";
  import MemberRecordLines from "#lib/cawco/decides/MemberRecordLines.svelte";
  import {
    facts,
    fleetRoutes,
    kinds,
    members,
    project,
  } from "#lib/cawco/decides/preview/records.js";
  import {
    harnesses,
    records,
    skills,
    types,
  } from "#lib/cawco/decides/preview/setup-records.js";
  import Roster from "#lib/cawco/decides/Roster.svelte";
  import WhoCrumbs from "#lib/cawco/decides/WhoCrumbs.svelte";
  import WhoHead from "#lib/cawco/decides/WhoHead.svelte";
  import DecisionGroups from "#lib/cawco/decisions/views/DecisionGroups.svelte";
  import RecordGrid from "#lib/cawco/decisions/views/RecordGrid.svelte";
  import {
    CAPTURE_PAGE,
    MOCK_PICTURE,
  } from "#lib/components/ui/skeleton/fixtures/skeleton-pieces.svelte";
  import Piece from "../Piece.svelte";

  /** The moment the records were answered: 2026-10-31 17:00 UTC. */
  const NOW = Date.UTC(2026, 9, 31, 17);

  /** Decision rules' state holding `fleetKinds`, every kind following the fleet. */
  const whoWith = (fleetKinds: Kind[]): WhoDecides => {
    const who = new WhoDecides("cawco-dev");
    const routes = {
      ...fleetRoutes,
      ...Object.fromEntries(
        fleetKinds
          .filter((kind) => fleetRoutes[kind.id] === undefined)
          .map((kind) => [kind.id, "advisor"])
      ),
    };
    who.read = {
      state: "read",
      fleet: {
        members,
        kinds: fleetKinds,
        routes,
        pictures: {},
        harnesses,
        skills,
        connections: { slack: false, email: false },
      },
      table: {
        routes,
        from: Object.fromEntries(
          fleetKinds.map((kind) => [kind.id, "fleet" as const])
        ),
        problems: [],
        yours: [],
      },
      types,
    };
    return who;
  };

  /** A busy month's record: decided, its last, taken back, waiting and its month. */
  const busy: MemberRecord = records["design-reviewer"] ?? {
    caw: null,
    decided: 1284,
    lastAt: "2026-10-31T14:02:00.000Z",
    takenBack: 17,
    waiting: 2,
    spendUsd: 1342.5,
  };

  /** Two rows alike: Approach, twice. */
  const approach = kinds.find((kind) => kind.id === "approach") ?? kinds[0];
  const kindsWho = untrack(() =>
    whoWith(
      approach
        ? [approach, { ...approach, id: "approach-again", position: 7 }]
        : []
    )
  );
  const named = (ids: string[]) => ids;

  /** The Advisor's card alone, holding its two kinds: the roster's item. */
  const advisor = members.filter((member) => member.id === "advisor");

  /** Two pages alike, each waiting on his picks. */
  const waiting = (name: string): DecisionPageSummary => ({
    name,
    title: "How the release notes reach people outside the fleet",
    artifactId: "8c1f2a90-5d3e-4b7a-9f61-2e0c4d8b7a15",
    state: "picking",
    cards: 5,
    picked: 2,
    decided: 0,
    notes: 1,
    tasks: 0,
    updatedAt: NOW - 3 * HOUR_MS,
    waits: null,
    writer: null,
    after: [{ name: "release-cadence", title: "Release cadence" }],
    unlocks: [
      { name: "changelog-format", title: "Changelog format" },
      { name: "announce-channels", title: "Where releases are announced" },
    ],
    questions: [],
    answers: [],
  });
  const pages = [waiting("release-notes"), waiting("release-notes-copy")];

  /** Two settled cards, one with a task filed from it. */
  const card = (id: string, task: boolean): RecordCard => ({
    id,
    question: "Where do the release notes live once a version ships?",
    at: "2026-10-12T09:30:00.000Z",
    chosen: ["site"],
    options: [
      {
        id: "site",
        keycap: 1,
        label: "On the docs site, one page per version",
        next: "Each version's notes get their own address. One more page to publish per release.",
        recommended: true,
      },
      {
        id: "repo",
        keycap: 2,
        label: "In CHANGELOG.md in the repository",
        next: "The notes stay beside the code. People outside the repository rarely find them.",
        recommended: false,
      },
    ].map(decisionOption),
    why: "People who install the app never open the repository, so the notes go where they already read the docs.",
    note: "",
    dials: [],
    mockup: null,
    still: null,
    tasks: task ? ["tsk-412"] : [],
  });
  const cards = [card("where", true), card("when", false)];
</script>

<Piece name="decisions-who-crumbs">
  <WhoCrumbs href="/project/cawco-dev" name={project} />
</Piece>
<Piece name="decisions-who-head">
  <WhoHead asking={false} name={project} onputback={() => undefined} own={[]} />
</Piece>
<Piece name="decisions-kinds">
  <div class="@container/kinds">
    <KindList {named} who={kindsWho} />
  </div>
</Piece>
<!-- One member's card, the roster's grid item: the narrowest line holds one
     card as narrow as its column's least (70 steps). -->
<Piece name="decisions-roster-member" narrowest={280}>
  <Roster
    asking={null}
    cols="grid-cols-1"
    facts={(member) => facts[member.id] ?? null}
    fault={null}
    {fleetRoutes}
    {kinds}
    members={advisor}
    onhand={() => Promise.resolve(false)}
    onputback={() => Promise.resolve(false)}
    own={[]}
    {project}
    routes={fleetRoutes}
  />
</Piece>
<Piece name="decisions-member-record">
  <MemberRecordLines now={NOW} projectId="cawco-dev" record={busy} />
</Piece>
<Piece name="decisions-list">
  <div class="@container/decisions">
    <DecisionGroups
      hrefOf={(name) => `/project/cawco-dev?view=decisions&page=${name}`}
      now={NOW}
      onclear={() => undefined}
      onopen={() => undefined}
      {pages}
      projectId="cawco-dev"
      query=""
    />
  </div>
</Piece>
<Piece name="decisions-record">
  <RecordGrid
    {cards}
    hrefOf={(task) => `/project/cawco-dev?task=${task}`}
    onopentask={() => undefined}
    taskOf={(id) =>
      id === "tsk-412"
        ? { kind: null, title: "Publish each version's notes on the docs site" }
        : undefined}
  />
</Piece>

<!-- A decision page live in its frame, edge to edge in the Decisions tab
     (PageFrame). -->
<Piece name="decisions-page">
  <img
    class="block h-40 w-full object-cover"
    alt="How the release notes reach people outside the fleet"
    data-bones-stretch
    src={MOCK_PICTURE}
  />
</Piece>
<!-- A card's live screen or component picture in its well, at its frame's
     corner and hairline (decisions/host Preview and Canvas). -->
<Piece name="decisions-embed">
  <img
    class="block h-40 w-full rounded-xs object-cover outline-1 -outline-offset-1 outline-image-edge"
    alt={CAPTURE_PAGE.title}
    data-bones-stretch
    src={MOCK_PICTURE}
  />
</Piece>
