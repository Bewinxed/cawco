/**
 * The fleet the quick look's states file stands on (QuickLook.stories.ts):
 * three projects' sessions, one in each state a quick look has to answer (it
 * asked, it waits for a yes, it is at work, it finished, it failed, a
 * delegate of it asked), written into the stores as the hub's reads and
 * frames would write them, and each session's transcript as the hub answers
 * it.
 */
import type { PermissionRequestFrame } from "@cawco/core/frames";
import { DAY_MS, HOUR_MS, MINUTE_MS } from "@cawco/core/time";
import type {
  TranscriptBlock,
  TranscriptPage,
} from "@cawco/core/transcript-types";
import { HttpResponse, http } from "msw";
import {
  type Doing,
  idOf,
  MACHINES,
  project,
  rowOf,
  type Seed,
  type SeedProject,
  standFleet,
} from "./sidebar-fixture";
import { takePermissionRequest } from "./stores/asks.svelte";
import { takePulse } from "./stores/board.svelte";
import { takePermissionSettled } from "./stores/commands.svelte";
import { takeArtifactNeeds } from "./stores/needs.svelte";

const [STUDIO, BUILD] = MACHINES;

const PROJECTS: SeedProject[] = [
  ["p-tallyhouse", "Tallyhouse", null, BUILD],
  ["p-backoffice", "Back office", null, BUILD],
  ["p-fieldnotes", "Field notes", null, STUDIO],
];

/** The session a quick look opens on, by what it is doing. */
export const LOOKED_AT = {
  asked: idOf(2),
  approval: idOf(3),
  working: idOf(4),
  finished: idOf(5),
  failed: idOf(6),
  delegateAsked: idOf(7),
  several: idOf(10),
  tall: idOf(11),
} as const;
export type LookedAt = keyof typeof LOOKED_AT;

/** The one a story looks at, set by its `beforeEach`. */
export const looking: { at: LookedAt } = { at: "asked" };

const DELEGATE = idOf(20);
/** Under the one with several waiting. */
const PACKER = idOf(21);

const SESSIONS: Seed[] = [
  {
    n: 1,
    harness: "claude",
    title: "Split the invoice importer by supplier",
    project: "p-tallyhouse",
    doing: "working",
    ago: 2 * MINUTE_MS,
  },
  {
    n: 2,
    harness: "claude",
    title: "Move usage history out of the main database before 2.14 ships",
    project: "p-tallyhouse",
    doing: "thinking",
    ago: 6 * MINUTE_MS,
  },
  {
    n: 10,
    harness: "claude",
    title: "Get the 2.14 beta out to ten shops",
    project: "p-tallyhouse",
    doing: "thinking",
    ago: 8 * MINUTE_MS,
  },
  {
    n: 11,
    harness: "claude",
    title: "Plan the move to weekly releases",
    project: "p-backoffice",
    doing: "yours",
    ago: 20 * MINUTE_MS,
  },
  {
    n: 3,
    harness: "codex",
    title: "Rotate the staging signing key",
    project: "p-tallyhouse",
    doing: "thinking",
    ago: 11 * MINUTE_MS,
  },
  {
    n: 4,
    harness: "claude",
    title: "Find out why checkout slows down after 6 pm",
    project: "p-tallyhouse",
    doing: "working",
    ago: 24 * MINUTE_MS,
  },
  {
    n: 5,
    harness: "opencode",
    title: "Write the 2.14 release notes",
    project: "p-backoffice",
    doing: "yours",
    ago: 52 * MINUTE_MS,
  },
  {
    n: 6,
    harness: "pi",
    title: "Reconcile October’s ledger export with the bank file",
    project: "p-backoffice",
    doing: "failed",
    ago: 2 * HOUR_MS,
  },
  {
    n: 7,
    harness: "claude",
    title: "Redesign the supplier page",
    project: "p-tallyhouse",
    doing: "thinking",
    ago: 3 * HOUR_MS,
  },
  {
    n: 8,
    harness: "codex",
    title: "Offline drafts that survive a dead battery",
    project: "p-fieldnotes",
    doing: "read",
    ago: 5 * HOUR_MS,
  },
  {
    n: 9,
    harness: "claude",
    title: "Trim the photo upload to under two seconds",
    project: "p-fieldnotes",
    doing: "read",
    ago: DAY_MS + 3 * HOUR_MS,
  },
];

