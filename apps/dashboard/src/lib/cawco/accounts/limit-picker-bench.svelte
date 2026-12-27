<script lang="ts" module>
  import { detach } from "@cawco/core/detach";
  import { type StoryHub, standHub } from "../hub/hub-fixture";

  /**
   * The benches mounted now, newest last. A canvas mounts one per frame,
   * all on the same dials, and the hub is the page's, so the newest bench's
   * stands, and the one before it again once it goes.
   */
  const stands: StoryHub[] = [];

  /** `one` answers in the hub's place until its release, while it is the newest bench. */
  function standIn(one: StoryHub): () => void {
    stands.push(one);
    detach(standHub(one), "story hub");
    return () => {
      stands.splice(stands.indexOf(one), 1);
      const newest = stands.at(-1);
      if (newest) {
        detach(standHub(newest), "story hub");
      }
    };
  }
</script>

<script lang="ts">
  /**
   * The session card to use (LimitPicker.stories `Live`): the real
   * SessionDetails, its stores fed by their own writers with one
   * product-shaped session on tower and five Claude accounts, on a story's
   * hub:
   *
   * - the board's machine and row (`holdMachines`, `adoptRows`), the
   *   session's model, effort, permission and context (`session`), the
   *   accounts with their catalogs and sign-ins (`accountsState`, as the
   *   motion benches set it), and their readings (`adoptUsageLimits`);
   * - commands go to a story's hub (hub/hub-fixture.ts), which applies them
   *   as the hub would, the session, or the move a pick rides, saying it,
   *   and acks each `applied`;
   * - a move is answered at its route (`POST /api/instances/:id/account`)
   *   and its row then owes it, as the hub's row frame says;
   * - a limit's check is answered at its route (`POST
   *   /api/accounts/:id/usage-read`) after a second, by the `check` dial:
   *   gone (the reading then has room), still there, or not read (no
   *   machine read it, in the hub's words);
   * - the session's pulse says it is working (`takePulseFrame`), as the
   *   daemon's does inside a turn, so its status and a move's wait for the
   *   turn agree.
   *
   * The card opens in the kit's popover as its tab opens it (PaneTabs), under
   * a stand-in for the tab.
   */
  import { type Account, CLAUDE_PROVIDER } from "@cawco/core/accounts";
  import type { AccountHue } from "@cawco/core/accounts/kinds";
  import {
    EFFORT_LEVELS,
    isEffortLevel,
    type ModelInfo,
  } from "@cawco/core/harness/kinds";
  import { PERMISSION_MODES } from "@cawco/core/harness/modes";
  import { isRecord } from "@cawco/core/is-record";
  import type { InstanceRow } from "@cawco/core/protocol";
  import { HOUR_MS, MINUTE_MS } from "@cawco/core/time";
  import type { ClaudeLimits, LimitWindow } from "@cawco/core/usage/types";
  import { transcriptWords } from "@cawco/core/words/transcript";
  import { delay, HttpResponse, http } from "msw";
  import { onDestroy, untrack } from "svelte";
  import { z } from "zod";
  import { Button } from "#lib/components/ui/button/index.js";
  import * as Popover from "#lib/components/ui/popover/index.js";
  import { benchClaudeReport } from "../bench-reports";
  import { accountsState } from "../stores/accounts.svelte";
  import { adoptRows, holdMachines } from "../stores/board.svelte";
  import { session, takePulseFrame } from "../stores/sessions.svelte";
  import { adoptUsageLimits } from "../stores/usage.svelte";
  import SessionDetails from "../workspace/SessionDetails.svelte";
  import { forgetLimitChecks } from "./limit-checks.svelte";
  import { startSwitch } from "./switch.svelte";

  let {
    reading,
    check,
    pending,
    context = "read",
    room = "lists",
    again = 0,
  }: {
    /** How old the stored limit readings are: fresh says no age, stale says it. */
    reading: "fresh" | "stale";
    /** What a check finds: the limit has gone, it holds, or nothing read it. */
    check: "cleared" | "still" | "unread";
    /** A move to Research ops already waits for the turn to end. */
    pending: boolean;
    /** The conversation's context: read, being read, or its read refused. */
    context?: "read" | "reading" | "refused";
    /** The frame's height: room for the open lists, or the card alone. */
    room?: "lists" | "card";
    /** Start over: each press seeds the stores again. */
    again?: number;
  } = $props();

  const ID = "ses-limit-bench";
  const MACHINE = "tower";
  const NOW = Date.now();
  const TITLE = "Fix tray chip overflow on narrow screens";

  const account = (
    id: string,
    email: string,
    hue: AccountHue,
    label: string | null,
    order: number
  ): Account => ({
    id,
    email,
    hue,
    label,
    order,
    atPlanLimit: "move",
    createdAt: NOW - 40 * 24 * HOUR_MS,
    identity: null,
    kind: "subscription",
    neverBackup: false,
    provider: CLAUDE_PROVIDER,
    reservePct: null,
    sessionReservePct: null,
  });
  const ACCOUNTS: Account[] = [
    account("jude", "jude@example.com", "amber", null, 0),
    account("robin", "robin@example.com", "blue", null, 1),
    account(
      "research",
      "research-operations@example.com",
      "green",
      "Research ops",
      2
    ),
    account(
      "design",
      "design-studio-shared-workspace@example.com",
      "cyan",
      "Design studio and brand experiments",
      3
    ),
    account(
      "billing",
      "ops-billing+claude-max-shared@example.com",
      "violet",
      null,
      4
    ),
  ];

  const model = (value: string, displayName: string): ModelInfo => ({
    value,
    displayName,
    supportedEffortLevels: [...EFFORT_LEVELS],
  });
  const MAX_MODELS: ModelInfo[] = [
    model("claude-opus-5-5", "Opus 5.5"),
    model("claude-opus-5-5[1m]", "Opus 5.5 (1M context)"),
    model("claude-sonnet-5-5", "Sonnet 5.5"),
    model("claude-haiku-5-5", "Haiku 5.5"),
    model("claude-fable-5-2", "Fable 5.2"),
  ];
  /** robin is a Pro plan: no Fable. */
  const PRO_MODELS = MAX_MODELS.filter(
    (one) => one.value !== "claude-fable-5-2"
  );

  /** A window's kind as the hub files it: the session, the week, or a model's own week. */
  const kindOf = (
    group: "session" | "weekly",
    scopeLabel: string | null
  ): string => {
    if (scopeLabel) {
      return "weekly_scoped";
    }
    return group === "session" ? "session" : "weekly_all";
  };
  /** A window of a reading, `percent` used, resetting `inMs` from now. */
  const win = (
    group: "session" | "weekly",
    percent: number,
    inMs: number,
    scopeLabel: string | null = null
  ): LimitWindow => ({
    group,
    isActive: true,
    kind: kindOf(group, scopeLabel),
    percent,
    resetsAt: new Date(NOW + inMs).toISOString(),
    scopeLabel,
    severity: percent >= 100 ? "critical" : "normal",
  });
  /** An account's reading, its windows as read `ageMs` ago. */
  const limits = (windows: LimitWindow[], ageMs: number): ClaudeLimits => ({
    error: null,
    errorKind: null,
    extraUsage: null,
    fetchedAt: NOW - ageMs,
    stale: ageMs > HOUR_MS,
    subscription: "max",
    windows,
  });
  /** Each account's windows: robin at its 5-hour limit until 15:40-ish, jude at its weekly Fable limit. */
  function readings(age: number, roomy: string[]) {
    const at = (id: string, windows: LimitWindow[]) => ({
      accountId: id,
      limits: limits(windows, age),
    });
    return {
      claude: [
        at("jude", [
          win("session", 62, 2 * HOUR_MS),
          win("weekly", 41, 3 * 24 * HOUR_MS),
          win("weekly", 100, 2 * 24 * HOUR_MS, "Fable"),
        ]),
        at(
          "robin",
          roomy.includes("robin")
            ? [win("session", 12, 4 * HOUR_MS)]
            : [win("session", 100, 2 * HOUR_MS + 18 * MINUTE_MS)]
        ),
        at("research", [win("session", 29, 3 * HOUR_MS)]),
        at("design", [win("session", 45, HOUR_MS)]),
        at("billing", [win("session", 6, 4 * HOUR_MS)]),
      ],
      openCodeGo: [],
    };
  }

  /** The session's row on the board, owing the move `to` when one waits. */
  const row = (to: string | null, picked?: string): InstanceRow => ({
    id: ID,
    sessionId: ID,
    accountId: "jude",
    cwd: "/srv/cockpit",
    harness: "claude",
    kind: "mainline",
    launchDir: "known",
    machineId: MACHINE,
    mayStart: ["any"],
    origin: "person",
    projectId: null,
    startingSet: null,
    status: "running",
    title: TITLE,
    createdAt: NOW - 3 * HOUR_MS,
    updatedAt: NOW - MINUTE_MS,
    wroteAt: NOW - 4 * MINUTE_MS,
    turnEndedAt: null,
    seenAt: null,
    wakesItself: false,
    ...(to
      ? {
          owedMove: {
            accountId: to,
            waits: "turn",
            ...(picked ? { model: picked } : {}),
          },
        }
      : {}),
  });
  /** The move the row owes now, as the bench's hub keeps it. */
  let owed: { to: string; model?: string } | null = null;

  function seed(): void {
    forgetLimitChecks();
    holdMachines([
      {
        machineId: MACHINE,
        hostname: MACHINE,
        os: "linux-x64",
        auth: "authenticated",
        joinedAt: 0,
        pausedUntil: null,
        pauseStopped: null,
        status: "online",
        harnesses: [benchClaudeReport],
      },
    ]);
    owed = pending ? { to: "research" } : null;
    adoptRows([row(owed?.to ?? null)]);
    const live = session(ID);
    live.machineId = MACHINE;
    live.cwd = "/srv/cockpit";
    live.harness = "claude";
    live.initialized = true;
    live.model = "claude-opus-5-5";
    live.effort = "high";
    live.permissionMode = "acceptEdits";
    live.context =
      context === "read"
        ? {
            categories: [],
            maxTokens: 200_000,
            percentage: 38,
            readAt: NOW - MINUTE_MS,
            totalTokens: 76_000,
          }
        : null;
    live.contextPending = context === "reading";
    live.contextError =
      context === "refused"
        ? "the Claude Agent SDK didn't answer within 30 s"
        : null;
    accountsState.accounts = {
      accounts: ACCOUNTS,
      bench: [],
      catalogFaults: [],
      credit: [],
      access: [],
      codexSignins: [],
      codexLeaving: [],
      catalogs: ACCOUNTS.map((one) => ({
        accountId: one.id,
        defaultEfforts: {},
        models: one.id === "robin" ? PRO_MODELS : MAX_MODELS,
        readAt: NOW - HOUR_MS,
      })),
      pending: [],
      notices: [],
      readings: [],
      rebalances: [],
      routing: [],
      signins: ACCOUNTS.map((one) => ({
        accountId: one.id,
        checkedAt: NOW,
        machineId: MACHINE,
        movedAt: null,
        movedFrom: null,
        reason: null,
        refusalReach: null,
        state: "signed-in",
      })),
    };
    adoptUsageLimits(
      readings(
        reading === "stale" ? 3 * HOUR_MS + 10 * MINUTE_MS : 4 * MINUTE_MS,
        []
      )
    );
    // Inside a turn, as the daemon's pulse says it.
    takePulseFrame({
      kind: "pulse",
      instanceId: ID,
      pulse: {
        activity: "working",
        at: Date.now(),
        busy: true,
        currentTool: null,
        instanceId: ID,
        runningSubagents: 0,
      },
    });
  }

  /** What a move's request carries. */
  const MoveBody = z.object({ accountId: z.string() });
  /** An account's windows as a check reads them now: room, or the limit still there. */
  const checked = (roomy: boolean): LimitWindow[] =>
    roomy
      ? [win("session", 12, 4 * HOUR_MS)]
      : [win("session", 100, 2 * HOUR_MS + 18 * MINUTE_MS)];

  // Commands go to the story's hub, which applies each as the hub would; a
  // move is answered at its route, its row owing it from then on; a
  // limit's check is answered at its route after a second, as the `check`
  // dial says.
  const CHECK_MS = 1000;
  onDestroy(
    standIn({
      command: ({ kind, payload }) => {
        const live = session(ID);
        const [said] =
          isRecord(payload) && Array.isArray(payload.args) ? payload.args : [];
        if (kind === "set-model" && typeof said === "string") {
          // A pick while a move waits rides the move (hub `pickWithMove`).
          if (owed) {
            owed = { ...owed, model: said };
            adoptRows([row(owed.to, owed.model)]);
          } else {
            live.model = said;
          }
        } else if (kind === "set-effort" && isEffortLevel(said)) {
          live.effort = said;
        } else if (kind === "set-permission-mode") {
          live.permissionMode =
            PERMISSION_MODES.find((mode) => mode === said) ??
            live.permissionMode;
        }
      },
      http: [
        http.post("*/api/instances/:id/account", async ({ request }) => {
          const { accountId } = MoveBody.parse(await request.json());
          owed =
            accountId === "jude" ? null : { to: accountId, model: owed?.model };
          adoptRows([row(owed?.to ?? null, owed?.model)]);
          return HttpResponse.json({ ok: true });
        }),
        http.post("*/api/accounts/:id/usage-read", async ({ params }) => {
          const accountId = String(params.id);
          await delay(CHECK_MS);
          if (check === "unread") {
            const named =
              ACCOUNTS.find((one) => one.id === accountId)?.email ?? accountId;
            return HttpResponse.json({
              kind: "unread",
              why: `${named}'s usage was not read: ${MACHINE} didn't answer within 10 s`,
            });
          }
          if (check === "cleared") {
            adoptUsageLimits(readings(MINUTE_MS, [accountId]));
          }
          return HttpResponse.json({
            kind: "read",
            machineId: MACHINE,
            reading: {
              accountId,
              error: null,
              plan: "max",
              readAt: Date.now(),
              windows: checked(check === "cleared"),
            },
          });
        }),
      ],
    })
  );

  /** Seeds again when any of `_dials` changes: each is read here, so the effect follows it. */
  seed();
  // The app's own follower of moves (start.ts starts it): an ask settles as
  // its row owes the move, and the row says it.
  onDestroy(startSwitch());
  const seedOn = (..._dials: unknown[]): void => untrack(seed);
  // Start over, a move waiting, the readings' age or the context's: seeded again.
  $effect(() => seedOn(again, pending, reading, context));

  /** The frame's height: room for the open lists, or the card alone. */
  const FRAME_H = { lists: 860, card: 640 } as const;
</script>

<div
  class="relative min-h-(--frame-h) w-full p-inset contain-layout"
  data-layer-frame
  style:--frame-h={`${FRAME_H[room]}px`}
>
  <Popover.Root open>
    <Popover.Trigger>
      {#snippet child({ props })}
        <Button {...props} variant="neutral">{TITLE}</Button>
      {/snippet}
    </Popover.Trigger>
    <Popover.Content
      align="start"
      aria-label={transcriptWords.sessionDetails}
      gap="none"
      height="room"
      interactOutsideBehavior="ignore"
      onOpenAutoFocus={(event) => event.preventDefault()}
      overflow="clip"
      pad="none"
      style="--pop-w: var(--spacing-pane-tabs-pop-w); --pop-max-h: var(--spacing-pane-tabs-pop-max-h)"
      width="room"
    >
      <SessionDetails
        dir={1}
        href={`/session/${ID}`}
        onclose={() => undefined}
        sessionId={ID}
        title={TITLE}
      />
    </Popover.Content>
  </Popover.Root>
</div>
