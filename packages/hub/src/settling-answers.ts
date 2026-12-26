import type { ChoiceEntry, SettledBy } from "@cawco/core/choices";
import type { Member } from "@cawco/core/decides";
import type { DecisionCard } from "@cawco/core/decisions";
import type { QuestionClose } from "@cawco/core/doc-meta";
import type { problem } from "elysia";
import type { ArtifactRow } from "./db/artifacts";
import type { FolderProblem } from "./decision-page";

/** A card's withdrawal (`question_close`): when, by which session, what it asked and why it asks no more. */
export interface CardWithdrawal {
  at: Date;
  by: string;
  question: string;
  why: string;
}

/** A page's cards as a brief reads them: the page, the cards to settle, all its cards, its picks, and the agent's closes (`question_close`) by card id. */
export interface PageCards {
  all: DecisionCard[];
  cards: DecisionCard[];
  closes: Readonly<Record<string, QuestionClose>>;
  row: ArtifactRow;
  state: Record<string, ChoiceEntry>;
}

/** What settling.ts `routed` answers: each card's line by its id, or the folder's refusal when the table does not read off it. */
export type CardsRouted = Record<string, string> | FolderProblem;

/** The member a session settles a card for, and how it signs (settling.ts `settler`). */
export type Signing = Pick<SettledBy, "by" | "name" | "runs"> & {
  member: Member;
};

/** Why a session may not settle a card: a card the person decides is his alone, the asker's is its writer's, an agent member's is its session's (settling.ts `settler`). */
export type SettleProblem =
  | ReturnType<
      typeof problem<403, { code: "settle-asker-writer-only"; detail: string }>
    >
  | ReturnType<
      typeof problem<403, { code: "settle-yours-only"; detail: string }>
    >
  | ReturnType<
      typeof problem<403, { code: "settle-member-only"; detail: string }>
    >;

/** What settling.ts `settler` answers: how it signs, or why it may not. The folder's refusal when the table does not read off it. */
export type Settler = Signing | SettleProblem | FolderProblem;

/** A member's answer, as its push says it. */
export interface Decided {
  artifactId: string;
  card: string;
  label: string;
  member: string;
  /** The page's name in its project. */
  page: string;
  projectId: string | null;
  question: string;
  why: string;
}