type Said =
  | [who: "user" | "assistant", minutes: number, words: string]
  | [
      who: "tool",
      minutes: number,
      tool: string,
      input: Record<string, unknown>,
      running?: true,
    ];

const SAID: Record<string, Said[]> = {
  [idOf(1)]: [
    [
      "user",
      31,
      "The importer has one 900-line file for eleven suppliers. Split it so a new supplier is one new file.",
    ],
    [
      "assistant",
      27,
      "Each supplier now has its own file with the same three steps: read, match, post. The shared parsing stays in one place.\n\nEight of the eleven are moved, and their invoices import exactly as before. Hartwell, Brightside and Osei & Sons are left; Hartwell sends two layouts, so I’m doing it last.",
    ],
    ["user", 9, "Good. Keep Hartwell’s old layout working until March."],
    [
      "assistant",
      2,
      "Hartwell will accept both layouts, and log a line each time the old one arrives, so you can see when it stops.",
    ],
  ],
  [LOOKED_AT.asked]: [
    [
      "user",
      74,
      "Usage history is half the main database. Move it into its own file before 2.14 ships, without losing a day.",
    ],
    [
      "assistant",
      70,
      "I’ll copy it across while the hub runs, check every day’s total against the old table, then switch the reads over.",
    ],
    [
      "tool",
      58,
      "Bash",
      { command: "bun run usage:copy --into data/usage.db --batch 5000" },
    ],
    [
      "tool",
      21,
      "Bash",
      { command: "bun run usage:compare --by day --since 2025-01-01" },
    ],
    ["tool", 12, "Edit", { file_path: "/srv/tallyhouse/src/usage/reads.ts" }],
    [
      "assistant",
      6,
      "The copy is done: 1.2 million rows, and all 724 daily totals match the old table. The usage page now reads from the new file and opens in 0.3 seconds, down from 1.4.\n\nThe old rows are still in the main database, where they take up 380 MB.",
    ],
  ],
  [LOOKED_AT.approval]: [
    ["user", 40, "Rotate the signing key on staging, then check webhooks."],
    [
      "tool",
      28,
      "Bash",
      { command: "openssl rand -hex 32 > .secrets/staging-signing-key" },
    ],
    ["tool", 19, "Bash", { command: "bun run webhooks:verify --local" }],
    [
      "assistant",
      11,
      "The new key signs and verifies on my side. Staging still has the old one, so I need to set it there. Both staging machines restart when I do, which takes about 20 seconds.",
    ],
  ],
  [LOOKED_AT.working]: [
    [
      "user",
      96,
      "Checkout gets slow every evening after 6. Find out why before you change anything.",
    ],
    [
      "tool",
      61,
      "Bash",
      { command: "bun run traces --route /checkout --from 17:00 --to 21:00" },
    ],
    ["tool", 44, "Read", { file_path: "/srv/tallyhouse/src/tax/rates.ts" }],
    [
      "assistant",
      24,
      "It isn’t traffic. Orders at 6 pm are about the same as at noon, but each checkout waits on the tax service, and that wait goes from 80 ms to 2.1 seconds at 18:02 every day.\n\nThat is when our nightly price sync starts. It asks the same tax service for a rate on all 41,000 products, one at a time, and the service lets us have ten requests open at once. The sync holds all ten until about 8:40, so a customer’s checkout queues behind it.\n\nTwo things would fix it. The sync can ask for rates by category, which is 212 requests rather than 41,000, or it can run at 3 am. I’m measuring the first one now against a copy of yesterday’s catalogue, because it also makes the sync itself finish in under a minute.",
    ],
    [
      "tool",
      1,
      "Bash",
      { command: "bun run sync:prices --by category --catalogue yesterday" },
      true,
    ],
  ],
  [LOOKED_AT.finished]: [
    [
      "user",
      80,
      "Write the 2.14 release notes from what merged since 2.13. Plain words, no pull request numbers.",
    ],
    [
      "tool",
      71,
      "Bash",
      { command: "git log v2.13..main --merges --format=%s" },
    ],
    [
      "tool",
      55,
      "Write",
      { file_path: "/srv/tallyhouse/docs/releases/2.14.md" },
    ],
    [
      "assistant",
      52,
      "The 2.14 notes are written: 14 changes in three groups, with the faster usage page first.\n\nI left out the supplier page, which hasn’t merged. If it lands before Thursday, it needs one more line.",
    ],
  ],
  [LOOKED_AT.failed]: [
    [
      "user",
      190,
      "Match October’s ledger export against the bank’s file and list every difference.",
    ],
    [
      "tool",
      160,
      "Bash",
      { command: "bun run ledger:export --month 2026-10 --format csv" },
    ],
    [
      "assistant",
      128,
      "The first 400,000 rows match the bank’s file to the cent. I’m loading the rest in one go to finish the comparison.",
    ],
    [
      "tool",
      120,
      "Bash",
      { command: "bun run ledger:compare --month 2026-10 --from 400000" },
    ],
  ],
  [LOOKED_AT.delegateAsked]: [
    [
      "user",
      240,
      "The supplier page buries the unpaid invoices. Redesign it so they come first.",
    ],
    [
      "assistant",
      184,
      "The new supplier page is built: unpaid invoices first, oldest at the top, with the total owed beside the supplier’s name. Another session is checking it on a phone now.",
    ],
  ],
  [LOOKED_AT.several]: [
    [
      "user",
      130,
      "Get the 2.14 beta to ten shops this week. Pick ones that use invoices every day.",
    ],
    [
      "assistant",
      18,
      "Nine shops are picked and their owners have said yes. The beta build passes on staging, and the invitation is drafted. What’s left needs you.",
    ],
  ],
  [PACKER]: [
    ["assistant", 12, "The build is packed and signed for both platforms."],
  ],
  [LOOKED_AT.tall]: [
    [
      "user",
      60,
      "Write up how we’d move from monthly to weekly releases. I want to read the whole thing.",
    ],
    [
      "assistant",
      20,
      `We can move to weekly releases in four weeks, without a freeze. The work is mostly in how we test, not in how we ship.

## What slows us down today

- **Testing by hand takes two days.** 61 checks are done by a person each month. 44 of them repeat what a test already covers.
- **Everything lands at once.** The last three releases held 38, 41 and 52 changes, so one bad change held all of them back.
- **Undoing a release takes 40 minutes**, because the database changes ship with the code.

## Week by week

1. **Week one: cut the hand checks to 17.** I list the 44 that are already covered, you strike any you still want done by a person, and the rest go.
2. **Week two: split database changes from code.** Each one ships a release earlier than the code that needs it. Undoing a release then takes about three minutes.
3. **Week three: ship to ten shops first.** They get each release a day early. If their error rate doubles, it stops there by itself.
4. **Week four: release on Tuesday, then every Tuesday.** A change that isn’t ready waits a week, not a month.

## What it costs

The ten early shops see problems first, so they need a person to write to. Support would spend about two hours a week on them. We also give up the big monthly announcement; a short note each week and a longer one each quarter would replace it.

## What could go wrong

The payment provider reviews our app every time its checkout code changes, and that review takes up to four days. In a weekly rhythm, a checkout change misses its Tuesday about half the time. I’d keep checkout on its own release, every second week.

I haven’t measured how long the 17 remaining hand checks take. If it’s more than half a day, week four slips by one week.`,
    ],
  ],
  [DELEGATE]: [
    [
      "assistant",
      9,
      "The page opens on a phone and nothing runs off the side. The demo supplier has no invoices, so I can’t see the unpaid list yet.",
    ],
  ],
};

