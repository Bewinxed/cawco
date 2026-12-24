/**
 * Where each harness compacts a session on its own, in tokens of context:
 * what its result frame says as `compactsAt` (core harness.ts
 * `NeutralResultMessage`), which the hub files the session's open items
 * short of (hub at-limit.ts `fileDue`). Each is the harness's own rule, read
 * from the version CawCo installs; undefined when it compacts at no point it
 * says. Claude Code says its own point (claude.ts `#readCompactsAt`).
 */

/**
 * pi 1.4.0 compacts once a session's context passes its model's window less
 * its compaction setting's reserve, when compaction is on
 * (`dist/core/compaction/compaction.js:173-176`: `if (!settings.enabled)
 * return false; return contextTokens > contextWindow -
 * settings.reserveTokens;`), the reserve the session's own setting, 16,384
 * by default (`dist/core/settings-defaults.js:10`).
 */
export const piCompactsAt = (
  contextWindow: number | undefined,
  settings: { enabled: boolean; reserveTokens: number }
): number | undefined =>
  settings.enabled && contextWindow && contextWindow > 0
    ? contextWindow - settings.reserveTokens
    : undefined;

/** OpenCode's own floor under its default buffer (`mm=16000` beside its compaction service). */
const OPENCODE_BUFFER_FLOOR = 16_000;

/** The share of the window OpenCode keeps free by default (`AR=0.15` beside it). */
const OPENCODE_BUFFER_SHARE = 0.15;

/**
 * OpenCode 2.3.0 compacts once a session's context reaches its model's
 * usable window (the smaller of its input and context limits when it has
 * both, else whichever it has) less its config's `compaction.buffer`: a
 * token count, or a share of the window such as "20%" (2.3.0's schema,
 * `Config.Compaction.Percent`). A buffer of the whole window or more, or
 * none, leaves the default: less 15% of it, at least 16,000 on a window of
 * 32,000 or more. Nothing when `compaction.auto` is false. Read from its
 * binary (`@opencode/cli-linux-x64` 2.3.0): `lm=(e,a)=>{let s=Gw(e);
 * if(s<=0)return Number.POSITIVE_INFINITY;let r=typeof a==="string"?
 * Math.round(s*Number.parseFloat(a)/100):a;if(r!==void 0&&r<s)return s-r;
 * return s-Math.max(Math.floor(s*AR),s>=2*mm?mm:0)}` with `Gw=(e)=>e.input&&
 * e.context?Math.min(e.input,e.context):e.input||e.context`, tested as
 * `if(Ge.reason==="auto"&&!L(Te,lm(Te.model.limit,Se.buffer),Ge.estimate))
 * return{status:"skipped"}`, its buffer and `auto` each config document's in
 * turn (`m.configure({…auto…,…buffer…})` of `y.info.compaction`).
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
