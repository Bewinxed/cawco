/** The sentences a permission card shows. */

import type { PermissionPresentation } from "../permission-presentation";
import type { GrantScope, StandingGrant } from "../standing-grants";
import { unhandled } from "../unhandled";
import { askWords } from "./asks";

/** Who asks and where, as an ask's head names them ("Caw in cockpit"): the project left out where it is the conversation's own (`here`). */
export const askerLine = (
  presentation: PermissionPresentation,
  here?: string
): string =>
  presentation.project && presentation.project !== here
    ? `${presentation.asker} in ${presentation.project}`
    : presentation.asker;

/** Who asks when a session's subagent does: the subagent by the label it was started with, and the session it works for. */
export const subagentAsker = (subagent: string, session: string): string =>
  `${subagent}, a subagent of ${session}`;

/** How far a standing grant reaches, as its sentence ends it. */
const grantReach: Record<GrantScope, string> = {
  restart: "until this session restarts",
  session: "for this session",
  workspace: "in this workspace",
  project: "for this project",
  account: "for this project on this account",
  everywhere: "everywhere",
};

/** A piece of a sentence that names code: its words, or the code itself. */
interface Piece {
  readonly code?: true;
  readonly text: string;
}

const plain = (text: string): Piece => ({ text });
const code = (text: string): Piece => ({ code: true, text });

const grantPieces = (grant: StandingGrant): readonly Piece[] => {
  switch (grant.kind) {
    case "command":
      return [plain("this command")];
    case "rule":
      return [code(grant.rule)];
    case "file":
      return [plain("edits to "), code(grant.path)];
    case "folder":
      return [plain("access to "), code(grant.path)];
    case "edits":
      return [plain("every file change")];
    default:
      return unhandled("read", grant);
  }
};

/** `items` as a sentence lists them, the last after `last`: "a, b and c". */
const listed = (
  items: readonly (readonly Piece[])[],
  last: string
): readonly Piece[] =>
  items.flatMap((item, at) => {
    if (at === 0) {
      return item;
    }
    return [plain(at === items.length - 1 ? last : ", "), ...item];
  });

/** The reaches a grant's button says itself, so the sentence over it says none. */
const grantButtonReach: Partial<Record<GrantScope, string>> = {
  restart: "Allow until restart",
  session: "Allow for this session",
};

/** The one reach the button names for all of `grants`; undefined where it names none. */
const buttonReach = (grants: readonly StandingGrant[]): string | undefined => {
  const [first] = grants;
  return first && grants.every((grant) => grant.scope === first.scope)
    ? grantButtonReach[first.scope]
    : undefined;
};

/** The button that gives `grants`, under {@link standingGrantLine}. */
export const standingGrantButton = (grants: readonly StandingGrant[]): string =>
  buttonReach(grants) ?? "Always allow";

/**
 * What pressing {@link standingGrantButton} saves, whole, in the sentence
 * over it: every rule its harness keeps, each with how far it reaches where
 * the button doesn't say it. The grants that reach as far are said together.
 */
export const standingGrantLine = (
  grants: readonly StandingGrant[]
): readonly Piece[] => {
  const said = buttonReach(grants);
  const byScope = Map.groupBy(grants, (grant) => grant.scope);
  return [
    plain("This would allow "),
    ...listed(
      [...byScope].map(([scope, reaching]) => [
        ...listed(reaching.map(grantPieces), " and "),
        ...(said ? [] : [plain(` ${grantReach[scope]}`)]),
      ]),
      ", and "
    ),
    plain("."),
  ];
};

/** Claude Code's call that puts its plan to the person before the work starts. */
export const isPlanAsk = (toolName: string): boolean =>
  toolName === "ExitPlanMode";

/** A permission's yes, and a proposed action's. */
export const APPROVE = "Approve";

/** A permission's yes, on every surface that asks it: a plan put to the person goes ahead. */
export const approveWord = (toolName: string): string =>
  isPlanAsk(toolName) ? askWords.goAhead : APPROVE;

/** A permission's no, a browser ask's and a proposed action's. */
export const DENY = "Deny";

/** Puts away an approved action that failed, or whose outcome is unknown, once it is read. */
export const REMOVE = "Remove";

/**
 * What a harness hears when the person denies its tool ask and gives no
 * words of their own: Claude Code reads it as the deny's message, and
 * OpenCode as its reject's, which fails the call with it and lets the turn
 * go on (a reject with no words ends OpenCode's step).
 */
export const PERMISSION_DENIED = "User denied permission";
