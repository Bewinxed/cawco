/**
 * What finished work brings back (Component Story Format 3, live
 * components): its report's outcome, then what it made, drawn in place
 * where CawCo can draw it and as a result chip where it lives elsewhere,
 * each chip with its live state, a press that opens it where it lives, and
 * its kind's acts behind its chevron (ReportMade, ThingReference). Each
 * story is one kind of work, light beside dark, over the parts' fleet with
 * the hub's answers stood in (result-fixtures.ts). The design graph's View
 * draws each at a desk's width and a phone's.
 */
import ResultChipPart from "./result-chip-part.svelte";

export default {
  title: "Parts/Result chip",
  component: ResultChipPart,
  args: { card: "main", menu: false },
};

/** A code change landed on main: its diff in place, file by file, and its commit's chip on main. */
export const CodeChange = {};

/** Work landed as a pull request: its diff in place, its commit's chip pushed, and the pull request's chip open. */
export const PullRequest = { args: { card: "pull" } };

/** A post sent on X: its chip sent, with undo among its acts. */
export const SentPost = { args: { card: "post" } };

/** A production deploy that failed: its chip failed, with roll back among its acts. */
export const FailedDeploy = { args: { card: "deploy" } };

/** A design result: the changed part drawn in place, and its commit's chip on main. */
export const DesignResult = { args: { card: "design" } };

/** The commit chip's acts open: open on GitHub, copy hash, revert, check out in a workspace. */
export const ChipMenu = { args: { card: "main", menu: true } };

/** Revert picked in the commit chip's menu: it asks first, saying the session that made it reverts and lands the revert. */
export const RevertAsked = {
  args: { card: "main", menu: true, ask: "Revert" },
};
