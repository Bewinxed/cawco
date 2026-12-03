/**
 * What a ChatGPT session kept on its own plan offers (core `isOnePlan`,
 * hub chatgpt-offer.ts): at its plan's limit, or left on no account, to
 * continue on the person's OpenAI API key or on another agent or model.
 * Said on the dashboard. What the fleet says of the plan itself is
 * `onePlanWords`; the At the limit block's note, which the native app draws
 * too, is `accountsWords.atLimit.onePlan`.
 */

export const chatgptPlanWords = {
  // ── The offer, beside a stopped ChatGPT session's line and tray chip ─────
  /** The action that continues it on the OpenAI API-key account signed in on its machine. */
  key: "Continue on your API key",
  /** What that action costs, under it. */
  keyCost: "Charged per token to your OpenAI API key",
  /** The action that opens Continue, to pick another agent or model. */
  other: "Continue on another agent or model",
  /** The way on after what stopped it, with an API key signed in on its machine. */
  way: "Continue it on your API key or on another agent or model",
  /** The same with no API key that can run it there. */
  wayNoKey: "Continue it on another agent or model",
} as const;
