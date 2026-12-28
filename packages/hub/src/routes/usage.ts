/**
 * What the fleet has spent and what limits it stands at.
 */
import { resolveRates } from "@cawco/core/usage/pricing";
import type {
  UsageLimitsResponse,
  UsageSpend,
  UsageSummary,
} from "@cawco/core/usage/types";
import { Elysia, problem, t } from "elysia";
import { usageLimits } from "../accounts";
import { CapabilityCallsRefusal, capabilityCalls } from "../capability-calls";
import { hidden } from "../hidden";
import type { HubContext } from "../hub-context";
import type { ViewsThread } from "../views/client";

export const usageRoutes = (
  { db, spendNow }: Pick<HubContext, "db" | "spendNow">,
  views: Pick<ViewsThread, "usageSummary">
) =>
  new Elysia()
    // ── Usage (USAGE-SPEC.md §6) ─────────────────────────────────────────────
    // The heavy data lives behind these reads; the socket only carries the small
    // limits frame, so the dashboard pulls aggregates when it needs them.
    .get("/api/usage/limits", (): UsageLimitsResponse => usageLimits(db))
    .get("/api/usage/spend", (): UsageSpend => spendNow())
    // Which skills and MCP servers each role's sessions called
    // (capability-calls.ts): a project's, or every project's with what
    // was installed and called by none.
    .get(
      "/api/capability-calls",
      {
        ...hidden,
        query: t.Object({
          projectId: t.Optional(t.String({ minLength: 1 })),
          days: t.Optional(t.Numeric()),
        }),
      },
      ({ query }) => {
        try {
          return capabilityCalls(db, query);
        } catch (error) {
          if (error instanceof CapabilityCallsRefusal) {
            return problem(400, {
              code: "capability-calls-refused",
              detail: error.message,
            });
          }
          throw error;
        }
      }
    )
    .get(
      "/api/usage/limits/history",
      {
        query: t.Object({
          accountId: t.String(),
          kind: t.Optional(t.String()),
          since: t.Optional(t.Numeric()),
          until: t.Optional(t.Numeric()),
        }),
      },
      ({ query }) =>
        db.accounts
          .history({
            accountId: query.accountId,
            kind: query.kind,
            since: query.since,
            until: query.until,
          })
          .map((row) => ({ ...row, fetchedAt: row.fetchedAt.toISOString() }))
    )
    .get(
      "/api/usage/summary",
      {
        query: t.Object({
          since: t.Optional(t.Numeric()),
          until: t.Optional(t.Numeric()),
          harness: t.Optional(t.String()),
          machineId: t.Optional(t.String()),
          groupBy: t.Union([
            t.Literal("machine"),
            t.Literal("model"),
            t.Literal("project"),
            t.Literal("session"),
            t.Literal("start"),
          ]),
        }),
      },
      async ({ query }): Promise<UsageSummary> => {
        const { costless, ...summed } = await views.usageSummary({
          since: query.since,
          until: query.until,
          harness: query.harness,
          machineId: query.machineId,
          groupBy: query.groupBy,
        });
        // A free model (`deepseek-v4-flash-free`, published at 0/0/0) costs
        // nothing too, and has a price: only a real miss has none.
        const now = Date.now();
        return {
          ...summed,
          missingPricing: costless.filter(
            (model) => resolveRates(model, now) === null
          ),
        };
      }
    );
