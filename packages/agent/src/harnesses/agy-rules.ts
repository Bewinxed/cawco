/**
 * The person's own Antigravity rules (`action(target)`, under `deny` and
 * `ask`), held for a CawCo session by its judge (agy-judge.ts).
 *
 * Antigravity's engine can't hold them all here. A workspace's command reaches
 * it as one quoted word of the executor's, an ask of its never says that a
 * rule raised it, it drops a rule it can't read with a line in its log, and
 * until 1.5.30 `agy acp` read none of `settings.json` (its issues 1966 and
 * 1785, https://github.com/google-antigravity/antigravity-cli/issues/1966). So
 * the judge reads each rule as Antigravity documents it
 * (antigravity.google/docs/permissions, checked against 1.6.4's own answers),
 * deny before ask. It goes once an ask of agy's names its rule and a
 * workspace's commands reach its engine whole. The rules over files, MCP tools
 * and addresses go to agy as well ({@link engineDenies}), which follows links
 * and reads addresses its own way.
 *
 * `allow` is read by nobody here: what a person lets their own agy do unasked
 * is no word on a CawCo mode.
 */
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from "node:path";
import { fileURLToPath } from "node:url";
import { AGY_DENIED_TOOLS, type AgyToolClass } from "@cawco/core/harness/agy";
import { isRecord } from "@cawco/core/is-record";
import { agyOwnHome } from "@cawco/core/paths/harnesses";
import { unhandled } from "@cawco/core/unhandled";
import { refusedCallWords } from "@cawco/core/words/refused-calls";
import { scan } from "@opencode/core/shell/scan";

/** Where the person set a rule. */
type Scope = "global" | "project" | "shared";

/** One rule of the person's, as they wrote it. */
interface AgyRule {
  readonly effect: "ask" | "deny";
  readonly scope: Scope;
  readonly text: string;
}

/** The folders a session works in. */
export interface AgyFolders {
  readonly cwd: string;
  /** The checkout its folder was cut from, whose rules are its own too. */
  readonly source?: string | undefined;
}

/** A call as the rules see it. */
export interface RuledCall {
  readonly args: Readonly<Record<string, unknown>>;
  readonly cwd: string;
  readonly kind: AgyToolClass;
  /** The tool's name, an MCP tool's as `mcp_<server>_<tool>`. */
  readonly tool: string;
}

/** What the rules say of a call: `why` names the rule, for the person and the model. */
export interface AgyRuling {
  readonly effect: "ask" | "deny";
  readonly why: string;
}

const RULE = /^([a-z_]+)\((.*)\)$/su;
const REGEX = "regex:";
const SPACES = /\s+/u;

/** The actions Antigravity documents, by the class of the tools here each covers; the web actions cover none CawCo leaves on. */
const COMMANDS = ["command", "unsandboxed"];
const FILES = ["read_file", "write_file"];
const ADDRESSES = ["read_url", "execute_url", "download_url"];

/** The calls a rule no one can read might be about. */
const GOVERNED: ReadonlySet<AgyToolClass> = new Set<AgyToolClass>([
  "shell",
  "terminal",
  "read",
  "write",
  "image",
  "mcp",
  "web",
]);

// ------------------------------------------------------------ the rules

/** What a file saved as "UTF-8 with BOM" opens with, which agy reads past. */
const BOM = "\uFEFF";

/** The JSON in `file`, none when there is no such file; throws on one that does not read. */
const jsonIn = (file: string): unknown => {
  if (!existsSync(file)) {
    return;
  }
  const text = readFileSync(file, "utf8");
  return Bun.JSONC.parse(text.startsWith(BOM) ? text.slice(1) : text);
};

const at = (value: unknown, ...keys: string[]): unknown => {
  let held = value;
  for (const key of keys) {
    held = isRecord(held) ? held[key] : undefined;
  }
  return held;
};

