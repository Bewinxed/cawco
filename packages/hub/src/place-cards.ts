/**
 * Setup pages from before 2026-11-05 asked where a project's work runs on a
 * decision card, `place`, which a member in Decision rules could settle. The
 * question is the person's alone now, and no card (place-question.ts), so
 * each such card leaves its page: once, as the hub starts, through the
 * page's own revision path, as a removed kind's cards are refiled. Its log
 * in the project's folder keeps what was settled. A page that could not be
 * revised is said, and tried again at the next start.
 */
import { ElysiaStatus } from "elysia";
import type { ArtifactRow } from "./db/artifacts";
import { PLACE_CARDS_REMOVED } from "./db/migration-names";
import { withoutCardStatements } from "./decision-program";
import { isSetupPage, PLACE_CARD } from "./setup";

export interface PlaceCardsDeps {
  readonly dataMigrated: (name: string) => boolean;
  readonly markDataMigrated: (name: string) => void;
  readonly pages: () => ArtifactRow[];
  /** A page's program, when it has one. */
  readonly program: (id: string) => string | undefined;
  /** Merges statements into a page, as its session would; its problem when they don't go. */
  readonly revise: (
    owner: string,
    id: string,
    statements: string
  ) => Promise<unknown>;
  /** The card has no member on it any more. */
  readonly withdrawn: (artifactId: string, card: string, at: Date) => void;
}

/** The pass, once every page took it. */
export const removePlaceCardsOnce = async (
  deps: PlaceCardsDeps
): Promise<void> => {
  if (deps.dataMigrated(PLACE_CARDS_REMOVED)) {
    return;
  }
  let removed = 0;
  let left = 0;
  for (const page of deps.pages()) {
    const program = isSetupPage(page) ? deps.program(page.id) : undefined;
    const statements = program && withoutCardStatements(program, PLACE_CARD);
    const owner = page.madeBy ?? page.instanceId;
    if (!(statements && owner)) {
      continue;
    }
    const why = await deps.revise(owner, page.id, statements).then(
      (revised) =>
        revised instanceof ElysiaStatus
          ? JSON.stringify(revised.response)
          : undefined,
      (error: unknown) =>
        error instanceof Error ? error.message : String(error)
    );
    if (why === undefined) {
      deps.withdrawn(page.id, PLACE_CARD, new Date());
      removed += 1;
    } else {
      left += 1;
      console.warn(`[setup] ${page.id}: its place card stays: ${why}`);
    }
  }
  if (left === 0) {
    deps.markDataMigrated(PLACE_CARDS_REMOVED);
  }
  console.info(`[setup] ${removed} place card(s) removed from setup pages`);
};
