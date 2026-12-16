/**
 * Every kind of ask the parts page draws (AskParts.stories.ts), shaped as
 * the hub hands each to the dashboard: a permission or a question parked
 * on a session (`PendingPermission`, read through the product's own
 * `presentPermission`), a browser ask, a connect ask, a delegate's reach
 * ask on its card, and an answered question in the transcript. Each is the
 * fleet's (fleet.ts): the asking session's "Why does the hub's migration
 * check refuse a nightly branch", its delegates, and build-box.
 *
 * What the stores must hold is written by `seedAsks`, which AskParts'
 * `beforeEach` runs in a runner of its own, so the connect ask and the
 * reach ask it parks stand on no other part's page.
 */

import { BROWSER_ASK_TOOL, CONNECT_ASK_TOOL } from "@cawco/core/ask-tools";
import {
  type PresentationContext,
  presentPermission,
} from "@cawco/core/permission-presentation";
import { REACH_ASK_TOOL } from "@cawco/core/reach-rights";
import type { UserQuestion } from "@cawco/core/session-messages";
import { MINUTE_MS } from "@cawco/core/time";
import { idOf } from "#lib/cawco/sidebar-fixture.js";
import { takePermissionRequest } from "#lib/cawco/stores/asks.svelte.js";
import { hearDelegateEvent } from "#lib/cawco/stores/delegates.svelte.js";
import {
  type PendingPermission,
  session,
} from "#lib/cawco/stores/sessions.svelte.js";
import { TRIM_REQUEST } from "#lib/cawco/transcript/set-change-fixture.js";
import type { Message } from "#lib/cawco/types.js";
import { DELEGATES, SESSIONS } from "./fleet";

const BUILD = "m-build-box";
const CWD = "/srv/cockpit";
export const AGENT = "Claude Code";
/** The delegate that asks, by its title. */
const DELEGATE_TITLE = "Check which hubs in the fleet still stand at 0141";

/** The fleet's CLAUDE.md as it stands, which the memory write changes. */
const FLEET_MEMORY = [
  "# Working style",
  "",
  "* Settle what you can.",
  "* Carry the work to its end.",
  "* A delegate's report is part of the work: wait for it and use its output.",
].join("\n");

/** Where an ask is asked from, as the hub presents it. */
const contextOf = (asker: string): PresentationContext => ({
  asker,
  project: "cockpit",
  current: () => undefined,
  memory: (path) => (path === null ? FLEET_MEMORY : undefined),
  projectName: () => undefined,
});

let asked = 0;
/** An ask parked on `instanceId`, as the client holds it, raised `minutes` ago. */
const parked = (
  toolName: string,
  input: Record<string, unknown>,
  {
    asker = AGENT,
    instanceId = SESSIONS.asking,
    minutes = 2,
    ...rest
  }: Partial<PendingPermission> & {
    asker?: string;
    minutes?: number;
  } = {}
): PendingPermission => {
  asked += 1;
  return {
    heard: 0,
    input,
    instanceId,
    presentation: presentPermission(toolName, input, contextOf(asker)),
    raisedAt: Date.now() - minutes * MINUTE_MS,
    requestId: `parts-ask-${asked}`,
    toolName,
    ...rest,
  };
};

const question = (questions: UserQuestion[]) =>
  parked("AskUserQuestion", { questions });

/** Where the copy of the hub's database goes: one answer. */
const WHERE: UserQuestion = {
  question: "Where should the copy of the hub's database go?",
  header: "Copy",
  multiSelect: false,
  options: [
    {
      label: "/tmp on build-box (Recommended)",
      description: "Gone at the next reboot. Nothing else reads it.",
    },
    {
      label: "Beside the live file",
      description:
        "~/.cawco/hub-copy.db. Kept, but one typo away from the live one.",
    },
  ],
};

/** Which branches the check runs on: several answers. */
const BRANCHES: UserQuestion = {
  question: "Which branches should the check run against the copy?",
  header: "Branches",
  multiSelect: true,
  options: [
    { label: "nightly", description: "Carries 0142_ledger_cursor.sql" },
    { label: "main", description: "Stands at 0141, as the hub does" },
    {
      label: "ledger-export",
      description: "Where 0142 was written, three commits ahead",
    },
  ],
};

/** What to do with the stale hubs: the next question after the copy's. */
const STALE: UserQuestion = {
  question: "Two hubs still stand at 0141. Migrate them tonight?",
  header: "Hubs",
  multiSelect: false,
  options: [
    { label: "Tonight", description: "" },
    { label: "After the check passes", description: "" },
  ],
};

