import type {
  Compaction,
  PlacementPreview,
  ProviderForecast,
} from "@cawco/core/accounts";
import {
  CLAUDE_PROVIDER,
  routesOnePlan,
  strategiesFor,
} from "@cawco/core/accounts";
import {
  COLD_MOVES,
  COMPACT_METHODS,
  PLACEMENT_STRATEGIES,
  type PlacementStrategy,
} from "@cawco/core/accounts/kinds";
import type { HarnessKind } from "@cawco/core/harness/kinds";
import { DAY_MS } from "@cawco/core/time";
import { onePlanWords } from "@cawco/core/words/one-plan";
import { spawnWords } from "@cawco/core/words/spawn";
import { Elysia, ElysiaStatus, problem, t } from "elysia";
import { accountForecasts, carrySequence, readPeriods } from "../forecast";
import type { HubContext } from "../hub-context";
import { place as placeAccount } from "../placement";

import { accountProvider, wireRouting } from "../routes/accounts";
import { harnessSchema } from "../routes/harness-schema";

/** How far back the usage screen reads each window's pace: a week. */
const USAGE_LOOKBACK_MS = 7 * DAY_MS;

const strategyChoice = t.Object({
  strategy: t.UnionEnum(PLACEMENT_STRATEGIES),
  pinnedAccountId: t.Optional(t.String()),
});
/** A compaction method (core `CompactMethod`), as the routing's policy names it. */
const compactMethod = t.UnionEnum(COMPACT_METHODS);

/**
 * The compaction policy a routing save asks for: what it sent, the room and
 * the cold move saved before when it sent none (a tab from before either),
 * or the policy saved before when it sent none at all (the shipped apps).
 */
const compactionAsked = (
  sent:
    | (Omit<Compaction, "coldMove" | "fileRoom"> & {
        coldMove?: Compaction["coldMove"];
        fileRoom?: number;
      })
    | undefined,
  saved: Compaction
): Compaction =>
  sent
    ? {
        atLimit: sent.atLimit,
        summarizer: sent.summarizer,
        coldMove: sent.coldMove ?? saved.coldMove,
        fileRoom: sent.fileRoom ?? saved.fileRoom,
      }
    : saved;

/** A start the placement preview is asked about (`GET /api/accounts/placement`'s query). */
export interface PlacementQuery {
  account?: string;
  /** The session's directory: what pi's `default` is there. */
  cwd?: string;
  forkOf?: string;
  harness: string;
  kind?: "yours" | "delegates";
  machineId: string;
  model?: string;
  projectId?: string;
  taskId?: string;
  type?: string;
}

/**
 * Which account a start would go on, and why: what the New session modal
 * says beside "Auto", and what `account_read` says a new delegate starts on
 * (account-tools.ts). Where a start would go says what its start would
 * (spawns.ts `placeSpawn`): a machine that refuses the harness refuses it,
 * and a task's allow-list that does not read whole refuses it
 * (`placedNew`); else the task's allow-list holds it, as a start reads it.
 */
