/**
 * What the person reads where a harness refused a call with nobody asked
 * (core harness.ts `CALL_REFUSED`): its first sentence titles the line, and
 * what the call was, why it was refused and how to allow it stand under it.
 */

import { spawnWords } from "./spawn";

/** One of a harness's deny rules, as it holds it, and where it is set. */
export interface DenyRule {
  readonly rule: string;
  readonly where: string;
}

const CHANGE_THE_RULE = "Change the rule to allow this.";

const ENDED = /[.?!]$/u;

/** `said` as a sentence of its own. */
const sentence = (said: string): string =>
  ENDED.test(said.trim()) ? said.trim() : `${said.trim()}.`;

export const refusedCallWords = {
  /** The line: `tool` as the harness names it, `what` the call's command, file or address, `why` one of the reasons below. */
  line: (
    harness: string,
    tool: string | undefined,
    what: string | undefined,
    why: string
  ): string =>
    [
      `${harness} refused ${tool ? `this ${tool} call` : "a call"} without asking you.`,
      ...(what ? [what] : []),
      why,
    ].join("\n"),

  /** A deny rule covers the call: `rules` are those that may, none where the harness doesn't say. */
  byRule: (rules: readonly DenyRule[]): string => {
    const [only, ...others] = rules;
    if (!only) {
      return `A deny rule in its settings covers it. ${CHANGE_THE_RULE}`;
    }
    if (others.length === 0) {
      return `A deny rule covers it: ${only.rule}, in ${only.where}. ${CHANGE_THE_RULE}`;
    }
    return [
      "One of these deny rules covers it:",
      ...rules.map(({ rule, where }) => `${rule}, in ${where}`),
      CHANGE_THE_RULE,
    ].join("\n");
  },

  /** What OpenCode answers a call its own rule refuses, naming the rule as its config writes it. */
  opencodeDenied: (
    action: string,
    rule: { readonly action: string; readonly resource: string }
  ): string =>
    `Permission denied: ${action}, by the rule "${rule.action} ${rule.resource}"`,

  /** What OpenCode answers a command it can't take apart (`reason`, its own word) while a deny rule stands. */
  opencodeUnread: (action: string, reason: string): string =>
    `Permission denied: ${action}. A deny rule stands, and this command can't be checked against it (${reason}): rewrite it without eval or other dynamic execution`,

  /** OpenCode's own rules refused it: `said` names the action, and the rule where OpenCode told it (`opencodeDenied`). */
  byOpencodeRule: (said: string): string =>
    `${sentence(said)} A deny rule in OpenCode's settings or this session's covers it. ${CHANGE_THE_RULE}`,

  /** Where a scope of Antigravity's `/permissions` keeps its rules. */
  agyScope: (scope: "global" | "project" | "shared"): string => {
    switch (scope) {
      case "global":
        return "your Antigravity settings on this machine";
      case "shared":
        return "the rules your Antigravity apps share";
      case "project":
        return "the project's Antigravity rules";
      default:
        return scope satisfies never;
    }
  },

  /** One of the person's Antigravity rules that doesn't read, so it stands for every call it could be about. */
  agyRuleUnread: ({ rule, where }: DenyRule): string =>
    `CawCo can't read the rule ${rule}, in ${where}, so it holds for every call it could be about. Write it as action(target), like command(git push).`,

  /** A command that can't be told before it runs (`reason`, the scanner's word), with a rule over commands standing. */
  agyCommandUntold: ({ rule, where }: DenyRule, reason: string): string =>
    `This command can't be checked against the rule ${rule}, in ${where}, because part of it is only known as it runs (${reason}). Write the command out plainly.`,

  /** The file the person's Antigravity rules are in doesn't read (`why`). */
  agyRulesUnread: (why: string): string =>
    `Your Antigravity rules couldn't be read, so no call they could be about runs (${why}). Fix the file, then try again.`,

  /** The session's mode refuses whatever isn't allowed already (Claude Code's `dontAsk`). */
  byMode: `This session's permission mode refuses anything not already allowed. Pick ${spawnWords.modes.default} to be asked.`,

  /** Claude Code's Auto mode refused it, for `said` where it says why. */
  byAuto: (said: string | undefined): string =>
    `${said ? `${sentence(said)} ` : ""}${spawnWords.modes.auto} mode never asks about this. Pick ${spawnWords.modes.default} to approve it yourself.`,

  /** Any other refusal, for `said` where the harness says why. */
  otherwise: (said: string | undefined): string =>
    said ? sentence(said) : "It didn't say why.",

  /** Where each source of Claude Code's rules is set, by its name for the source. */
  claudeSource: (source: string): string => {
    switch (source) {
      case "userSettings":
        return "your Claude Code settings on this machine";
      case "projectSettings":
        return "the project's shared Claude Code settings";
      case "localSettings":
        return "the project's Claude Code settings on this machine";
      case "policySettings":
        return "your organization's Claude Code settings";
      case "flagSettings":
        return "CawCo's own Claude Code settings";
      case "cliArg":
        return "CawCo's denied tools";
      default:
        return "this session's own rules";
    }
  },
};