/** The plan a session asks to start on, as Claude Code writes it. */
const PLAN = [
  "## Fix the migration check",
  "",
  "1. Copy the hub's database to /tmp on build-box.",
  "2. Run every migration nightly adds over main against the copy.",
  "3. Change `scripts/migration-check.ts` to treat a migration still to run as pending, and refuse only when one fails on the copy.",
  "4. Run the check on nightly and main, and report both.",
].join("\n");

/** An ask as a conversation hands it to its composer: its request, how many wait behind it, and who asks when it is not the agent. */
export interface AskMade {
  asker?: string;
  behind: readonly string[];
  request: PendingPermission;
}

/** The ask kinds the composer grows into, each as the hub parks it. */
export const COMPOSER_ASKS = {
  /** A question with one answer. */
  question: () => ({ request: question([WHERE]), behind: [] }),
  /** A question with several answers. */
  several: () => ({ request: question([BRANCHES]), behind: [] }),
  /** A question answered in the reader's own words, on its Other line. */
  other: () => ({ request: question([WHERE]), behind: [] }),
  /** The first of three questions waiting. */
  inARow: () => ({ request: question([STALE]), behind: ["second", "third"] }),
  /** Two questions in one ask. */
  twoInOne: () => ({ request: question([WHERE, BRANCHES]), behind: [] }),
  /** A command to run. */
  bash: () => ({
    request: parked("Bash", {
      command:
        "cp ~/.cawco/hub.db /tmp/hub-copy.db && bun run check:migrations --branch nightly --db /tmp/hub-copy.db",
      description: "Copy the hub's database and run the check on the copy",
    }),
    behind: [],
  }),
  /** A file edit, its change drawn as a diff. */
  edit: () => ({
    request: parked("Edit", {
      file_path: `${CWD}/scripts/migration-check.ts`,
      old_string:
        'if (branchHead > hubVersion) {\n  refuse("schema is ahead of the hub");\n}',
      new_string: [
        "const pending = migrationsAfter(hubVersion, branch);",
        "const failed = await runOnCopy(pending, copy);",
        "if (failed) {",
        '  refuse(failed.name + " fails on a copy of the hub");',
        "}",
      ].join("\n"),
    }),
    behind: [],
  }),
  /** A web page to fetch. */
  webFetch: () => ({
    request: parked("WebFetch", {
      url: "https://docs.northwind.example/hub/migrations#pending",
      prompt: "How does the hub report a migration that has not run yet?",
    }),
    behind: [],
  }),
  /** Another server's tool, through MCP. */
  mcp: () => ({
    request: parked("mcp__linear__create_issue", {
      team: "Platform",
      title: "Migration check refuses branches with pending migrations",
      description:
        "The check reads a migration still to run as the branch being ahead. Nightly is blocked on 0142_ledger_cursor.sql.",
      priority: 2,
    }),
    behind: [],
  }),
  /** A change to the fleet's configuration: the fleet's CLAUDE.md. */
  fleetMemory: () => ({
    request: parked("mcp__cawco__admin_memory_write", {
      action: "set",
      content: `${FLEET_MEMORY}\n* Run a migration check on a copy of the hub's database, never the live file.`,
      reason:
        "The check locked the live database twice this week: every session should copy it first.",
    }),
    behind: [],
  }),
  /** A starting set trimmed of what its sessions never call. */
  startingSet: () => ({ request: TRIM_REQUEST, behind: [] }),
  /** A plan to approve before the work starts. */
  plan: () => ({ request: parked("ExitPlanMode", { plan: PLAN }), behind: [] }),
  /** A browser that needs the person's hands. */
  browser: () => {
    const reason =
      "The staging dashboard asks for a passkey before it shows the hub's version.";
    const origin = "https://staging.northwind.example";
    return {
      request: parked(
        BROWSER_ASK_TOOL,
        { reason, origin },
        {
          browserAsk: {
            artifactId: "b7a1d2c3-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
            key: `machine:${BUILD}`,
            machineId: BUILD,
            origin,
            reason,
          },
        }
      ),
      behind: [],
    };
  },
  /** A delegate's command, put to the person in its parent's composer. */
  delegate: () => ({
    request: parked(
      "Bash",
      {
        command:
          "ssh nimbus-build-02 sqlite3 ~/.cawco/hub.db 'select version from schema_version'",
        description: "Read the schema version of the hub on nimbus-build-02",
      },
      { asker: DELEGATE_TITLE, instanceId: DELEGATES.asking }
    ),
    behind: [],
    asker: DELEGATE_TITLE,
  }),
  /** A question folded to its bar over the composer. */
  minimized: () => ({ request: question([STALE]), behind: [] }),
} satisfies Record<string, () => AskMade>;

