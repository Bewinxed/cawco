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

/** What keeps a command from being held to a rule: a part of it as it is written, or, `unread`, the whole of one too much to read. */
export interface UntoldPart {
  readonly text: string;
  readonly unread?: true;
}

const CHANGE_THE_RULE = "Change the rule to allow this.";

const ENDED = /[.?!]$/u;

/** `said` as a sentence of its own. */
const sentence = (said: string): string =>
  ENDED.test(said.trim()) ? said.trim() : `${said.trim()}.`;

/** As much of a command's `part` as says which one it is. */
// @limit measured: a line of the refusal, as wide as the transcript draws one
const LONGEST_PART = 80;
const shortened = (part: string): string => {
  const [line = ""] = part.trim().split("\n");
  return line.length > LONGEST_PART || line !== part.trim()
    ? `\`${line.slice(0, LONGEST_PART)}…\``
    : `\`${line}\``;
};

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

  /** A rule of the person's asks before the call runs. */
  askedByRule: ({ rule, where }: DenyRule): string =>
    `A rule of yours asks about it first: ${rule}, in ${where}.`,

  /** What OpenCode answers a call its own rule refuses, naming the rule as its config writes it. */
  opencodeDenied: (
    action: string,
    rule: { readonly action: string; readonly resource: string }
  ): string =>
    `Permission denied: ${action}, by the rule "${rule.action} ${rule.resource}"`,

  /** What OpenCode answers a command that may be the one its rule refuses, by a `part` nothing says before it runs. */
  opencodeUntold: (
    action: string,
    rule: { readonly action: string; readonly resource: string },
    part: UntoldPart
  ): string =>
    `Permission denied: ${action}. ${refusedCallWords.commandUntold({ rule: `"${rule.action} ${rule.resource}"`, where: "OpenCode's settings" }, part)}`,

  /** What OpenCode answers a command it can't take apart (`reason`, its own word) while a deny rule stands. */
  opencodeUnread: (action: string, reason: string): string =>
    `Permission denied: ${action}. A deny rule stands, and this command can't be checked against it (${reason}): rewrite it without eval or other dynamic execution`,

  /** OpenCode's own rules refused it: `said` names the action, and the rule where OpenCode told it (`opencodeDenied`). */
  byOpencodeRule: (said: string): string =>
    `${sentence(said)} A deny rule in OpenCode's settings or this session's covers it. ${CHANGE_THE_RULE}`,

  /** Where a file of Codex's rules stands. */
  codexSource: ({
    file,
    whose,
  }: {
    readonly file: string;
    readonly whose: "account" | "machine" | "person";
  }): string => {
    switch (whose) {
      case "person":
        return `your Codex rules (${file})`;
      case "machine":
        return `this machine's Codex rules (${file})`;
      case "account":
        return `this account's Codex rules (${file})`;
      default:
        return whose satisfies never;
    }
  },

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

  /** A command that may be the one a rule names, by a `part` of it nothing says before it runs, or as it is too much to read. */
  commandUntold: ({ rule, where }: DenyRule, part: UntoldPart): string =>
    part.unread
      ? `This command is too much to read at once, so it can't be checked against the rule ${rule}, in ${where}. Write it more simply, or as several commands, and it can be checked.`
      : `This command can't be checked against the rule ${rule}, in ${where}: what ${shortened(part.text)} comes to is only known as it runs. Write that part out in the command itself, and it can be checked.`,

  /** The person's command rules couldn't be held to a command (`why`). */
  commandUnread: (why: string): string =>
    `Your rules for commands couldn't be checked, so this one did not run (${why}). Run it again.`,

  /** The file the person's Antigravity rules are in doesn't read (`why`). */
  agyRulesUnread: (why: string): string =>
    `Your Antigravity rules couldn't be read, so no call they could be about runs (${why}). Fix the file, then try again.`,

  /** The person's Codex rules don't read (`why`, Codex's own words). */
  codexRulesUnread: (why: string): string =>
    `Your Codex rules couldn't be read, so no command runs until they can be (${why}). Fix the file, then try again.`,

  /** The session's mode refuses whatever isn't allowed already (Claude Code's `dontAsk`). */
  byMode: `This session's permission mode refuses anything not already allowed. Pick ${spawnWords.modes.default} to be asked.`,

  /** Claude Code's Auto mode refused it, for `said` where it says why. */
  byAuto: (said: string | undefined): string =>
    `${said ? `${sentence(said)} ` : ""}${spawnWords.modes.auto} mode never asks about this. Pick ${spawnWords.modes.default} to approve it yourself.`,

  /** The model's words for a call the person said no to, where they gave none. */
  declined: "The person declined this command. Don't run it another way.",

  /** The model's words for a call whose turn ended before the person answered. */
  turnOver:
    "The turn ended before this command was approved, so it did not run.",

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
