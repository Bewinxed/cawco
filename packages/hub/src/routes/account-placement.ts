import type { Compaction, ProviderForecast } from "@cawco/core/accounts";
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
import { onePlanWords } from "@cawco/core/words/one-plan";
import { Elysia, problem, t } from "elysia";
import {
  ASK_EVERY_MS,
  accountForecasts,
  type CarryInput,
  carrySequence,
  carryStops,
} from "../forecast";
import type { HubContext } from "../hub-context";

import { accountProvider, wireRouting } from "../routes/accounts";
import { harnessSchema } from "../routes/harness-schema";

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

export const accountPlacementRoutes = ({
  db,
  knownProviders,
  placementOf,
  startsRead,
}: Pick<
  HubContext,
  "db" | "knownProviders" | "placementOf" | "startsRead"
>) => {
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
  /**
   * Each provider's last forecast and what it was read from: every screen
   * asks at each usage frame, and walks the same five hours, so those that
   * ask within the walk's own minute, nothing having moved, share one walk.
   */
  const forecastsTold = new Map<
    string,
    { answer: ProviderForecast; at: number; facts: string }
  >();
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
      // horizon: read as a start reads them (spawns.ts `startsRead`), at
      // every usage frame.
      .get(
        "/api/accounts/forecast",
        { query: t.Object({ provider: accountProvider }) },
        ({ query }): ProviderForecast => {
          const now = Date.now();
          const { kinds, ...read } = startsRead(query.provider, now);
          const readings = db.accounts.readings();
          const bench = db.accounts.bench(now);
          const routing = db.accounts.routing(query.provider);
          const signedIn = new Set(
            db.accounts
              .signins()
              .filter((one) => one.state === "signed-in")
              .map((one) => one.accountId)
          );
          const facts = JSON.stringify([
            read.accounts,
            read.periods,
            [...read.running],
            read.arrivals.map((one) => [one.instanceId, one.accountId]),
            readings,
            bench,
            routing,
            [...signedIn],
          ]);
          const told = forecastsTold.get(query.provider);
          if (told?.facts === facts && now - told.at < ASK_EVERY_MS) {
            return told.answer;
          }
          const forecasts = accountForecasts(
            read.accounts,
            readings,
            read.periods,
            read.running,
            now
          );
          const carried = (kind: "yours" | "delegates"): CarryInput => ({
            ...read,
            bench,
            burn: kinds[kind],
            forecasts,
            kind,
            now,
            readings,
            routing,
            signedIn,
          });
          const answer: ProviderForecast = {
            provider: query.provider,
            accounts: forecasts,
            yours: carrySequence(carried("yours")),
            delegates: carrySequence(carried("delegates")),
            stops: carryStops(carried("yours")),
          };
          forecastsTold.set(query.provider, { answer, at: now, facts });
          return answer;
        }
      )
      // Which account a session would start on, and why, as its start would
      // place it (spawns.ts `placementOf`): what the apps' New Session says
      // beside "Auto".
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
        ({ query }) => placementOf(query)
      )
  );
};
