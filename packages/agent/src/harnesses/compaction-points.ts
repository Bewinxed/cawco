/**
 * Where each harness compacts a session on its own, in tokens of context:
 * what its result frame says as `compactsAt` (core harness.ts
 * `NeutralResultMessage`), which the hub files the session's open items
 * short of (hub at-limit.ts `fileDue`). Each is the harness's own rule, read
 * from the version CawCo installs; undefined when it compacts at no point it
 * says. Claude Code says its own point (claude.ts `#readCompactsAt`).
 */

/**
 * pi 1.11.0 compacts once a session's context passes its model's window less
 * its compaction setting's reserve, when compaction is on
 * (`dist/core/compaction/compaction.js` `shouldCompact`: `if (!settings.enabled)
 * return false; return contextTokens > contextWindow -
 * settings.reserveTokens;`), the reserve the session's own setting, 16,384
 * by default (`dist/core/settings-defaults.js`).
 */
export const piCompactsAt = (
  contextWindow: number | undefined,
  settings: { enabled: boolean; reserveTokens: number }
): number | undefined =>
  settings.enabled && contextWindow && contextWindow > 0
    ? contextWindow - settings.reserveTokens
    : undefined;

/** OpenCode's own floor under its default buffer (`RESERVE_MIN` in its session/compaction.ts). */
const OPENCODE_BUFFER_FLOOR = 16_000;

/** The share of the window OpenCode keeps free by default (`RESERVE_SHARE` there). */
const OPENCODE_BUFFER_SHARE = 0.15;

/**
 * OpenCode 2.6.7 compacts once a session's context reaches its model's
 * usable window (the smaller of its input and context limits when it has
 * both, else whichever it has) less its config's `compaction.buffer`: a
 * token count, or a share of the window such as "20%". A buffer of the whole window or more, or
 * none, leaves the default: less 15% of it, at least 16,000 on a window of
 * 32,000 or more. Nothing when `compaction.auto` is false. Its source:
 * packages/core/src/session/compaction.ts `calculateCeiling` and
 * `inputWindow`, its buffer and `auto` each config document's in turn. The
 * limits are the location's catalog's (`GET /api/model`), which already
 * holds what OpenCode caps them at: a Claude model above 432,000 at 432,000,
 * so it compacts at 367,200, and GPT models at their plan's (2.6.0).
 * Since 2.3.1 it writes the summary ahead of the point in the background and
 * swaps it in there: the point itself is the same.
 */
export const opencodeCompactsAt = (
  limit: { context: number; input?: number },
  config: { auto?: boolean; buffer?: string | number }
): number | undefined => {
  if (config.auto === false) {
    return;
  }
  const usable =
    limit.input && limit.context
      ? Math.min(limit.input, limit.context)
      : limit.input || limit.context;
  if (usable <= 0) {
    return;
  }
  const buffer =
    typeof config.buffer === "string"
      ? Math.round((usable * Number.parseFloat(config.buffer)) / 100)
      : config.buffer;
  if (buffer !== undefined && buffer < usable) {
    return usable - buffer;
  }
  return (
    usable -
    Math.max(
      Math.floor(usable * OPENCODE_BUFFER_SHARE),
      usable >= 2 * OPENCODE_BUFFER_FLOOR ? OPENCODE_BUFFER_FLOOR : 0
    )
  );
};
