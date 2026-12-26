/**
 * What the person's own OpenCode rules say of a call, read inside CawCo's
 * plugin. CawCo's ask for every command and edit stands after the configs'
 * rules and decides over them (opencode-rules.ts), so the plugin's `evaluate`
 * hook asks the same list without it ({@link ownVerdict}): a deny there is a
 * denial in every mode, and an ask there is the person's to answer. OpenCode's
 * own code reads the rules and matches them (`@opencode/core`, of the release
 * CawCo runs). It matches each command as the line writes it; the plugin asks
 * the same list about every command the line runs (command-line.ts) too, so a
 * rule holds however its command is written.
 */
import { homedir } from "node:os";
import { isAbsolute, relative, resolve } from "node:path";
import { OPENCODE } from "@cawco/core/harness/opencode";
import {
  refusedCallWords,
  type UntoldPart,
} from "@cawco/core/words/refused-calls";
import {
  evaluate,
  fromRules,
  hasDeny,
  relevant,
} from "@opencode/core/permission/policy";
import { scan } from "@opencode/core/shell/scan";
import { commandsIn } from "./command-line";
import {
  globbed,
  mayBe,
  plainly,
  spellingsOf,
  unsaidIn,
  wordsOf,
} from "./command-match";
import type { Ran } from "./command-words";
import { CAWCO_ASKS, type OpencodeRule } from "./opencode-rules";

const isCawcoAsk = (rule: OpencodeRule): boolean =>
  CAWCO_ASKS.some(
    ({ action, resource, effect }) =>
      rule.action === action &&
      rule.resource === resource &&
      rule.effect === effect
  );

/** A permission request as OpenCode evaluates it. */
export interface Asked {
  readonly action: string;
  readonly metadata?: Readonly<Record<string, unknown>>;
  readonly resources: readonly string[];
}

/** What a set of rules says of a request. */
type Verdict =
  | { readonly effect: "ask" }
  | { readonly effect: "deny"; readonly message: string };

/** The rule of `rules` that denies `asked`, if one does. */
export const denyingRule = (
  rules: readonly OpencodeRule[],
  { action, resources }: Asked
): OpencodeRule | undefined =>
  resources
    .map((resource) => evaluate(fromRules(rules), action, resource))
    .find(({ effect }) => effect === "deny");

const SHELL: ReadonlySet<string> = new Set(OPENCODE.tools.shell);

/** What the rules decide of one command, and the part of it nothing says before it runs where it only may be the rule's. */
interface Decided {
  readonly part?: UntoldPart;
  readonly rule: OpencodeRule;
}

/**
 * The rules of `policy` that decide the commands `line` runs. The last rule
 * that matches a command decides, as in OpenCode, whichever of its spellings
 * it matches: the one of `resources`, as the line writes it, or one of the
 * plain ones ({@link spellingsOf}). So an exception stands however it is
 * written. A command nothing says whole is decided by a later rule it may be.
 */
const onCommands = (
  rules: readonly OpencodeRule[],
  action: string,
  line: string,
  resources: readonly string[]
): Decided[] => {
  const theirs = relevant(fromRules(rules), action);
  if (theirs.every(({ effect }) => effect === "allow")) {
    return [];
  }
  // Each rule as it is written, and behind it with its quotes read, as the
  // commands are: `asWritten` is the person's own of each.
  const asWritten = new Map<OpencodeRule, OpencodeRule>();
  const about = theirs.flatMap((rule) => {
    const resource = plainly(rule.resource);
    const plain = { ...rule, resource };
    asWritten.set(plain, rule);
    return resource === rule.resource ? [rule] : [rule, plain];
  });
  const policy = fromRules(about);
  const written = new Map<string, string>();
  for (const resource of resources) {
    const [only, ...others] = commandsIn(resource);
    if (only && others.length === 0) {
      written.set(JSON.stringify(only), resource);
    }
  }
  return commandsIn(line).flatMap((ran: Ran) => {
    const spelled = spellingsOf(ran);
    const own = written.get(JSON.stringify(ran));
    const deciding = [
      ...spelled.map((one) => wordsOf(one).join(" ")),
      ...(own === undefined ? [] : [own]),
    ].map((text) => evaluate(policy, action, text));
    const at = Math.max(...deciding.map((rule) => about.lastIndexOf(rule)));
    const decided = about[at];
    const unsaid = spelled.filter((one) => unsaidIn(one) !== undefined);
    return [
      ...(decided ? [{ rule: asWritten.get(decided) ?? decided }] : []),
      ...about.slice(at + 1).flatMap((later) => {
        const may =
          later.effect === "allow"
            ? undefined
            : unsaid.find((one) =>
                mayBe(one, globbed(later.resource.replaceAll("?", "*")))
              );
        return may
          ? [
              {
                part: unsaidIn(may) ?? { text: line },
                rule: asWritten.get(later) ?? later,
              },
            ]
          : [];
      }),
    ];
  });
};

