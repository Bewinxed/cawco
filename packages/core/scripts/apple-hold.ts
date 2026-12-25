/**
 * The hold on the iOS and macOS app's code: while {@link MARKER} stands, a
 * change leaves the hand-written files under apps/apple alone
 * (scripts/apple-hold-check.ts), and the check of the app's tool-call rules
 * lets their code wait (tool-presentation.ts).
 */
import { existsSync } from "node:fs";
import { join } from "node:path";

/**
 * @public Read at run time; no module imports it: scripts/check.ts reads it
 * off the syntax (scripts/lib/check-inputs.ts) and keys each check that
 * imports this module on it.
 */
export const checkReads = ["apps/apple/PAUSED"];

/** While this file stands, the app's code is on hold. Deleting it lifts the hold. */
export const MARKER = "apps/apple/PAUSED";

/** Whether the app's code is on hold. */
export const appleHeld = (): boolean =>
  existsSync(join(import.meta.dir, "../../..", MARKER));