/** The deny and ask lists of `grants`; an entry that is no text is kept as it reads, a rule nobody can read. */
const listed = (grants: unknown, scope: Scope): AgyRule[] =>
  (["deny", "ask"] as const).flatMap((effect) =>
    [at(grants, effect) ?? []].flat().map((rule: unknown) => ({
      effect,
      scope,
      text: typeof rule === "string" ? rule.trim() : JSON.stringify(rule),
    }))
  );

/** Every folder a project's `projectResources` names (`folderUri`, `file://…`). */
const foldersOf = (value: unknown): string[] => {
  if (typeof value === "string") {
    return value.startsWith("file:///") ? [fileURLToPath(value)] : [];
  }
  return typeof value === "object" && value !== null
    ? Object.values(value).flatMap(foldersOf)
    : [];
};

const holds = (folder: string, path: string): boolean => {
  const from = relative(folder, path);
  return !(from === ".." || from.startsWith(`..${sep}`) || isAbsolute(from));
};

/**
 * Every deny and ask rule of the person's that holds for a session in
 * `folders`, read afresh, from where agy's `/permissions` writes them: Global
 * (`antigravity-cli/settings.json`), Shared (`config/config.json`) and Project
 * (`config/projects/<id>.json`: the CLI's own project, which every folder
 * opens in, and each that names the session's folder or its checkout). Throws
 * when one of the files does not read, as a rule may stand in it.
 */
const agyRules = (folders: AgyFolders): AgyRule[] => {
  const home = agyOwnHome();
  const cli = join(home, "antigravity-cli");
  const projects = join(home, "config", "projects");
  const chosen = join(cli, "cache", "default_project_id.txt");
  const open = existsSync(chosen)
    ? readFileSync(chosen, "utf8").trim()
    : "default-cli-project";
  const own = [folders.cwd, folders.source].filter(
    (folder): folder is string => folder !== undefined
  );
  return [
    ...listed(at(jsonIn(join(cli, "settings.json")), "permissions"), "global"),
    ...listed(
      at(
        jsonIn(join(home, "config", "config.json")),
        "userSettings",
        "globalPermissionGrants"
      ),
      "shared"
    ),
    ...(existsSync(projects) ? readdirSync(projects) : [])
      .filter((name) => name.endsWith(".json"))
      .flatMap((name) => {
        const project = jsonIn(join(projects, name));
        const holdsIt =
          name === `${open}.json` ||
          foldersOf(at(project, "projectResources")).some((folder) =>
            own.some((path) => holds(folder, path))
          );
        return holdsIt
          ? listed(
              at(project, "permissionGrants", "permissionGrants"),
              "project"
            )
          : [];
      }),
  ];
};

/**
 * The deny rules agy's own engine holds beside the judge, as agy takes them in
 * a session's own dir (agy-launch.ts `prepareAgySession`): every one that is
 * no command's, as agy reads a command as CawCo's hook rewrote it, where a
 * rule on `eval` would refuse them all. None where the rules don't read: the
 * judge refuses the calls then.
 */
export const engineDenies = (folders: AgyFolders): string[] => {
  try {
    return agyRules(folders)
      .filter(({ effect, text }) => {
        const [, action] = RULE.exec(text) ?? [];
        return (
          effect === "deny" &&
          action !== undefined &&
          (FILES.includes(action) ||
            ADDRESSES.includes(action) ||
            action === "mcp")
        );
      })
      .map(({ text }) => text);
  } catch {
    return [];
  }
};

// ------------------------------------------------------------- commands