const blocksOf = (id: string): TranscriptBlock[] =>
  (SAID[id] ?? []).map((one, at): TranscriptBlock => {
    const shared = {
      id: `${id}:${at}`,
      instanceId: id,
      timestamp: new Date(Date.now() - one[1] * MINUTE_MS).toISOString(),
    };
    if (one[0] === "tool") {
      const [, , toolName, toolInput, running] = one;
      return {
        ...shared,
        type: "tool.use",
        content: toolName,
        toolCallId: `toolu_${id}_${at}`,
        metadata: {
          toolName,
          toolInput,
          toolStatus: running ? "pending" : "success",
        },
      };
    }
    return { ...shared, type: one[0], content: one[2] };
  });

/** The hub’s answer to a transcript read, each session its own. */
export const quickLookTranscripts = http.get(
  "*/api/instances/:id/transcript",
  ({ params }) => {
    const id = String(params.id);
    return HttpResponse.json({
      blocks: blocksOf(id),
      branches: [],
      cursor: null,
      where: {
        cwd: "/srv/tallyhouse",
        harness: "claude",
        machineId: BUILD,
        sessionKey: id,
      },
    } satisfies TranscriptPage);
  }
);

const questionFrame = (
  instanceId: string,
  asker: string,
  header: string,
  question: string,
  options: [label: string, description: string][],
  raisedAt: number
): PermissionRequestFrame => ({
  kind: "permission_request",
  instanceId,
  requestId: `quick-look-${instanceId}`,
  harness: "claude",
  toolName: "AskUserQuestion",
  requestKind: "question",
  raisedAt,
  input: {
    questions: [
      {
        question,
        header,
        multiSelect: false,
        options: options.map(([label, description]) => ({
          label,
          description,
        })),
      },
    ],
  },
  presentation: { asker, changes: [], fields: [], summary: question },
});