export const placementPreview =
  ({
    askedStart,
    db,
    machineName,
    placementInput,
    refusedHarness,
    resolvedModel,
    startModelOf,
    taskAccounts,
    unsignedHarness,
  }: Pick<
    HubContext,
    | "askedStart"
    | "db"
    | "machineName"
    | "placementInput"
    | "refusedHarness"
    | "resolvedModel"
    | "startModelOf"
    | "taskAccounts"
    | "unsignedHarness"
  >) =>
  async (query: PlacementQuery) => {
    /**
     * A machine that refuses the harness refuses the start, and a task's
     * allow-list that does not read whole refuses it; else that allow-list.
     */
    const allowedOrProblem = (
      start: Pick<PlacementQuery, "machineId" | "projectId" | "taskId">,
      harness: HarnessKind
    ) => {
      const refused = refusedHarness(start.machineId, harness);
      if (refused) {
        return problem(400, { code: "harness-refused", detail: refused });
      }
      // No account signed in for a harness each account signs in itself:
      // its fix is an account's sign-in, on Accounts.
      const unsigned = unsignedHarness(start.machineId, harness);
      if (unsigned) {
        return problem(400, { code: "not-placed", detail: unsigned });
      }
      const listed = taskAccounts(start.projectId, start.taskId);
      return "unread" in listed
        ? problem(409, {
            code: "spawn-task-accounts-unread",
            detail: spawnWords.taskAccountsUnread(listed.path, listed.unread),
          })
        : listed.accounts;
    };
    const started = await askedStart(query);
    if (started instanceof ElysiaStatus) {
      return started;
    }
    const allowed = allowedOrProblem(query, started.asked.harness);
    if (allowed instanceof ElysiaStatus) {
      return allowed;
    }
    // The model its start would run on: the one it picked, else the one
    // the hub names for it (spawns.ts `placeSpawn`).
    const named = startModelOf(
      query.machineId,
      started.asked,
      { projectId: query.projectId, taskId: query.taskId },
      started.own
    );
    if ("refusal" in named) {
      return problem(400, { code: "not-placed", detail: named.refusal });
    }
    const asked = { ...started.asked, model: named.model };
    const input = placementInput(
      query.machineId,
      asked,
      { projectId: query.projectId, accounts: allowed },
      query.forkOf
        ? {
            accountId:
              db.getInstancesByIds([query.forkOf])[0]?.accountId ?? null,
          }
        : undefined
    );
    // The model named, or a bare id as pi resolves it, as the session
    // would start on it: the screen names the session's provider by it.
    const resolved =
      resolvedModel(query.machineId, query.harness, asked.model) ?? asked.model;
    if (!input) {
      const said =
        resolved === asked.model ? asked.model : `${asked.model} (${resolved})`;
      return {
        accountId: null,
        strategy: "none",
        why: `${said} is no account's model on ${machineName(query.machineId)}: it runs from the machine's own ${query.harness} store.`,
        model: resolved,
      } satisfies PlacementPreview;
    }
    // A model the hub named keeps off the accounts its start would
    // (spawns.ts `keptOffBy`): out of credit for it, or not enabled.
    const placed = placeAccount(
      named.keptOff ? { ...input, ...named.keptOff } : input
    );
    if (!placed.ok) {
      return problem(400, { code: "not-placed", detail: placed.refusal });
    }
    const { ok: _ok, ...explain } = placed;
    return { ...explain, model: resolved } satisfies PlacementPreview;
  };

