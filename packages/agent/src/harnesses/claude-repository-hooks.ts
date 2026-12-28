/**
 * The hooks a workspace session runs of its repository's own: those its
 * default branch declares, as origin has it (../default-branch.ts). They go
 * in the session's plugin with CawCo's, the fleet's and the person's
 * (claude-hooks-lock.ts). Nothing of them is read from the workspace, whose
 * files, branch and commits are a session's to write; and one cut from a
 * repository that only a session named takes none (core object-pool.ts
 * `trustedPool`).
 *
 * What one runs is the branch's too: each file it runs or reads is copied
 * from the branch to a folder beside the pool's objects ({@link copiesDir}),
 * which every workspace of the project reads and none writes, named by what
 * it holds. The hook runs in that folder ({@link runnerScript}), and looks
 * for its programs in no folder the workspace writes. It runs inside the boundary,
 * through CawCo's guard, as the fleet's do (../fleet-hook-guard.ts). One that
 * posts to a URL goes through it too, as the person's do.
 *
 * A hook that would do something else there than in the project's folder is
 * left out and named (hook-reach.ts; core `LeftOutHook`), and so is each a
 * skill, a command or an agent declares for itself: a plugin's hooks run for
 * the whole session.
 */
import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { realpath, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { projectClaudeRelative } from "@cawco/core/claude-dirs";
import { frontMatterBlock } from "@cawco/core/fleet";
import { makeFolder } from "@cawco/core/folders";
import type { HookHandler } from "@cawco/core/hooks";
import { isRecord } from "@cawco/core/is-record";
import { trustedPool } from "@cawco/core/object-pool";
import { shellQuote } from "@cawco/core/shell-quote";
import { unhandled } from "@cawco/core/unhandled";
import type { LeftOutHook } from "@cawco/core/words/session-rules";
import { readPolicy } from "@cawco/core/workspace-judge";
import { systemProgram } from "@cawco/core/workspace-needs";
import { Effect, Result } from "effect";
import { roOf, writeWhole } from "../boundary/state";
import { writeLaunchPost } from "../claude-launch-files";
import { readSettingsFile } from "../claude-settings-file";
import { runPromise } from "../daemon-runtime";
import {
  contentsOf,
  defaultTip,
  gitWith,
  refreshBehind,
  treeOf,
} from "../default-branch";
import {
  CHANGES_CALLS,
  commandLineOf,
  guardedHandler,
  type HookWalls,
  placeHookGuard,
} from "../fleet-hook-guard";
import {
  declaredHooks,
  joinedHooks,
  judgedHooks,
  type LockedSession,
  type PluginHooks,
  postLimits,
  settingsOver,
} from "./claude-hooks-lock";
import { type BranchFiles, copiedHook } from "./hook-reach";

type Settings = Readonly<Record<string, unknown>>;

/** What of a repository's own hooks a session runs, and what it doesn't. */
export interface RepositoryHooks {
  readonly hooks: PluginHooks;
  readonly left: readonly LeftOutHook[];
  /** Its folder declares hooks, and this machine has no copy of the default branch to take them from. */
  readonly noBranch?: true;
}

/** A repository's hooks as its default branch has them, for any session of a workspace. */
interface BranchHooks extends RepositoryHooks {
  /** Its HTTP hooks that may change a call, as they are declared: what each posts with is kept for the session that runs it. */
  readonly posted: PluginHooks;
  /** What its settings files hold, whose lists say what those may reach. */
  readonly settings: readonly Settings[];
}

/** Those of a session that takes none. */
export const NO_REPOSITORY_HOOKS: RepositoryHooks = { hooks: {}, left: [] };

/** Where `pool`'s copies are: beside its objects, since that is the one folder every workspace of a project reads, that no workspace of another does, and that none can write (core object-pool.ts `poolMadeDir`). */
const copiesDir = (pool: string): string => join(pool, "cawco-hooks");

/** Claude Code's settings files of a project, by path from its folder. */
const SETTINGS = ["settings.json", "settings.local.json"].map((name) =>
  projectClaudeRelative(name)
);
/** The files that may declare hooks of their own ("Hooks in skills and agents", code.claude.com/docs/en/hooks). */
const SCOPED = /^(?:skills\/(?:.+\/)?SKILL|(?:agents|commands)\/.+)\.md$/u;
const CLAUDE_FOLDER = projectClaudeRelative("");
const EXECUTABLE = "100755";

/** The files of the project's folder `at` (from the repository's root) in `pool`'s default branch at `tip`. */
const branchFiles = async (
  pool: string,
  tip: string,
  at: string
): Promise<BranchFiles & { read: (paths: string[]) => Promise<string[]> }> => {
  const git = gitWith(pool);
  const { entries } = await treeOf(git, tip);
  const under = at === "" ? "" : `${at}/`;
  const own = new Map(
    [...entries].flatMap(([path, entry]) =>
      path.startsWith(under) ? [[path.slice(under.length), entry]] : []
    )
  );
  const read = async (paths: string[]): Promise<string[]> => {
    const oids = paths.map((path) => own.get(path)?.oid ?? "");
    const contents = await contentsOf(git, oids);
    return oids.map((oid) => contents.get(oid)?.toString("utf8") ?? "");
  };
  return {
    entries: own,
    read,
    text: (path) =>
      Effect.promise(() => read([path])).pipe(
        Effect.map(([text = ""]) => text)
      ),
  };
};

/** The script that runs a workspace's hooks in their copy ({@link runnerScript}): in the part of its state dir that a command inside its boundary reads and none writes. */
const runnerOf = (workspace: string): string =>
  join(roOf(workspace), "repository-hook");

/** What a hook's environment names in the workspace's own folders and is still told: the project's folder and a place for temporary files, neither of which a program loads anything from. */
const STILL_TOLD = "CLAUDE_*|PWD|TEMP|TMP|TMPDIR";

/**
 * `runner FOLDER LINE`: runs LINE in the copy at FOLDER. Its programs are
 * looked for in none of `written`, the folders the workspace writes, and
 * none of them is told of one to read its settings or its modules from. Its
 * shell is bash, Claude Code's for a hook that names none.
 */
const runnerScript = (written: readonly string[]): string => {
  const bash = systemProgram("bash");
  const roots = written.map(shellQuote);
  return `#!${bash}
# CawCo: runs a hook of the repository's default branch in its copy of that
# branch's files (agent claude-repository-hooks.ts). CawCo writes it again.
own=(${roots.join(" ")})
path=
IFS=:
for dir in $PATH; do
  dir=$(cd -P -- "$dir" 2>/dev/null && pwd -P) || continue
  for root in "\${own[@]}"; do case "$dir/" in "$root"/*) continue 2 ;; esac; done
  path=$path:$dir
done
unset IFS
PATH=\${path#:}
for name in $(compgen -e); do
  case $name in ${STILL_TOLD}) continue ;; esac
  for root in "\${own[@]}"; do case "\${!name}/" in *"$root"/*) unset "$name" ;; esac; done
done
cd -- "$1" || exit 1
unset OLDPWD
exec ${shellQuote(bash)} -c "$2"
`;
};

/** The branch's `files` copied to a folder of their own in `pool`, whole, where it isn't there already. */
const copied = async (
  pool: string,
  { entries }: BranchFiles,
  files: ReadonlySet<string>
): Promise<string> => {
  const held = [...files]
    .sort()
    .map((path) => ({ path, ...entries.get(path) }));
  const folder = join(
    copiesDir(pool),
    createHash("sha256").update(JSON.stringify(held)).digest("hex")
  );
  if (existsSync(folder)) {
    return folder;
  }
  const contents = await contentsOf(
    gitWith(pool),
    held.flatMap(({ oid }) => (oid ? [oid] : []))
  );
  const making = `${folder}.${randomUUID()}`;
  await makeFolder(making);
  try {
    for (const { mode, oid = "", path } of held) {
      const content = contents.get(oid);
      if (!content) {
        throw new Error(`${pool} doesn't hold ${path} of its default branch`);
      }
      const file = join(making, path);
      await makeFolder(dirname(file));
      await writeFile(file, content, {
        mode: mode === EXECUTABLE ? 0o500 : 0o400,
      });
    }
    await rename(making, folder);
  } catch (error) {
    await rm(making, { force: true, recursive: true });
    // Another start put the same files there meanwhile.
    if (!existsSync(folder)) {
      throw error;
    }
  }
  return folder;
};

/** What a hook runs in: the script that takes it to its copy ({@link runnerScript}), and its session's walls. */
interface RunsIn {
  readonly runner: string;
  readonly walls: HookWalls;
}

const firstLine = (text: string): string => text.trim().split("\n")[0] ?? "";

/** What `handler` is called where it is named: its command, or its kind. */
const calledOn = (event: string, handler: HookHandler): string => {
  const said =
    handler.type === "command" ? commandLineOf(handler) : handler.type;
  return `\`${firstLine(said)}\` on ${event}`;
};

type Entry = PluginHooks[string][number];
type Taken =
  | { readonly left: LeftOutHook }
  | { readonly posted: Entry["hooks"][number] }
  | {
      /** The branch's files it runs or reads. */
      readonly files: ReadonlySet<string>;
      /** It, for the copy those are in. */
      readonly at: (folder: string) => Entry["hooks"][number];
    };

/** `handler` of `event`, as the session runs it or left out. */
const taken = async (
  event: string,
  handler: HookHandler,
  branch: BranchFiles,
  { runner, walls }: RunsIn
): Promise<Taken> => {
  const hook = calledOn(event, handler);
  switch (handler.type) {
    case "agent":
    case "prompt":
      return { files: new Set(), at: () => ({ ...handler }) };
    case "http":
      return CHANGES_CALLS.has(event)
        ? { posted: { ...handler } }
        : { files: new Set(), at: () => ({ ...handler }) };
    case "command": {
      if (handler.shell === "powershell") {
        return { left: { by: "powershell", hook, why: "runs" } };
      }
      const reached = await runPromise(
        Effect.result(copiedHook(commandLineOf(handler), branch))
      );
      if (Result.isFailure(reached)) {
        const { name: by, why } = reached.failure;
        return { left: { by, hook, why } };
      }
      const { files, line } = reached.success;
      const { args: _args, shell: _shell, ...rest } = handler;
      return {
        files,
        at: (folder) => ({
          ...guardedHandler(
            {
              ...rest,
              command: [runner, folder, line].map(shellQuote).join(" "),
            },
            { event, name: firstLine(commandLineOf(handler)) },
            walls
          ),
        }),
      };
    }
    case "mcp_tool":
      return { left: { hook, why: "answers" } };
    default:
      return unhandled("handler", handler);
  }
};

/** Each skill, command and agent of the branch that declares hooks of its own. */
const scopedIn = async ({
  entries,
  read,
}: Awaited<ReturnType<typeof branchFiles>>): Promise<LeftOutHook[]> => {
  const paths = [...entries.keys()].filter(
    (path) =>
      path.startsWith(CLAUDE_FOLDER) &&
      SCOPED.test(path.slice(CLAUDE_FOLDER.length))
  );
  const texts = await read(paths);
  return paths.flatMap((path, at) =>
    frontMatterBlock(texts[at] ?? "")?.lines.some(({ key }) => key === "hooks")
      ? [{ hook: `The hooks of \`${path}\``, why: "scoped" as const }]
      : []
  );
};

/** The hooks a project's `settings` file holds, by Claude Code's own reading of it, one handler each; none in one that turns every hook off. */
const declaredIn = async (
  settings: Settings
): Promise<{ entry: Entry; event: string; handler: HookHandler }[]> => {
  if (settings.disableAllHooks === true) {
    return [];
  }
  return Object.entries(await declaredHooks(settings)).flatMap(
    ([event, entries]) =>
      entries.flatMap((entry) =>
        entry.hooks.map((handler) => ({
          entry,
          event,
          // As Claude Code's own schema let it through.
          handler: handler as HookHandler,
        }))
      )
  );
};

const readBranch = async (
  pool: string,
  tip: string,
  at: string,
  runsIn: RunsIn
): Promise<BranchHooks> => {
  const branch = await branchFiles(pool, tip, at);
  const paths = SETTINGS.filter((path) => branch.entries.has(path));
  const left = await scopedIn(branch);
  const held: Settings[] = [];
  const runs: { entry: Entry; event: string; taken: Taken }[] = [];
  for (const [index, text] of (await branch.read(paths)).entries()) {
    try {
      const read: unknown = JSON.parse(text);
      const settings = isRecord(read) ? read : {};
      held.push(settings);
      for (const { entry, event, handler } of await declaredIn(settings)) {
        const one = await taken(event, handler, branch, runsIn);
        runs.push({ entry, event, taken: one });
      }
    } catch (error) {
      if (!(error instanceof SyntaxError)) {
        throw error;
      }
      const hook = `The hooks of \`${paths[index]}\``;
      left.push({ by: "JSON", hook, why: "unread" });
    }
  }
  const files = new Set(
    runs.flatMap(({ taken: one }) => ("files" in one ? [...one.files] : []))
  );
  const folder = await copied(pool, branch, files);
  await placeHookGuard([]);
  /** Each that `hookOf` answers, where it is declared. */
  const those = (
    hookOf: (one: Taken) => Entry["hooks"][number] | undefined
  ): PluginHooks =>
    joinedHooks(
      runs.flatMap(({ entry: { matcher }, event, taken: one }) => {
        const hook = hookOf(one);
        return hook
          ? [
              {
                [event]: [
                  {
                    ...(matcher === undefined ? {} : { matcher }),
                    hooks: [hook],
                  },
                ],
              },
            ]
          : [];
      })
    );
  return {
    hooks: those((one) => ("at" in one ? one.at(folder) : undefined)),
    posted: those((one) => ("posted" in one ? one.posted : undefined)),
    settings: held,
    left: [
      ...runs.flatMap(({ taken: one }) => ("left" in one ? [one.left] : [])),
      ...left,
    ],
  };
};

/** The last reading for each workspace, by what it was made of: a commit is read once. */
const lastRead = new Map<
  string,
  { readonly from: string; readonly hooks: Promise<BranchHooks> }
>();

/** Whether the folder `cwd` itself declares hooks, which is all its own files are asked. */
const declaresHooks = async (cwd: string): Promise<boolean> => {
  const files = await Promise.all(
    SETTINGS.map((path) => readSettingsFile(join(cwd, path)))
  );
  return files.some(
    (file) =>
      file.state === "read" &&
      isRecord(file.settings.hooks) &&
      Object.keys(file.settings.hooks).length > 0
  );
};

/**
 * The {@link RepositoryHooks} of `session`, by the default branch as this
 * machine has it: no session waits for the network. `isStart`: it is
 * starting, so the branch is asked of origin behind it, and the session takes
 * what that moved as its next turn starts (claude.ts `#handLimits`). `fleet`:
 * the fleet's settings, whose lists hold for its HTTP hooks beside the
 * person's and the branch's own.
 */
export const repositoryHooks = async (
  { boundary, configDir, cwd, instanceId, workspace }: LockedSession,
  fleet: Settings,
  isStart: boolean
): Promise<RepositoryHooks> => {
  const { allowWrite, clone } = readPolicy(boundary.policy);
  // The policy's paths are real ones.
  const at = relative(clone, await realpath(cwd));
  const pool =
    workspace === undefined || at.startsWith("..")
      ? undefined
      : await trustedPool(workspace);
  const tip = pool && (await defaultTip(pool));
  if (!(workspace && pool && tip)) {
    return (await declaresHooks(cwd))
      ? { ...NO_REPOSITORY_HOOKS, noBranch: true }
      : NO_REPOSITORY_HOOKS;
  }
  if (isStart) {
    refreshBehind(workspace, pool);
  }
  const runner = runnerOf(workspace);
  await writeWhole(runner, runnerScript(allowWrite), 0o755);
  const from = JSON.stringify([pool, tip, at, boundary]);
  const last = lastRead.get(workspace);
  const reading =
    last?.from === from
      ? last.hooks
      : readBranch(pool, tip, at, { runner, walls: boundary }).catch(
          (error: unknown): BranchHooks => {
            lastRead.delete(workspace);
            const by = error instanceof Error ? error.message : String(error);
            console.warn(
              `[claude] ${workspace}: its repository's hooks: ${by}`
            );
            return {
              hooks: {},
              left: [{ by, hook: "This repository's hooks", why: "failed" }],
              posted: {},
              settings: [],
            };
          }
        );
  lastRead.set(workspace, { from, hooks: reading });
  const { hooks, left, posted, settings } = await reading;
  if (Object.keys(posted).length === 0) {
    return { hooks, left };
  }
  const judged = judgedHooks(posted, {
    limits: postLimits([
      ...(await settingsOver(configDir, fleet)),
      ...settings,
    ]),
    named: (runs) => runs,
    posts: (text) => writeLaunchPost(instanceId, text),
    within: boundary,
  });
  return { hooks: joinedHooks([hooks, judged]), left };
};