/** An answer, taken as the hub takes one: the ask is settled, and its session goes on. */
export const quickLookAnswers = http.post<
  { id: string },
  { instanceId: string }
>("*/api/asks/:id/answer", async ({ params, request }) => {
  const { instanceId } = await request.json();
  takePermissionSettled({
    instanceId,
    kind: "permission_settled",
    outcome: "answered",
    requestId: params.id,
  });
  return HttpResponse.json({});
});

let stood = false;

/** The fleet, written once into the story’s own copy of the stores. */
export function standQuickLook(): void {
  if (stood) {
    return;
  }
  stood = true;
  const now = Date.now();
  const tops = SESSIONS.map(
    (seed): { doing: Doing; row: ReturnType<typeof rowOf> } => ({
      doing: seed.doing,
      row: rowOf(seed, now, PROJECTS),
    })
  );
  /** A delegate’s row, under `parent`. */
  const under = (n: number, title: string, parent: string) => ({
    doing: "thinking" as const,
    row: {
      ...rowOf(
        {
          n,
          harness: "claude",
          title,
          project: "p-tallyhouse",
          doing: "thinking",
          ago: 0,
        },
        now,
        PROJECTS
      ),
      origin: "delegate" as const,
      parentInstanceId: parent,
      wroteAt: null,
      createdAt: now - 30 * MINUTE_MS,
      updatedAt: now - 9 * MINUTE_MS,
    },
  });
  for (const one of tops) {
    if (
      one.row.id === LOOKED_AT.delegateAsked ||
      one.row.id === LOOKED_AT.several
    ) {
      one.row = { ...one.row, runningDelegates: 1 };
    }
  }
  standFleet(
    {
      areas: [],
      older: [],
      projects: PROJECTS.map((one) => project(one, now)),
      sessions: [
        ...tops,
        under(
          20,
          "Check the supplier page on a phone",
          LOOKED_AT.delegateAsked
        ),
        under(21, "Pack the 2.14 beta build", LOOKED_AT.several),
      ],
    },
    now
  );

  // What the two at work are inside of.
  for (const [id, name, glance] of [
    [idOf(1), "Edit", "suppliers/hartwell.ts"],
    [LOOKED_AT.working, "Bash", "bun run sync:prices --by category"],
  ] as const) {
    takePulse(id, {
      activity: "working",
      at: now - MINUTE_MS,
      busy: true,
      currentTool: { name, glance, toolId: `toolu_now_${id}` },
      instanceId: id,
      runningSubagents: 0,
    });
  }

  takePermissionRequest(
    questionFrame(
      LOOKED_AT.asked,
      "Move usage history out of the main database before 2.14 ships",
      "Old rows",
      "Should I delete the old usage rows now, or keep them until 2.14 has run for a week?",
      [
        [
          "Keep them for a week",
          "380 MB stays in the main database until then.",
        ],
        [
          "Delete them now",
          "The main database shrinks today. A backup from this morning still has them.",
        ],
      ],
      now - 5 * MINUTE_MS
    )
  );
  takePermissionRequest(
    questionFrame(
      DELEGATE,
      "Check the supplier page on a phone",
      "Test data",
      "May I add three made-up unpaid invoices to the demo supplier on staging?",
      [
        ["Add them", "The unpaid list shows up on the demo supplier."],
        ["Leave staging alone", "The unpaid list goes unchecked on a phone."],
      ],
      now - 8 * MINUTE_MS
    )
  );
  // Four things wait in one: its own question, its delegate’s, a command, and a page’s pick.
  takePermissionRequest(
    questionFrame(
      LOOKED_AT.several,
      "Get the 2.14 beta out to ten shops",
      "Tenth shop",
      "Which shop should be the tenth?",
      [
        ["Marlow Books", "Sends 40 invoices a day, on an old iPad."],
        [
          "Pinecrest Hardware",
          "Sends 12 a day, and has asked twice to try it.",
        ],
      ],
      now - 16 * MINUTE_MS
    )
  );
  takePermissionRequest(
    questionFrame(
      PACKER,
      "Pack the 2.14 beta build",
      "Crash reports",
      "Should the beta send crash reports without asking the shop first?",
      [
        ["Ask on first start", "Some shops will say no, and we hear less."],
        ["Send them", "The invitation says so, and they can turn it off."],
      ],
      now - 12 * MINUTE_MS
    )
  );
  const invite = "bun run mail:send --list beta-shops --template invite-2.14";
  takePermissionRequest({
    kind: "permission_request",
    instanceId: LOOKED_AT.several,
    requestId: "quick-look-invite",
    harness: "claude",
    toolName: "Bash",
    requestKind: "tool",
    raisedAt: now - 8 * MINUTE_MS,
    input: {
      command: invite,
      description: "Email the invitation to nine shops",
    },
    presentation: {
      asker: "Get the 2.14 beta out to ten shops",
      changes: [],
      command: invite,
      fields: [],
      summary: "Email the invitation to nine shops",
    },
  });
  takeArtifactNeeds({
    kind: "artifact.needs",
    notices: [],
    needs: [
      {
        kind: "artifact",
        artifactId: "quick-look-invitation",
        artifactKind: "component",
        ask: "Pick the look of the beta invitation",
        href: `/session/${LOOKED_AT.several}`,
        instanceId: LOOKED_AT.several,
        link: "[Beta invitation](cawco:artifact/quick-look-invitation)",
        machineId: BUILD,
        notNow: "quick-look-invitation",
        ownSend: false,
        parked: false,
        pending: [{ kind: "answers", answered: 0, asked: 1 }],
        project: "p-tallyhouse",
        raisedAt: now - 6 * MINUTE_MS,
        stop: { top: true },
        title: "Beta invitation",
        unsent: 0,
      },
    ],
  });

  const command =
    "fly secrets import --app tallyhouse-staging < .secrets/staging-signing-key";
  takePermissionRequest({
    kind: "permission_request",
    instanceId: LOOKED_AT.approval,
    requestId: "quick-look-approval",
    harness: "codex",
    toolName: "Bash",
    requestKind: "tool",
    raisedAt: now - 10 * MINUTE_MS,
    input: { command, description: "Set the new signing key on staging" },
    presentation: {
      asker: "Rotate the staging signing key",
      changes: [],
      command,
      fields: [],
      summary: "Set the new signing key on staging",
    },
  });
}