export const accountPlacementRoutes = ({
  askedStart,
  db,
  knownProviders,
  machineName,
  placementInput,
  refusedHarness,
  resolvedModel,
  startModelOf,
  taskAccounts,
  unsignedHarness,
}: Pick<
  HubContext,
  | "askedStart"
  | "db"
  | "knownProviders"
  | "machineName"
  | "placementInput"
  | "refusedHarness"
  | "resolvedModel"
  | "startModelOf"
  | "taskAccounts"
  | "unsignedHarness"
>) => {
  const preview = placementPreview({
    askedStart,
    db,
    machineName,
    placementInput,
    refusedHarness,
    resolvedModel,
    startModelOf,
    taskAccounts,
    unsignedHarness,
  });
  /**
   * Why a routing save can't route `provider` by `choice`, or undefined when
   * it can. Spread and Soonest reset weigh the limits CawCo reads, so a
   * provider it reads none for is routed Pinned or Fill first; one with
   * plans (core `routesOnePlan`: ChatGPT, Antigravity) is routed Pinned
   * alone; a pin names an account.
   */
  const choiceRefusal = (
    provider: string,
    choice: { pinnedAccountId?: string; strategy: PlacementStrategy }
  ) => {
    if (!strategiesFor(provider).includes(choice.strategy)) {
      if (routesOnePlan(provider)) {
        return problem(400, {
          code: "one-plan-pinned-only",
          detail: onePlanWords(provider).pinnedOnly,
        });
      }
      const name =
        provider === CLAUDE_PROVIDER
          ? "Claude"
          : (knownProviders().find((one) => one.id === provider)?.name ??
            provider);
      const asked = choice.strategy === "spread" ? "Spread" : "Soonest reset";
      return problem(400, {
        code: "cant-route-cawco-reads",
        detail: `${asked} can't route ${name}: CawCo reads no limits for ${name}'s accounts, so there is no use or reset to weigh. Choose Pinned or Fill first.`,
      });
    }
    if (
      choice.strategy === "pinned" &&
      choice.pinnedAccountId &&
      !db.accounts.get(choice.pinnedAccountId)
    ) {
      return problem(400, {
        code: "no-account-pin",
        detail: `There is no account ${choice.pinnedAccountId} to pin.`,
      });
    }
  };
  return (
    new Elysia()
      .put(
        "/api/accounts/routing/:provider",
        {
          params: t.Object({ provider: accountProvider }),
          body: t.Object({
            yours: strategyChoice,
            delegates: strategyChoice,
            atLimit: t.Object({
              move: t.Boolean(),
              waitMinutes: t.Integer({ minimum: 0 }),
              moveWholeUnderK: t.Integer({ minimum: 0 }),
              // Shipped apps send no cutoff: they keep the one saved.
              staleAfterHours: t.Optional(t.Integer({ minimum: 1 })),
              // Shipped apps send none: they keep the one saved.
              compaction: t.Optional(
                t.Object({
                  // A tab from before it sends none: it keeps the one saved.
                  coldMove: t.Optional(t.UnionEnum(COLD_MOVES)),
                  atLimit: compactMethod,
                  // A tab from before it sends none: it keeps the one saved.
                  fileRoom: t.Optional(t.Integer({ minimum: 0 })),
                  summarizer: t.Object({
                    harness: harnessSchema,
                    model: t.String({ minLength: 1 }),
                  }),
                })
              ),
            }),
          }),
        },
        ({ params, body }) => {
          for (const choice of [body.yours, body.delegates]) {
            const refused = choiceRefusal(params.provider, choice);
            if (refused) {
              return refused;
            }
          }
          const saved = db.accounts.routing(params.provider).atLimit;
          const routing = {
            provider: params.provider,
            ...body,
            atLimit: {
              ...body.atLimit,
              staleAfterHours:
                body.atLimit.staleAfterHours ?? saved.staleAfterHours,
              compaction: compactionAsked(
                body.atLimit.compaction,
                saved.compaction
              ),
            },
          };
          db.accounts.setRouting(routing);
          return wireRouting(routing);
        }
      )
      // Each account's windows with their pace and run-out, and which account
      // carries a person's and a session's new sessions to the relay's
      // horizon: read from the usage summary's periods of the last week
      // (forecast.ts `readPeriods`), a handful of rows per account, at every
      // usage frame.
      .get(
        "/api/accounts/forecast",
        { query: t.Object({ provider: accountProvider }) },
        ({ query }): ProviderForecast => {
          const now = Date.now();
          const accounts = db.accounts
            .list()
            .filter((account) => account.provider === query.provider);
          const readings = db.accounts.readings();
          const periods = readPeriods(
            db,
            accounts.map((account) => account.id),
            now,
            USAGE_LOOKBACK_MS
          );
          const running = new Set(db.runningAccountIds());
          const forecasts = accountForecasts(
            accounts,
            readings,
            periods,
            running,
            now
          );
          const signedIn = new Set(
            db.accounts
              .signins()
              .filter((one) => one.state === "signed-in")
              .map((one) => one.accountId)
          );
          const carry = (kind: "yours" | "delegates") =>
            carrySequence({
              accounts,
              bench: db.accounts.bench(now),
              forecasts,
              kind,
              now,
              readings,
              routing: db.accounts.routing(query.provider),
              signedIn,
            });
          return {
            provider: query.provider,
            accounts: forecasts,
            yours: carry("yours"),
            delegates: carry("delegates"),
          };
        }
      )
      // Which account a session would start on, and why: what the New
      // session modal says beside "Auto".
      .get(
        "/api/accounts/placement",
        {
          query: t.Object({
            harness: t.String(),
            machineId: t.String(),
            model: t.Optional(t.String()),
            projectId: t.Optional(t.String()),
            taskId: t.Optional(t.String()),
            type: t.Optional(t.String()),
            kind: t.Optional(
              t.Union([t.Literal("yours"), t.Literal("delegates")])
            ),
            account: t.Optional(t.String()),
            forkOf: t.Optional(t.String()),
            // The session's directory: what pi's `default` is there.
            cwd: t.Optional(t.String()),
          }),
        },
        ({ query }) => preview(query)
      )
  );
};