/**
 * What the configs' own rules say of `asked`, CawCo's asks left out: a denial,
 * an ask, or nothing. `rules` are the agent's, its first `defaults` OpenCode's
 * own, whose verdicts stay as they were. `line` is the whole command line a
 * shell call runs.
 */
export const ownVerdict = (
  rules: readonly OpencodeRule[],
  defaults: number,
  asked: Asked,
  line: string | undefined
): Verdict | undefined => {
  const theirs = (rule: OpencodeRule): boolean => !isCawcoAsk(rule);
  const configured = new Set(rules.slice(defaults).filter(theirs));
  const policy = fromRules(rules.filter(theirs));
  const deciding: Decided[] = [
    ...asked.resources.map((resource) => ({
      rule: evaluate(policy, asked.action, resource),
    })),
    ...(SHELL.has(asked.action)
      ? onCommands(
          rules.filter(theirs),
          asked.action,
          line ?? asked.resources.join("\n"),
          asked.resources
        )
      : []),
  ].filter(({ rule }) => configured.has(rule));
  const denied = deciding.filter(({ rule }) => rule.effect === "deny");
  const decided = denied.find(({ part }) => part === undefined) ?? denied[0];
  if (decided) {
    const { part, rule } = decided;
    return {
      effect: "deny",
      message:
        part === undefined
          ? refusedCallWords.opencodeDenied(asked.action, rule)
          : refusedCallWords.opencodeUntold(asked.action, rule, part),
    };
  }
  // A command OpenCode can't take apart, which no deny rule can be held to:
  // refused while one stands, as its own shell tool does
  // (shell/permissions.ts `UnverifiableError`).
  const unread = asked.metadata?.reason;
  if (
    typeof unread === "string" &&
    hasDeny(fromRules([...configured]), asked.action)
  ) {
    return {
      effect: "deny",
      message: refusedCallWords.opencodeUnread(asked.action, unread),
    };
  }
  return deciding.some(({ rule }) => rule.effect === "ask")
    ? { effect: "ask" }
    : undefined;
};

/** A `cd` target that is only a path: nothing the shell expands but a leading `~`. */
const PLAIN_PATH = /^[\w./~@%+=:,-]+$/u;
/** The home a path starts from. */
const HOME = /^~(?=\/|$)/u;

/**
 * What OpenCode's own shell tool asks for `command` (shell/permissions.ts
 * `requests`), for the `shell` CawCo's plugin runs in a workspace: each folder
 * outside `directory` it works in, then each command in it on its own, so a
 * rule holds inside a compound line as it does in the built-in.
 */
export const shellRequests = (
  command: string,
  workdir: string | undefined,
  directory: string
): Asked[] => {
  const scanned = scan(command, "bash");
  if (scanned.kind === "opaque") {
    return [
      { action: "external_directory", resources: ["*"] },
      {
        action: "shell",
        resources: [command],
        metadata: { reason: scanned.reason },
      },
    ];
  }
  const base = resolve(directory, workdir ?? ".");
  const folders = [base];
  const commands: string[] = [];
  for (const { declaration, rawWords, resource } of scanned.commands) {
    const [head, target, ...rest] = rawWords;
    if (
      head === "cd" &&
      target !== undefined &&
      rest.length === 0 &&
      PLAIN_PATH.test(target)
    ) {
      folders.push(resolve(base, target.replace(HOME, homedir())));
    } else if (!declaration) {
      commands.push(resource);
    }
  }
  const outside = folders.filter((folder) => {
    const from = relative(directory, folder);
    return from.startsWith("..") || isAbsolute(from);
  });
  return [
    ...(outside.length > 0
      ? [
          {
            action: "external_directory",
            resources: outside.map((folder) => `${folder}/*`),
          },
        ]
      : []),
    {
      action: "shell",
      resources: commands.length > 0 ? commands : [command],
    },
  ];
};