/** Programs that run the command named after their own options: each part of what follows is judged as one. */
const RUNNERS: ReadonlySet<string> = new Set(
  "builtin command coproc doas env exec find ionice nice nohup setsid stdbuf sudo time timeout watch xargs".split(
    " "
  )
);
/** Shells, which run the text after `-c`, or what they are handed to read. */
const SHELLS: ReadonlySet<string> = new Set(
  "ash bash dash ksh sh zsh".split(" ")
);
const RUNS_TEXT = /^-[a-z]*c[a-z]*$/u;
/** A word whose text the shell works out by running or expanding something, a sum aside. */
const WORKED_OUT = /\$\((?!\()|`|<\(|\{[^}]*(?:,|\.\.)[^}]*\}/u;
/** The same, or a variable or a pattern: what a command's own name must be free of to be known. */
const NAME_WORKED_OUT = /[$`*?[]|<\(|\{[^}]*(?:,|\.\.)[^}]*\}/u;
const QUOTED = /'[^']*'/gu;

/** A word of a command: its text, and as it was written with what single quotes hold left out. */
interface Word {
  readonly raw: string;
  readonly text: string;
}

/** What a command line runs. */
interface Line {
  /** Each command in it, on its own. */
  readonly commands: (readonly Word[])[];
  /** Why part of it can't be told before it runs, where part can't. */
  unknown?: string;
}

const intoLine = (line: Line, command: string): void => {
  const scanned = scan(command, "bash");
  if (scanned.kind === "opaque") {
    line.unknown ??= scanned.reason;
    return;
  }
  for (const { rawWords, words } of scanned.commands) {
    intoCommand(
      line,
      words.map((text, index) => ({
        text,
        raw: (rawWords[index] ?? text).replaceAll(QUOTED, ""),
      }))
    );
  }
};

/** The text a shell or `eval` runs, taken apart like the line it stands in; one worked out as it runs can't be. */
const intoText = (line: Line, words: readonly Word[]): void => {
  if (words.some(({ raw }) => NAME_WORKED_OUT.test(raw))) {
    line.unknown ??= "dynamic-execution";
    return;
  }
  intoLine(line, words.map(({ text }) => text).join(" "));
};

const intoCommand = (line: Line, words: readonly Word[]): void => {
  const [head, ...rest] = words;
  if (!head) {
    return;
  }
  line.commands.push(words);
  // `[` alone is the shell's test, no pattern.
  if (head.raw !== "[" && NAME_WORKED_OUT.test(head.raw)) {
    line.unknown ??= "dynamic-command-name";
    return;
  }
  const name = basename(head.text);
  if (RUNNERS.has(name)) {
    for (const index of rest.keys()) {
      const inner = rest.slice(index);
      line.commands.push(inner);
      if (
        inner[0] &&
        (SHELLS.has(basename(inner[0].text)) || inner[0].text === "eval")
      ) {
        intoCommand(line, inner);
      }
    }
  } else if (name === "eval") {
    intoText(line, rest);
  } else if (SHELLS.has(name)) {
    const run = rest.findIndex(({ text }) => RUNS_TEXT.test(text));
    const script = rest[run + 1];
    if (run >= 0 && script) {
      intoText(line, [script]);
    } else if (rest.every(({ text }) => text.startsWith("-"))) {
      line.unknown ??= "dynamic-execution";
    }
  }
};

/** A command rule's target, read: whether it covers a command, or the whole line as written. */
interface CommandRule {
  readonly command: (words: readonly Word[]) => boolean;
  readonly line: (command: string) => boolean;
}

const never = () => false;

const anchored = (pattern: string): RegExp | undefined => {
  try {
    return new RegExp(`^(?:${pattern})$`, "su");
  } catch {
    return undefined;
  }
};

/** `tests`, one a word, on the start of a command: a word the shell works out may be any. */
const prefixed =
  (tests: readonly ((text: string) => boolean)[]) =>
  (words: readonly Word[]): boolean =>
    tests.every((test, index) => {
      const word = words[index];
      return (
        word !== undefined && (WORKED_OUT.test(word.raw) || test(word.text))
      );
    });

