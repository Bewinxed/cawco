import { createHash } from "node:crypto";
import type { LimitReset } from "@cawco/core/usage/types";

/**
 * The id an unused reset's use is sent under: the account, the provider's id
 * for the reset, and how many of it stood unused as it was read. Both
 * providers answer a second send of one id as the first ("reuse the same
 * value when retrying that attempt", Codex's `idempotencyKey`; Claude Code
 * keeps its `request_id` for a claim it never heard back from). Made from
 * the reset itself, it is the same after a reload, a restart, or on another
 * machine, with nothing to keep: only a reading that shows the reset used
 * makes the next one's differ.
 */
export const requestOf = (
  accountId: string,
  reset: Pick<LimitReset, "id" | "left"> & { total: number }
): string =>
  createHash("sha256")
    .update(
      JSON.stringify([accountId, reset.id, reset.total, reset.left]),
      "utf8"
    )
    .digest("hex")
    // @limit external: Claude Code sends no request id over 64 characters (2.1.330's `/^[A-Za-z0-9_-]{1,64}$/`)
    .slice(0, 64);
