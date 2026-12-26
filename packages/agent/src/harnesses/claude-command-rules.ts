/**
 * The person's `Bash(…)` rules on Claude Code, held to every command a line
 * runs (command-line.ts). Claude Code holds them itself, to the commands it
 * finds in the line and past a fixed set of wrappers, and says that a rule
 * doesn't match `sh -c '…'` or a program by its path
 * (code.claude.com/docs/en/permissions, "What a Bash rule doesn't match"). A
 * hook CawCo answers (claude.ts) asks here about the rest. The rules are those
 * Claude Code holds, by its own word (`listPermissionRules`), so every file
 * they stand in counts as it does there.
 *
 * It offers no matcher of its own to ask, so what a pattern matches is read as
 * that page says: a `*` is any text, a ` *` at the end the bare command too
 * where it is the pattern's only one, `:*` at the end the same as ` *`, and a
 * rule with no `*` is one exact command.
 */
import { refusedCallWords } from "@cawco/core/words/refused-calls";
import { commandsIn } from "./command-line";
import {
  globbed,
  isOf,
  mayBe,
  type Pattern,
  plainly,
  spellingsOf,
  unsaidIn,
} from "./command-match";

/** A rule Claude Code holds, as it lists it. */
export interface ListedRule {
  readonly behavior: "ask" | "deny";
  readonly rule: string;
  /** Where it is set, by Claude Code's name for the source. */
  readonly source: string;
}

/** What the rules say of a command: `why` names the rule, for the person and the model. */
export interface CommandRuling {
  readonly effect: ListedRule["behavior"];
  readonly why: string;
}

const COMMAND_RULE = /^Bash\((.+)\)$/su;
/** A rule over one of the call's other inputs, `Bash(run_in_background:true)`. */
const INPUT_RULE =
  /^(?:command|dangerouslyDisableSandbox|description|run_in_background|timeout)\s*:/u;
const ANY_AFTER = /:\*$/u;

/** Whether `rule` is over what a shell command says. */
const isCommandRule = (rule: string): boolean => {
  const [, held] = COMMAND_RULE.exec(rule) ?? [];
  return held !== undefined && held !== "*" && !INPUT_RULE.test(held);
};

const patternsOf = (rule: string): readonly Pattern[] => {
  const [, held = ""] = COMMAND_RULE.exec(rule) ?? [];
  const text = held.replace(ANY_AFTER, " *");
  return [...new Set([text, plainly(text)])].map((one) =>
    // Only where the last `*` is the pattern's one may nothing stand for it.
    globbed(one, one.endsWith(" *") && one.indexOf("*") === one.length - 1)
  );
};

/** What `rules` say of the command line `line`: a denial before an ask, and a rule that covers a command before one that only may. */
export const commandRuling = (
  rules: readonly ListedRule[],
  line: string
): CommandRuling | undefined => {
  const held = rules
    .filter(({ rule }) => isCommandRule(rule))
    .map((rule) => ({ ...rule, patterns: patternsOf(rule.rule) }));
  if (held.length === 0) {
    return;
  }
  const ran = commandsIn(line).flatMap(spellingsOf);
  const unsaid = ran.filter((one) => unsaidIn(one) !== undefined);
  for (const effect of ["deny", "ask"] as const) {
    const these = held.filter(({ behavior }) => behavior === effect);
    const covering = these.find(({ patterns }) =>
      ran.some((one) => patterns.some((pattern) => isOf(one, pattern)))
    );
    if (covering) {
      const said = saidOf(covering);
      return {
        effect,
        why:
          effect === "deny"
            ? refusedCallWords.byRule([said])
            : refusedCallWords.askedByRule(said),
      };
    }
    for (const rule of these) {
      const may = unsaid.find((one) =>
        rule.patterns.some((pattern) => mayBe(one, pattern))
      );
      if (may) {
        return {
          effect,
          why: refusedCallWords.commandUntold(
            saidOf(rule),
            unsaidIn(may) ?? { text: line }
          ),
        };
      }
    }
  }
};

const saidOf = ({ rule, source }: ListedRule) => ({
  rule,
  where: refusedCallWords.claudeSource(source),
});