/** `command(prefix)`, `command(regex:…)` (a pattern a word, or one for the whole line) or `command(*)`; none when it does not read. */
const commandRule = (target: string): CommandRule | undefined => {
  if (target === "*") {
    return { command: () => true, line: () => true };
  }
  if (target.startsWith(REGEX)) {
    const pattern = target.slice(REGEX.length).trim();
    const whole = anchored(pattern);
    const parts = pattern.split(SPACES).map(anchored);
    const each = parts.filter((part): part is RegExp => part !== undefined);
    if (!pattern || (each.length < parts.length && !whole)) {
      return;
    }
    return {
      command:
        each.length < parts.length
          ? never
          : prefixed(each.map((part) => (text) => part.test(text))),
      line: (command) => whole?.test(command.trim()) ?? false,
    };
  }
  const scanned = scan(target, "bash");
  const [only, ...others] = scanned.kind === "scanned" ? scanned.commands : [];
  const words =
    only && others.length === 0
      ? only.words
      : target.split(SPACES).filter(Boolean);
  return words.length === 0
    ? undefined
    : {
        command: prefixed(words.map((word) => (text) => text === word)),
        line: never,
      };
};

// ------------------------------------------------- files and MCP tools

const PATTERN = /[*?[{]/u;
/** The home a path starts from. */
const HOME = /^~(?=\/|$)/u;

const realOf = (path: string): string => {
  try {
    return realpathSync(path);
  } catch {
    const above = dirname(path);
    return above === path ? path : join(realOf(above), basename(path));
  }
};

/** `path` and every folder over it. */
const lineage = (path: string): string[] => {
  const above = dirname(path);
  return above === path ? [path] : [path, ...lineage(above)];
};

/**
 * Whether a file rule's `target` covers `path`: the file itself or a folder it
 * lies in, as written and with its links followed. A pattern (`*.env`), which
 * agy takes and never matches, is held as the pattern it reads as.
 */
const coversPath = (
  target: string,
  path: string,
  { cwd, source }: AgyFolders
): boolean => {
  if (target === "*") {
    return true;
  }
  const named = target.replace(HOME, homedir());
  const paths = [
    path,
    ...(source && holds(cwd, path) ? [join(source, relative(cwd, path))] : []),
  ].flatMap((one) => [one, realOf(one)]);
  const folder = resolve(cwd, named);
  if (paths.some((one) => holds(folder, one) || holds(realOf(folder), one))) {
    return true;
  }
  if (!PATTERN.test(named)) {
    return false;
  }
  const glob = new Bun.Glob(
    named.includes("/") ? resolve(cwd, named) : join("/**", named)
  );
  return paths.flatMap(lineage).some((one) => glob.match(one));
};

/** Whether `mcp(<server>/<tool>)`, `mcp(<server>/*)` or `mcp(*)` covers `call`. */
const coversMcp = (target: string, { args, tool }: RuledCall): boolean => {
  if (target === "*") {
    return true;
  }
  const slash = target.indexOf("/");
  const server = slash < 0 ? target : target.slice(0, slash);
  const named = slash < 0 ? "*" : target.slice(slash + 1);
  const prefix = `${AGY_DENIED_TOOLS.mcpPrefix}${server}${AGY_DENIED_TOOLS.mcpSeparator}`;
  return named === "*"
    ? args.ServerName === server || tool.startsWith(prefix)
    : tool === `${prefix}${named}`;
};

// ------------------------------------------------------------ the ruling

/** How a rule bears on a call. */
type Bearing =
  | { readonly kind: "covers" }
  /** The rule can't be read, or the command can't be told (`reason`) before it runs. */
  | { readonly kind: "unread" }
  | { readonly kind: "untold"; readonly reason: string };

const COVERS: Bearing = { kind: "covers" };
const UNREAD: Bearing = { kind: "unread" };

/** A command line, and what it runs. */
interface Run {
  readonly command: string;
  /** Input to a program already running, which is no command line as often as it is one. */
  readonly input: boolean;
  readonly line: Line;
}

const runOf = ({ args, kind }: RuledCall): Run | undefined => {
  const input = kind === "terminal";
  const command = input ? args.Input : args.CommandLine;
  if (!(input || kind === "shell") || typeof command !== "string") {
    return;
  }
  const line: Line = { commands: [] };
  intoLine(line, command);
  return { command, input, line };
};

const onCommand = (target: string, run: Run): Bearing | undefined => {
  const rule = commandRule(target);
  if (!rule) {
    return UNREAD;
  }
  const { command, input, line } = run;
  if (rule.line(command) || line.commands.some(rule.command)) {
    return COVERS;
  }
  return line.unknown === undefined || input
    ? undefined
    : { kind: "untold", reason: line.unknown };
};

const onFile = (
  { action, effect, target }: ReadRule,
  { args, cwd, kind }: RuledCall,
  folders: AgyFolders
): Bearing | undefined => {
  // "Denying `read_file` on a path immediately blocks `write_file` on that path."
  const about =
    kind === "read"
      ? action === "read_file"
      : kind === "write" && (action === "write_file" || effect === "deny");
  if (!about || typeof args.Path !== "string") {
    return;
  }
  if (!target) {
    return UNREAD;
  }
  return coversPath(target, resolve(cwd, args.Path), folders)
    ? COVERS
    : undefined;
};

const onMcp = (target: string, call: RuledCall): Bearing | undefined => {
  if (call.kind !== "mcp") {
    return;
  }
  if (!target) {
    return UNREAD;
  }
  return coversMcp(target, call) ? COVERS : undefined;
};

/** A rule taken apart: its action, and what it is held to. */
interface ReadRule {
  readonly action: string;
  readonly effect: AgyRule["effect"];
  readonly target: string;
}

/** How `rule` bears on `call`, which runs `run` where it is a command, if it does. */
const bearing = (
  { effect, text }: AgyRule,
  call: RuledCall,
  folders: AgyFolders,
  run: Run | undefined
): Bearing | undefined => {
  const [, action = "", held = ""] = RULE.exec(text) ?? [];
  const target = held.trim();
  if (COMMANDS.includes(action)) {
    return run && onCommand(target, run);
  }
  if (FILES.includes(action)) {
    return onFile({ action, effect, target }, call, folders);
  }
  if (action === "mcp") {
    return onMcp(target, call);
  }
  return ADDRESSES.includes(action) ? undefined : UNREAD;
};

const whyOf = (rule: AgyRule, how: Bearing): string => {
  const said = {
    rule: rule.text,
    where: refusedCallWords.agyScope(rule.scope),
  };
  switch (how.kind) {
    case "covers":
      return refusedCallWords.byRule([said]);
    case "unread":
      return refusedCallWords.agyRuleUnread(said);
    case "untold":
      return refusedCallWords.agyCommandUntold(said, how.reason);
    default:
      return unhandled("kind", how);
  }
};

/**
 * What the person's rules say of `call`: a denial, an ask, or nothing. A deny
 * comes before an ask, and one that covers the call before one that only
 * might: a rule that does not read stands for every call it could be about,
 * and a command that can't be told before it runs is covered by every command
 * rule. Rules that can't be read at all refuse every call they could be about.
 */
export const agyRuling = (
  call: RuledCall,
  folders: AgyFolders
): AgyRuling | undefined => {
  if (!GOVERNED.has(call.kind)) {
    return;
  }
  let rules: AgyRule[];
  try {
    rules = agyRules(folders);
  } catch (error) {
    return {
      effect: "deny",
      why: refusedCallWords.agyRulesUnread(
        error instanceof Error ? error.message : String(error)
      ),
    };
  }
  const run = runOf(call);
  for (const effect of ["deny", "ask"] as const) {
    const found = rules
      .filter((rule) => rule.effect === effect)
      .flatMap((rule) => {
        const how = bearing(rule, call, folders, run);
        return how ? [{ how, rule }] : [];
      });
    const deciding = found.find(({ how }) => how.kind === "covers") ?? found[0];
    if (deciding) {
      return { effect, why: whyOf(deciding.rule, deciding.how) };
    }
  }
};
