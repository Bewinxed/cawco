import type { LintConfiguredRule } from "golar/unstable";

/** The design rules, as golar.config.ts hands them to Golar (index.mjs). */
export declare const designRules: LintConfiguredRule[];

/** house/no-separator-glyph, as golar.config.ts hands it the dashboard and the words (index.mjs). */
export declare const separatorRule: LintConfiguredRule;
/** house/shadow-in-script-css: shadows off the ladder in CSS written in TS (packages/preview, packages/agent). */
export declare const scriptCssShadowRule: LintConfiguredRule;
/** house/no-dev-hooks: development branches, page globals under `__` and the old dev handles in the dashboard's and core's feature code. */
export declare const devHooksRule: LintConfiguredRule;
/** house/no-tooling-context: a context the dashboard's feature code provides that only its tooling sets. */
export declare const toolingContextRule: LintConfiguredRule;
