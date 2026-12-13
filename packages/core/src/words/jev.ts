import { unhandled } from "../unhandled";

/**
 * Configure › Models CawCo uses, its Jev group: what is wrong with Jev's
 * route that the person fixes there (hub jev.ts `jevTrouble`, read in
 * `GET /api/jev`). Said once, here, never under a conversation: every Jev
 * caller (suggestions, meaning rules, fleet watch, placement) goes quiet
 * while it stands.
 */

/** What the route's API refused for: its credit ran out (402), or its key (401). */
export type JevTroubleKind = "credit" | "key";

/** The fixable refusal Jev's route last met, and when. */
export interface JevTrouble {
  /** When the refusal came, epoch ms. */
  at: number;
  kind: JevTroubleKind;
  route: "typesafe" | "openrouter";
}

/** OpenRouter's page where an account adds credit. */
const OPENROUTER_CREDITS_URL = "https://openrouter.ai/settings/credits";

/**
 * The trouble's lines under Jev's route: what failed, with its status in
 * parentheses, and the fix; `href` when the fix is on another site.
 */
export const jevTroubleWords = (
  trouble: JevTrouble
): { said: string; fix: string; href?: string } => {
  switch (trouble.route) {
    case "openrouter":
      return trouble.kind === "credit"
        ? {
            said: "OpenRouter's credit ran out, so Jev is not answering (402).",
            fix: "Add credit on OpenRouter",
            href: OPENROUTER_CREDITS_URL,
          }
        : {
            said: "OpenRouter refused its key, so Jev is not answering (401).",
            fix: "Disconnect OpenRouter above, then connect it again.",
          };
    case "typesafe":
      return trouble.kind === "credit"
        ? {
            said: "TypeSafe's credit ran out, so Jev is not answering (402).",
            fix: "Add credit to the TypeSafe account.",
          }
        : {
            said: "TypeSafe refused the key held here, so Jev is not answering (401).",
            fix: "Paste a new key and save it.",
          };
    default:
      return unhandled("route", trouble.route);
  }
};
