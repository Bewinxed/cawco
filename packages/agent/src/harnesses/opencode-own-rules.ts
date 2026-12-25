/**
 * What the person's own OpenCode rules say of a call, read inside CawCo's
 * plugin. CawCo's ask for every command and edit stands after the configs'
 * rules and decides over them (opencode-rules.ts), so the plugin's `evaluate`
 * hook asks the same list without it ({@link ownVerdict}): a deny there is a
 * denial in every mode, and an ask there is the person's to answer. OpenCode's
 * own code reads the rules and the commands (`@opencode/core`, of the release
 * CawCo runs).
 */
import { homedir } from "node:os";
import { isAbsolute, relative, resolve } from "node:path";
import { refusedCallWords } from "@cawco/core/words/refused-calls";
import { evaluate, fromRules, hasDeny } from "@opencode/core/permission/policy";
import { scan } from "@opencode/core/shell/scan";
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

/**
 * What the configs' own rules say of `asked`, CawCo's asks left out: a denial,
 * an ask, or nothing. `rules` are the agent's, its first `defaults` OpenCode's
 * own, whose verdicts stay as they were.
 */
export const ownVerdict = (
  rules: readonly OpencodeRule[],
  defaults: number,
  asked: Asked
): Verdict | undefined => {
  const theirs = (rule: OpencodeRule): boolean => !isCawcoAsk(rule);
  const configured = new Set(rules.slice(defaults).filter(theirs));
  const policy = fromRules(rules.filter(theirs));
  const deciding = asked.resources
    .map((resource) => evaluate(policy, asked.action, resource))
    .filter((rule) => configured.has(rule));
  const denied = deciding.find(({ effect }) => effect === "deny");
  if (denied) {
    return {
      effect: "deny",
      message: refusedCallWords.opencodeDenied(asked.action, denied),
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
  return deciding.some(({ effect }) => effect === "ask")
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