export type ComposerAskKind = keyof typeof COMPOSER_ASKS;

/** The session a sign-in is asked on: one of its own, so no other part's page lists it. */
export const CONNECTING = idOf(41);
/** The connect ask's call id: the call the ask is parked on. */
const CONNECT_CALL_ID = "toolu_parts_connect";
/** The connect ask's call, as the transcript holds it. */
export const CONNECT_CALL: Message = {
  id: "parts-connect-call",
  instanceId: CONNECTING,
  type: "tool.use",
  content: "",
  timestamp: new Date(Date.now() - 3 * MINUTE_MS).toISOString(),
  toolCallId: CONNECT_CALL_ID,
  metadata: {
    toolName: CONNECT_ASK_TOOL,
    toolInput: {
      server: "Linear",
      reason: "To file the migration check's bug on the Platform team's board.",
      access: "write",
    },
    toolStatus: "pending",
  },
};

/** The answered question, as the transcript keeps it. */
export const ANSWERED_QUESTION: Message = {
  id: "parts-answered-question",
  instanceId: SESSIONS.asking,
  type: "tool.use",
  content: "",
  timestamp: new Date(Date.now() - 9 * MINUTE_MS).toISOString(),
  toolCallId: "toolu_parts_answered",
  metadata: {
    toolName: "AskUserQuestion",
    toolInput: { questions: [WHERE] },
    toolStatus: "success",
    toolUseResult: {
      outcome: "answered",
      questions: [WHERE],
      answers: { [WHERE.question]: "/tmp on build-box (Recommended)" },
    },
  },
};

/** The delegate's card, as the asking session's transcript holds its call. */
export const DELEGATE_CALL: Message = {
  id: "parts-delegate-call",
  instanceId: SESSIONS.asking,
  type: "tool.handoff",
  content: "",
  timestamp: new Date(Date.now() - 18 * MINUTE_MS).toISOString(),
  metadata: {
    toolName: "mcp__cawco__delegate",
    toolInput: {
      title: DELEGATE_TITLE,
      prompt:
        "Read the schema version of every hub in the fleet and list the ones still at 0141.",
    },
    toolStatus: "success",
    handoffKind: "delegate",
    delegateInstanceId: DELEGATES.asking,
    delegateTitle: DELEGATE_TITLE,
    handoffBrief:
      "Read the schema version of every hub in the fleet and list the ones still at 0141.",
    toolResult: `Started ${DELEGATES.asking}`,
  },
};

let seeded = false;

/**
 * Writes what the transcript's asks read off the stores: the sign-in
 * parked on its session, and the delegate's reach ask, waiting on its
 * card. Once a runner.
 */
export function seedAsks(): void {
  if (seeded) {
    return;
  }
  seeded = true;
  const signing = session(CONNECTING);
  signing.machineId = BUILD;
  signing.cwd = CWD;
  signing.harness = "claude";
  signing.initialized = true;
  const connect = {
    server: "Linear",
    reason: "To file the migration check's bug on the Platform team's board.",
    access: "write" as const,
  };
  takePermissionRequest({
    kind: "permission_request",
    instanceId: CONNECTING,
    requestId: "parts-connect",
    harness: "claude",
    input: connect,
    toolName: CONNECT_ASK_TOOL,
    toolUseId: CONNECT_CALL_ID,
    raisedAt: Date.now() - 3 * MINUTE_MS,
    presentation: presentPermission(
      CONNECT_ASK_TOOL,
      connect,
      contextOf(AGENT)
    ),
    connectAsk: {
      ...connect,
      again: false,
      url: "https://auth.linear.example/oauth/authorize?client_id=cawco-hub&scope=read,write&state=4f2a9c1e",
    },
  });
  hearDelegateEvent({
    id: 9001,
    kind: "ask",
    createdAt: new Date(Date.now() - 4 * MINUTE_MS).toISOString(),
    instanceId: DELEGATES.asking,
    parentInstanceId: SESSIONS.asking,
    requestId: "reach-parts",
    requestKind: "tool",
    status: "pending",
    toolName: REACH_ASK_TOOL,
    payload: {
      input: {
        // A session the parts' fleet holds, so its card names it by its title.
        at: SESSIONS.failed,
        right: "see",
        reason:
          "Its report lists the hubs it already migrated, which I'd otherwise read again one by one.",
      },
    },
  });
}
