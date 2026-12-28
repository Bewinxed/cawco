/**
 * The executor every shell command of a workspace runs through (`exec`), its
 * environment, and the dirs a boundary makes before it starts.
 */

import { constants } from "node:fs";
import { lstat, open as openFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { QUIET_MS } from "@cawco/core/bounded";
import { CAWCO_ENV } from "@cawco/core/cawco-env";
import { boundedWhileLive } from "@cawco/core/effect/bounded";
import { makeFolder } from "@cawco/core/folders";
import { scratchGitEnv } from "@cawco/core/paths/roots";
import {
  CREDENTIAL_FILE_NAME,
  workspaceClaudeTmpDir,
  workspaceCommandsDir,
  workspaceCredentialsDir,
  workspacePolicyFile,
  workspaceRuntimeDir,
  workspaceTmpDir,
} from "@cawco/core/paths/workspace";
import { watchTreeCpu } from "@cawco/core/run-captured";
import { shellQuote } from "@cawco/core/shell-quote";
import type { Pid } from "@cawco/core/signal";
import { secondsOf } from "@cawco/core/time";
import { gitWaitWords } from "@cawco/core/words/git-waits";
import { workspaceIdKind } from "@cawco/core/workspace-id";
import { systemProgram, trustedPath } from "@cawco/core/workspace-needs";
import { workspaceStoresSync } from "@cawco/core/workspace-stores";
import { Deferred, Effect, Schema } from "effect";
import {
  AGENT_SOCKET_ENV,
  hostCaEnv,
  workspaceMaestroEnv,
  workspaceManagerEnv,
  workspaceStoreEnv,
  workspaceXdgDirs,
  workspaceXdgEnv,
} from "../boundary-env";
import { runPromise } from "../daemon-runtime";
import { gitDoorEnv, gitHelperDirOf } from "../hub-git";
import { settledTest } from "../on-trial";
import type { SessiondClient } from "../sessiond-client";
import { toolDoorOf } from "../tool-door";
import { type PathRule, versionManagerPathRules } from "../version-managers";
import { perl } from "./hook-judge";
import { walls } from "./outer";
import { guardedGhConfigOf } from "./shims";
import {
  fifoOf,
  generationDir,
  gitSystemConfigOf,
  gitTemplateOf,
  guardedOf,
  type Held,
  namespaceOf,
  noticeOf,
  placeOf,
  scratchOf,
  stateDir,
} from "./state";

/**
 * Where the agent marks that it is replacing a workspace's boundary: the
 * agent's pid, in the state dir, which nothing inside the boundary writes.
 * The executor waits while it names a live process, then runs through the
 * new one ({@link execScript}).
 */
export const gateOf = (id: string): string => join(stateDir(id), "replacing");

export const guardOf = (id: string, gen: string): string =>
  join(generationDir(id, gen), "place-guard.pl");

/**
 * Where each executor marks the command it runs in generation `gen` of
 * workspace `id`: a file named for its pid, made before it looks at the gate,
 * removed while it waits there and as it exits ({@link execScript}), holding
 * its request's dir once it has one, written before it hands the request to
 * the runner (work.ts `agentWork`). In the generation's own folder of core
 * `workspaceCommandsDir`, which nothing inside the boundary writes.
 */
export const commandsOf = (id: string, gen: string): string =>
  join(workspaceCommandsDir(id), gen);

/**
 * Every folder generation `gen`'s commands are marked in, as its marks are
 * read.
 */
export const marksDirsOf = (id: string, gen: string): string[] => [
  commandsOf(id, gen),
  // Until 0.1.26: an executor a build before 0.1.24 wrote marks in the
  // generation's dir, and may still be running its command.
  join(generationDir(id, gen), "commands"),
];

/**
 * The session whose command a request is, by its dir's name (`.run.<session>.XXXXXX`,
 * {@link execScript}), at the end of `text`: the dir itself, or the command
 * line of the shell that runs it (runner.ts `runnerText`). Undefined for a
 * command of the agent's own, and for one of an executor from before the name.
 */
export const requestSession = (text: string): string | undefined =>
  REQUEST_SESSION.exec(text)?.[1];

const REQUEST_SESSION = /\/\.run\.([\w-]+)\.\w+$/u;

/** A line that names an error, as a runtime prints one it was not handed: `LinuxSandboxProfileError: …`, `error: …`. */
const ERROR_LINE = /^(?:[A-Za-z]*Error|error)\b[^:\n]{0,40}:\s/u;

/**
 * The line of a process's stderr tail that says why it died: the last that
 * names an error ({@link ERROR_LINE}). Never its last line as such: Bun ends
 * an uncaught exception's report with its own version (`Bun v1.3.… (Linux
 * x64)`), after the stack.
 */
const stderrReason = (stderr: string | undefined): string | undefined =>
  (stderr ?? "")
    .split("\n")
    .map((line) => line.trim())
    .findLast((line) => ERROR_LINE.test(line));

/**
 * Waits for a process's `line` (the boundary's state.ts `READY`); answers that
 * line's seq, or rejects with the process's own words if it dies first: what
 * it said on stdout, and the error line of the stderr tail its keeper kept
 * ({@link stderrReason}), so an exception thrown past the host's own lines
 * is named too.
 */
export const readied = (
  client: SessiondClient,
  procId: string,
  line: string,
  what: string
): Effect.Effect<number, Unstarted> => {
  const said: string[] = [];
  const words = (): string => (said.length ? `: ${said.join(" / ")}` : "");
  const heard = (alive: () => void) =>
    Effect.gen(function* () {
      const outcome = yield* Deferred.make<number, Unstarted>();
      // Its process tree's CPU time is a sign of life too: a host that starts
      // its sandbox works before it writes its line.
      const pid = (yield* Effect.promise(() =>
        client.list().catch(() => undefined)
      ))?.procs.find((proc) => proc.procId === procId && proc.alive)?.pid;
      const working = new AbortController();
      if (pid !== undefined) {
        watchTreeCpu(pid, alive, working.signal);
      }
      yield* Effect.addFinalizer(() => Effect.sync(() => working.abort()));
      yield* Effect.acquireRelease(
        Effect.sync(() =>
          client.subscribe(
            procId,
            {
              line: (event) => {
                alive();
                const text = event.data.trim();
                if (text === line) {
                  Deferred.doneUnsafe(outcome, Effect.succeed(event.seq));
                } else if (text) {
                  said.push(text);
                }
              },
              exit: (code, signal, _pid, stderr) => {
                const reason = stderrReason(stderr);
                if (reason && !said.includes(reason)) {
                  said.push(reason);
                }
                Deferred.doneUnsafe(
                  outcome,
                  Effect.fail(
                    new Unstarted({
                      message: `${what} exited (${signal ?? `code ${code}`}) as it started${words()}`,
                    })
                  )
                );
              },
            },
            0
          )
        ),
        (stop) => Effect.sync(stop)
      );
      return yield* Deferred.await(outcome);
    }).pipe(Effect.scoped);
  return boundedWhileLive(heard).pipe(
    Effect.catchTag("Unanswered", (unanswered) =>
      Effect.fail(
        new Unstarted({
          message: gitWaitWords.startQuiet(
            what,
            secondsOf(unanswered.after),
            words()
          ),
        })
      )
    )
  );
};

/** The promise edge of {@link readied}: a boundary's start (ensure.ts). */
export const ready = (
  client: SessiondClient,
  procId: string,
  line: string,
  what: string
): Promise<number> => runPromise(readied(client, procId, line, what));

/** A process that did not say it was ready: it exited first, or went quiet. Its words name it and what it said. */
export class Unstarted extends Schema.TaggedError<Unstarted>()("Unstarted", {
  message: Schema.String,
}) {}

/**
 * What every command runs with besides its caller's environment: the
 * host stores it reaches and its own caches (`workspaceStoreEnv`), its own XDG config, data and
 * state homes (`workspaceXdgEnv`), the version managers' roots it reaches
 * (`workspaceManagerEnv`, after the XDG homes those managers would otherwise
 * follow), Maestro's home and temp dir in the
 * workspace (`workspaceMaestroEnv`), the host's CA store (`hostCaEnv`: TLS
 * verifies against it whatever binary is first on PATH), node's own clients
 * on the boundary's proxy as every other tool is (`NODE_USE_ENV_PROXY`:
 * node's `fetch` and `http`/`https` read `HTTPS_PROXY` and `NO_PROXY` only
 * with it, and a workspace reaches the network through that proxy alone),
 * its scratch dir as `TMPDIR` (by its short name on macOS, `workspaceTmpDir`)
 * and no `CLAUDE_CODE_TMPDIR`, the empty git template, git's own system config
 * ({@link gitSystemConfigOf}),
 * the tool and git doors (hub-git.ts
 * `gitDoorEnv`), and `CAWCO_WORKSPACE`, by which a script tells that it runs
 * inside one; never a key agent's socket ({@link AGENT_SOCKET_ENV}).
 *
 * And never a forge's token, its caller's included ({@link FORGE_TOKEN_ENV}):
 * no forge CLI by its path, nor curl, nor any HTTP client has one to post
 * with, on any host. gh runs with the door's config dir
 * ({@link guardedGhConfigOf}): its requests go through the workspace's GitHub
 * door, which signs in on the host (github-door.ts). Every push across the
 * network goes through the git door (hub-git.ts `gitDoorEnv`), which pushes
 * it with the host's own credential.
 */
const commandEnv = (id: string, clone: string): string[] => [
  `unset ${AGENT_SOCKET_ENV.join(" ")}`,
  // The session's CLI temp root, read only in here (state.ts `Boundary.claudeTmp`):
  // a Claude Code a command starts takes `TMPDIR`, the scratch dir, instead.
  "unset CLAUDE_CODE_TMPDIR",
  `for name in $(compgen -e); do case $name in ${FORGE_TOKEN_ENV.join(" | ")}) unset "$name" ;; esac; done`,
  ...Object.entries({
    ...workspaceStoreEnv(id),
    ...workspaceXdgEnv(id),
    ...workspaceManagerEnv(id, clone),
    ...workspaceMaestroEnv(id),
    ...hostCaEnv(),
    ...scratchGitEnv(),
    // https://nodejs.org/learn/http/enterprise-network-configuration: "This
    // works with node:http and node:https (v22.21.0 or v24.5.0+) methods as
    // well as fetch() (v22.21.0 or v24.0.0+)".
    NODE_USE_ENV_PROXY: "1",
    TMPDIR: workspaceTmpDir(id),
    GIT_TEMPLATE_DIR: gitTemplateOf(id),
    GH_CONFIG_DIR: guardedGhConfigOf(id),
    GIT_CONFIG_SYSTEM: gitSystemConfigOf(id),
    CAWCO_TOOL_SOCKET: toolDoorOf(id),
    CAWCO_WORKSPACE: id,
    ...gitDoorEnv(id, clone),
  }).map(([name, value]) => `export ${name}=${shellQuote(value)}`),
];

/**
 * The variables a forge's credential travels in, whatever the forge, as
 * shell `case` patterns: gh's and hub's (`GH_TOKEN`, `GH_ENTERPRISE_TOKEN`,
 * `GITHUB_TOKEN`, `GITHUB_ENTERPRISE_TOKEN`), glab's ("Environment
 * variables, first one set wins: `GITLAB_TOKEN`, `GITLAB_ACCESS_TOKEN`,
 * `OAUTH_TOKEN`", and `CI_JOB_TOKEN` under CI auto-login,
 * docs.gitlab.com/cli/config), and any other forge's token by its name
 * (Gitea, Forgejo, Codeberg, Bitbucket): the forge-named token variables are
 * my own call, as no list of every forge's names exists.
 */
const FORGE_TOKEN_ENV = [
  "GH_*TOKEN",
  "GITHUB_*TOKEN",
  "GITLAB_*TOKEN",
  "OAUTH_TOKEN",
  "CI_JOB_TOKEN",
  "GITEA_*TOKEN",
  "FORGEJO_*TOKEN",
  "CODEBERG_*TOKEN",
  "BITBUCKET_*",
];

/**
 * An executor whose boundary ended unasked waits for the one the agent
 * starts again (ensure.ts `restartUnasked`), which writes this executor anew (a
 * new file, so a new inode at `$0`: `ls -di`, the same on Linux and macOS),
 * then runs through it. It hears nothing of that start but the new
 * executor, so it looks each tenth of a second for the fleet's one quiet
 * spell (core bounded.ts `QUIET_MS`).
 */
const restartWait = `  rm -f "$mark"
  self=$(ls -di "$0" 2>/dev/null)
  for _ in $(seq ${QUIET_MS / 100}); do
    sleep 0.1
    now=$(ls -di "$0" 2>/dev/null)
    if [ -n "$now" ] && [ "$now" != "$self" ]; then PATH=$caller_path exec "$0" "$@"; fi
  done
`;

const stoppedLine = (id: string): string =>
  `cawco: workspace ${id}'s boundary is not running, so this command did not run. The workspace's next session starts it again.`;

/**
 * Linux: srt protects every clone-side deny path (`cloneDenies`: the clone's
 * git config, hooks and submodule dirs, the harness project config) with a
 * read-only bind, and the kernel drops such a bind in every other mount
 * namespace when the host renames or unlinks what it covers (a host-side
 * `git config` does: lock, then rename). The srt host watches for that and
 * starts the sandbox again (`boundary-host.ts`); this is the executor's own
 * look before every command: the running sandbox's mount table must still
 * hold every bind its host guards ({@link guardedOf}). When it does not, it
 * asks the host to start a new sandbox (SIGUSR1), and runs the command
 * through that one (REPORT.md §5d), waiting for as long as its host lives:
 * the host runs a sandbox or exits ({@link followTaker}), and
 * its own start was waited on while it wrote or worked. CawCo never writes a live copy's
 * config: it writes it only before the boundary starts (workspace.ts
 * `ownGitConfig`).
 */
const mountCheck = (id: string, gen: string, pid: string): string =>
  `place=${shellQuote(placeOf(id, gen))}
read -r outer inner _ < "$place" 2>/dev/null
if ! awk 'FILENAME == ARGV[1] { want[$0] = 1; next } ($5 in want) { delete want[$5] } END { for (p in want) exit 1 }' ${shellQuote(guardedOf(id, gen))} "/proc/\${inner:-0}/mountinfo" 2>/dev/null; then
  kill -USR1 ${pid} 2>/dev/null
  while kill -0 ${pid} 2>/dev/null; do
    read -r now _ < "$place" 2>/dev/null
    if [ -n "$now" ] && [ "$now" != "\${outer:-}" ]; then PATH=$caller_path exec "$0" "$@"; fi
    sleep 0.1
  done
  echo ${shellQuote(stoppedLine(id))} >&2
  exit 126
fi`;

/**
 * `followed`, a bash function: whether what has the command, or will take it,
 * still lives. Its answer no is final: nobody will write the command's output
 * or status any more. Off Linux's own sandbox that is the runner, `pid`.
 *
 * Linux: which sandbox runs the command. The srt host may start a new one at
 * any time ({@link mountCheck}), so the runner says in the request whose it is
 * as it takes it, and the host names the sandbox it runs ({@link namespaceOf}):
 * the command is lost when that is another, or when its own has died. The host
 * names none while it starts a sandbox, whose runner may take a request before
 * it is named, so the executor looks again. Until a sandbox takes it, the
 * host's being alive is what counts: it runs one or exits.
 *
 * A sandbox can die with a request read off the FIFO and claimed by nobody,
 * which looks from here as one still in the FIFO does. So a request nobody has
 * claimed is handed over again to each sandbox named after the one it was last
 * sent to (`sent`): the runner claims a request before it runs it, and
 * leaves a claimed one alone (runner.ts `runnerText`).
 */
const followTaker = (id: string, gen: string, pid: string): string =>
  walls() === "bwrap"
    ? `namespace=${shellQuote(namespaceOf(id, gen))}
# The sandbox its host names now, and its outer bwrap; none while one starts.
name=
outer=
claims=
named() {
  local space= inner=
  name=
  outer=
  if [ -e "$namespace" ]; then
    { read -r space outer; read -r name; } 2>/dev/null < "$namespace"
    claims=$name
    # Until 0.1.26: a host a build before this one started gives no name, only
    # the pid namespace, and its runner claims nothing.
    name=\${name:-$space}
  else
    # Until 0.1.26: a host a build before 0.1.24 started names no namespace,
    # and leaves the sandbox before in its place while it starts the next.
    read -r outer inner _ 2>/dev/null < ${shellQuote(placeOf(id, gen))}
    if kill -0 "\${outer:-0}" 2>/dev/null; then name=$(readlink "/proc/\${inner:-0}/ns/pid" 2>/dev/null); fi
  fi
}
taker=
missed=
followed() {
  local space= taken=
  kill -0 ${pid} 2>/dev/null || return 1
  # Who took it is read before who runs now: the other way round, one taken
  # between the two reads by a sandbox just started would pass for lost.
  if [ -s "$req/sandbox" ]; then { read -r space; read -r taken; } 2>/dev/null < "$req/sandbox"; fi
  taken=\${taken:-$space}
  named
  if [ -n "$taken" ]; then
    if [ -n "$name" ]; then
      [ "$name" = "$taken" ] || return 1
      taker=\${taker:-$outer}
    fi
    [ -z "$taker" ] || kill -0 "$taker" 2>/dev/null || return 1
  fi
  if [ -z "$name" ] || [ "$name $outer" = "$sent" ]; then return 0; fi
  if [ -n "$claims" ]; then
    [ -z "$taken" ] || return 0
    sent="$name $outer"
    printf '%s\\n' "$req" >&4
  elif ! streaming; then
    # Until 0.1.26: a runner that claims nothing might run it twice, so it is
    # never sent again, and one namespace number may be two sandboxes'. A
    # command the next sandbox does not start in the fleet's one quiet spell
    # went with the sandbox before.
    missed=\${missed:-$SECONDS}
    [ $((SECONDS - missed)) -lt ${QUIET_MS / 1000} ]
  fi
}
# Read before the request is sent, so one lost is always lost to this sandbox
# or a later one.
named
sent="$name $outer"`
    : `followed() { kill -0 ${pid} 2>/dev/null; }`;

/**
 * The executor: hands a command, the caller's directory and environment to
 * the workspace's runner over its FIFO, streams the output back and exits
 * with the command's status. It finds its own tools on the dirs of the
 * agent's PATH no session can change (core workspace-needs.ts
 * `trustedPath`), written into it;
 * the command runs with its caller's PATH, behind the hub's git helper and,
 * on macOS, the toolchain shims.
 */
/** A place's guard, looking before its command (place-guard.ts `placeGuard`): a place it cannot look at runs no command. Nothing for a clone or a design folder. */
const guardBefore = (id: string, held: Pick<Held, "gen" | "path">): string =>
  workspaceIdKind(id) === "place"
    ? `if ! ${shellQuote(perl())} ${shellQuote(guardOf(id, held.gen))} before "$req" ${shellQuote(held.path)} 2> "$req/guard-err"; then
  echo "cawco: this place's guard could not look at it before the command, so the command did not run: $(cat "$req/guard-err")" >&2
  rm -rf "$req"
  exit 126
fi
`
    : "";

/** A place's guard, judging what its command did (place-guard.ts `placeGuard`): what it moved fails the command, and so does a guard that could not look. Nothing for a clone or a design folder. */
const guardAfter = (
  id: string,
  held: Pick<Held, "gen" | "path" | "scratch">
): string =>
  workspaceIdKind(id) === "place"
    ? `${shellQuote(perl())} ${shellQuote(guardOf(id, held.gen))} after "$req" ${shellQuote(held.path)} ${shellQuote(held.scratch)} ${shellQuote(workspacePolicyFile(id))} "$HOME" >&2
guarded=$?
if [ "$guarded" = 3 ]; then status=1; elif [ "$guarded" != 0 ]; then echo "cawco: this place's guard could not check what the command changed, so the command is taken as failed." >&2; status=1; fi
`
    : "";

/** `text` with every character a POSIX extended regular expression reads as an operator escaped. */
const ereLiteral = (text: string): string =>
  text.replace(/[.[\]()*+?{}|^$\\]/gu, "\\$&");

/**
 * The end Claude Code puts on every Bash and Monitor command it hands its
 * shell prefix (hook-judge.ts `claudePrefixScript`), as an extended regular
 * expression over the whole command, its group 1 the file: ` && pwd -P >|
 * <CLAUDE_CODE_TMPDIR>/claude-<id>-cwd`, the file the CLI reads the
 * session's next working directory from once the command succeeded. The CLI
 * quotes the file only when it needs it (2.1.302 to 2.1.358: `&& pwd -P >|
 * /…/claude-6a33-cwd`), so both forms are taken; its id is four hex digits,
 * a Bash call's with a tag after it (`${Yt}-${Dn}`). The temp root is the
 * workspace's own (state.ts `Boundary.claudeTmp`), read only inside, so the
 * executor writes the file on the host.
 */
const claudeCwdTail = (id: string): string => {
  const file = `${ereLiteral(workspaceClaudeTmpDir(id))}/claude-[0-9a-f]{4}(-[0-9A-Za-z_]+)?-cwd`;
  return ` && pwd -P >\\| ('${file}'|${file})$`;
};

/**
 * A bash function, `ordered_path PATH`, that prints PATH ordered for the
 * version managers the workspace reaches (version-managers.ts
 * `versionManagerPathRules`): each rule's shims dir moved ahead of the first
 * dir under its root before it, and its own shims dir right after it. Every
 * other dir keeps its place, an empty one (the working dir) included. None
 * when no manager has shims.
 */
const orderedPath = (rules: readonly PathRule[]): string => {
  if (rules.length === 0) {
    return "";
  }
  const words = (pick: (rule: PathRule) => string) =>
    rules.map((rule) => shellQuote(pick(rule))).join(" ");
  return `rule_shims=(${words((rule) => rule.shims)})
rule_roots=(${words((rule) => rule.root)})
rule_owns=(${words((rule) => rule.own ?? "")})
ordered_path() {
  local rest="$1:" r i at first s o
  local -a dirs=() next=()
  while [ -n "$rest" ]; do dirs+=("\${rest%%:*}"); rest=\${rest#*:}; done
  for r in "\${!rule_shims[@]}"; do
    s=\${rule_shims[r]}
    o=\${rule_owns[r]}
    at=-1
    first=-1
    for i in "\${!dirs[@]}"; do [ "\${dirs[i]}" = "$s" ] && { at=$i; break; }; done
    [ "$at" -ge 0 ] || continue
    for ((i = 0; i < at; i++)); do
      case \${dirs[i]} in "\${rule_roots[r]}"/*) first=$i; break ;; esac
    done
    next=()
    for i in "\${!dirs[@]}"; do
      if [ "$i" -eq "$first" ] || { [ "$i" -eq "$at" ] && [ "$first" -lt 0 ]; }; then
        next+=("$s")
        [ -z "$o" ] || next+=("$o")
      fi
      [ "$i" -eq "$at" ] || next+=("\${dirs[i]}")
    done
    dirs=("\${next[@]}")
  done
  local IFS=:
  printf '%s' "\${dirs[*]}"
}
`;
};

/**
 * For a session on THE OLD WAY (session-credential.ts), and gone with it: once
 * this build's trial is over its commands read its credential from a file of
 * the session's own, as every other's do, which this writes on the host. Its
 * folder is named by a hash of the credential, which only its session has:
 * the same at every call, another once it is replaced. A command whose file
 * can't be written runs as it came, and so does every command while the build
 * before may come back (on-trial.ts), to what it leaves running or to this
 * very text. `named` as {@link settledTest} takes it.
 */
const ownCredentialFile = (id: string, named: boolean): string => {
  const { sessionCredential, sessionCredentialFile } = CAWCO_ENV;
  const all = shellQuote(workspaceCredentialsDir(id));
  return `# For a session on THE OLD WAY (agent session-credential.ts): its commands read its credential from its file.
if [ -n "\${${sessionCredential}:-}" ] && ${settledTest(named)}; then
  own=$(printf 'cawco session credential %s' "$${sessionCredential}" | if command -v sha256sum >/dev/null; then sha256sum; else shasum -a 256; fi 2>/dev/null)
  own=\${own%% *}
  if [ \${#own} = 64 ]; then
    own=${all}/$own
    if [ "$(cat "$own/${CREDENTIAL_FILE_NAME}" 2>/dev/null)" != "$${sessionCredential}" ]; then
      (
        umask 077
        [ -d ${all} ] || mkdir ${all}
        mkdir -p "$own" && printf %s "$${sessionCredential}" > "$own/.new.$$" && mv -f "$own/.new.$$" "$own/${CREDENTIAL_FILE_NAME}"
      ) 2>/dev/null
    fi
    # Never listed, however it came to be there (core folders.ts).
    [ -r ${all} ] && chmod 300 ${all} 2>/dev/null
    if [ "$(cat "$own/${CREDENTIAL_FILE_NAME}" 2>/dev/null)" = "$${sessionCredential}" ]; then
      export ${sessionCredentialFile}="$own/${CREDENTIAL_FILE_NAME}"
      unset ${sessionCredential}
    fi
  fi
fi
`;
};

/**
 * The executor's text for the boundary whose host is `held.pid`, which it
 * signals (`kill -USR1`) and looks for (`kill -0`). Undefined for the form's
 * own text (plan.ts `planFor`), which is hashed and never run, and names no
 * process.
 *
 * `--claude` is a claude session's shell prefix's (hook-judge.ts `claudePrefixScript`): COMMAND is whatever its CLI runs through it, a Bash
 * or Monitor call, a shell-form hook, a stdio MCP server's start, and all of
 * it runs inside. The executor's stdin reaches the command (`$req/in`, a
 * FIFO the command reads through a pipe, as its output leaves through one:
 * runner.ts `runnerText`), since a hook reads its call there and a server its
 * requests. A command that ends in the CLI's working-directory tail
 * ({@link claudeCwdTail}) runs without it, shows the workspace's notice
 * first, as `--session` does, and on status 0 the directory it ended in is
 * written to the CLI's file on the host, as the tail's `&&` would. One with
 * no such tail runs as it is: the tail's write fails inside, never outside.
 *
 * `--session --cwd-out FILE` is the judge's rewrite of a shell call from a
 * claude CLI launched before the prefix (`boundary-judge.ts`
 * `throughExecutor`), the form that build's judge wrote too: on status 0 the
 * directory the command ended in is written to FILE on the host, and the
 * rewrite's own shell `cd`s there. So a call an earlier build's judge
 * answered just before an update runs on this executor, and one this build's
 * judge answered runs on the earlier executor until it is written again.
 */
export const execScript = (
  id: string,
  held: Pick<Held, "exec" | "gen" | "path" | "scratch"> & {
    readonly pid: Pid | undefined;
  }
): string => {
  // Linux's own sandbox, with a mount table and a pid namespace to look at.
  const bwrap = walls() === "bwrap";
  const pid = held.pid === undefined ? "PID" : String(held.pid);
  // The workspace's read-only bin first: the hub's git helpers (`hub-git.ts`)
  // and, on macOS, the toolchain shims, one folder.
  const helpers = `${gitHelperDirOf(id)}:`;
  // The caller's PATH ordered for the version managers the workspace
  // reaches: each one's shims ahead of its own frozen install dirs.
  const rules = versionManagerPathRules(
    workspaceStoresSync(id)?.stores ?? [],
    join(workspaceXdgDirs(id).data, "mise", "shims")
  );
  const ordering = orderedPath(rules);
  // The PATH asked for: the launch keeps of it what the boundary lets a
  // command search (runner.ts `LAUNCH`).
  const path = `printf '%s' ${shellQuote(helpers)}"${ordering ? '$(ordered_path "$caller_path")' : "$caller_path"}" > "$req/path"`;
  return `#!${systemProgram("bash")}
# CawCo workspace ${id}: runs one shell command inside the workspace's boundary.
# exec [--session [--cwd-out FILE] | --claude] COMMAND — a session's command
# (--session) shows the workspace's notice first, and FILE gets the directory
# it ended in; --claude is a claude session's shell prefix's.
caller_path=$PATH
PATH=${shellQuote(trustedPath())}
export PATH
${ordering}# This command is this generation's from here until it exits: the agent keeps
# the generation running while the mark names a live executor.
marks=${shellQuote(commandsOf(id, held.gen))}
mark="$marks/$$"
mkdir -p "$marks" 2>/dev/null && : > "$mark"
# What copies this executor's stdin to the command, once it runs.
feed=
trap 'rm -f "$mark"; [ -z "$feed" ] || kill "$feed" 2>/dev/null' EXIT
# While the agent replaces the boundary, wait, then run through the new one.
# Waiting runs nothing in this generation, so the mark goes meanwhile: the
# agent's handover holds the gate up for the marked commands to end, and one
# waiting here is none of them.
gate=${shellQuote(gateOf(id))}
if [ -e "$gate" ]; then
  rm -f "$mark"
  while [ -e "$gate" ] && kill -0 "$(cat "$gate" 2>/dev/null)" 2>/dev/null; do sleep 0.1; done
  [ -e "$gate" ] || PATH=$caller_path exec "$0" "$@"
  : > "$mark"
fi
fifo=${shellQuote(fifoOf(id, held.gen))}
if ! [ -p "$fifo" ] || ! kill -0 ${pid} 2>/dev/null; then
${restartWait}  echo ${shellQuote(stoppedLine(id))} >&2
  exit 126
fi
${bwrap ? mountCheck(id, held.gen, pid) : ""}
session=
claude=
if [ "$1" = --session ]; then session=1; shift; elif [ "$1" = --claude ]; then claude=1; shift; fi
# Where the CLI reads a Bash or Monitor call's next working directory from:
# the file the judge's rewrite names, or the CLI's own tail.
cwd_file=
if [ -n "$session" ] && [ "$1" = --cwd-out ]; then cwd_file=$2; shift 2; fi
command=$1
if [ -n "$claude" ]; then
  tail=${shellQuote(claudeCwdTail(id))}
  if [[ $command =~ $tail ]]; then
    session=1
    cwd_file=\${BASH_REMATCH[1]}
    case $cwd_file in \\'*) cwd_file=\${cwd_file:1:\${#cwd_file}-2} ;; esac
    command=\${command:0:\${#command}-\${#BASH_REMATCH[0]}}
  fi
fi
# A session's command shows what CawCo did to the work meanwhile, once. What it
# shows stays, with its process on the end of the name, until the command has
# ended: a command killed before may have reached no one, and what is there then
# was not shown (state.ts \`waitingNotice\`). So it is the next command's to
# show, by one rename, which only one of two gets.
notice=${shellQuote(noticeOf(id))}
shown=()
if [ -n "$session" ]; then
  for left in "$notice".* "$notice"; do
    [ -s "$left" ] || continue
    by=\${left#"$notice"}
    by=\${by##*.}
    case $by in *[!0-9]*) continue ;; esac
    [ -n "$by" ] && [ "$by" != $$ ] && kill -0 "$by" 2>/dev/null && continue
    mv "$left" "$left.$$" 2>/dev/null || continue
    shown+=("$left.$$")
    cat "$left.$$" >&2
  done
fi
noticed() { [ \${#shown[@]} = 0 ] || rm -f "\${shown[@]}"; }
# Named for the session that asks: macOS shows the agent no environment of
# Apple's own programs, so its work is told from another's by this name.
who=
case $${CAWCO_ENV.instanceId} in '' | *[!0-9A-Za-z-]*) ;; *) who=$${CAWCO_ENV.instanceId}. ;; esac
req=$(mktemp -d ${shellQuote(held.scratch)}/.run."$who"XXXXXX) || exit 126
# The mark names the request before the runner hears of it: the agent tells
# its own commands' processes inside by it.
{ printf '%s\\n' "$req" > "$mark"; } 2>/dev/null
printf '%s' "$command" > "$req/cmd"
pwd -P > "$req/cwd"
${ownCredentialFile(id, held.pid !== undefined)}# The caller's environment but its keeper's tree mark: what the command
# leaves running is the boundary's, under the boundary's own mark, never
# swept as the calling session's when that session's process ends.
{
  (unset ${CAWCO_ENV.sessiondTree}; export -p)
${commandEnv(id, held.path)
  .map((line) => `  echo ${shellQuote(line)}`)
  .join("\n")}
} > "$req/env"
${path}
mkfifo "$req/out" "$req/err" "$req/opened"
[ -z "$claude" ] || mkfifo "$req/in"
# Cut off: the runner ends the command's group, in the sandbox's own pid
# space, where the pid it wrote means that group (the runner's "cancel").
# A pid is there only once the request went over fd 4, and names nothing of
# this command's in the sandbox after its own.
trap 'p=$(cat "$req/pid" 2>/dev/null); [ -n "$p" ] && followed && printf "cancel %s\\n" "$p" >&4; unopened; discard; exit 143' TERM INT HUP
# Ends the copy of each stream nobody opened, which would wait in its open for good.
out=
err=
opened=
streaming() { [[ $opened = *out* && $opened = *err* ]]; }
unopened() {
  [[ -z $out || $opened = *out* ]] || { kill -KILL "$out"; wait "$out"; }
  [[ -z $err || $opened = *err* ]] || { kill -KILL "$err"; wait "$err"; }
} 2>/dev/null
# The request goes whole, by a rename: deleted file by file it could lose its
# claim first, and a runner handed it again would run it again.
discard() {
  mv "$req" "$req.done"
  rm -rf "$req.done"
} 2>/dev/null
cut_off() {
  unopened
  wait "$out" "$err" 2>/dev/null
  echo ${shellQuote(`cawco: workspace ${id}'s boundary stopped while this command ran, so it was cut off.`)} >&2
  noticed
  discard
  exit 137
}
# The request goes over the runner's FIFO on fd 4, held open until this
# executor exits. The runner reads the FIFO to its end and opens it again
# (runner.ts \`runnerText\`): a request written and closed between that end
# and the close was dropped with the pipe, and its executor waited on output
# that never came until its caller killed it (a PreToolUse hook, 600 s). While
# a writer holds it the FIFO has no end, and a close keeps what is written.
# Opened for reading too, which nothing here does: opened for writing alone it
# waits for a runner that may never come, and a write as a sandbox dies ends
# this executor (SIGPIPE).
${guardBefore(id, held)}${followTaker(id, held.gen, pid)}
exec 4<> "$fifo"
printf '%s\\n' "$req" >&4
# This executor's stdin, to the command: an asynchronous command's own is
# /dev/null unless it names another, so it takes it on fd 3. A closed one is
# an empty one, so the command still reads its end. Copied by perl, a read at
# a time: the CLI's stdin is a socket, which uutils' cat 0.8 held until it
# closed, so a server never saw its first request.
if [ -n "$claude" ]; then
  { exec 3<&0; } 2>/dev/null || exec 3</dev/null
  ${shellQuote(perl())} -e 'while (sysread(STDIN, my $read, 65536)) { syswrite(STDOUT, $read) or last }' <&3 > "$req/in" 3<&- 4>&- & feed=$!
  exec 3<&-
fi
# Each stream's copy waits in its open until the command's side opens it, says
# so on fd 5, and copies.
exec 5<> "$req/opened"
{ exec < "$req/out"; echo out >&5; exec cat 5>&-; } 4>&- & out=$!
{ exec < "$req/err"; echo err >&5; exec cat >&2 5>&-; } 4>&- & err=$!
# The runner's side of a stream opens only while its sandbox lives, so until
# both are open the taker is looked at each second; a stream opening is heard
# at once. An open one ends with the sandbox, so from there nothing is looked at.
until streaming; do
  if read -r -t 1 stream <&5; then opened="$opened $stream"; else followed || cut_off; fi
done
# Until 0.1.26: a sandbox with no name may share its pid namespace's number with
# a later one, so its bwrap is noted now, while it runs.
followed
wait "$out" "$err"
# A sandbox stopped mid-command leaves no status: the command is cut off.
until [ -s "$req/status" ]; do
  followed || [ -s "$req/status" ] || cut_off
  sleep 0.01
done
status=$(cat "$req/status")
# Killed, and its taker gone: cut off with it. A runner that ends with no pid
# namespace of its own (macOS), or one a build before this started, writes the
# status of a command killed as it ends.
[ "$status" != 137 ] || followed || cut_off
${guardAfter(id, held)}if [ -n "$cwd_file" ] && [ "$status" = 0 ] && [ -s "$req/cwd-out" ]; then cat "$req/cwd-out" > "$cwd_file"; fi
noticed
discard
exit "$status"
`;
};

/**
 * The runtime dir every command of workspace `id` runs with (core
 * paths/workspace.ts `workspaceRuntimeDir`), mode 0700 whatever the umask:
 * pnpm takes no other for its store locks, and one other users can write to
 * it ignores. The workspace writes its scratch dir, so it is opened without
 * following a link (a link a workspace planted there is never changed
 * through, and the log says so) and changed through that handle.
 */
export const makeRuntimeDir = async (id: string): Promise<void> => {
  const dir = workspaceRuntimeDir(id);
  await makeFolder(dir, { exclusive: true }).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code !== "EEXIST") {
        throw error;
      }
    }
  );
  const handle = await openFile(
    dir,
    // biome-ignore lint/suspicious/noBitwiseOperators: open(2) takes its flags as one bit set
    constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW
  ).catch((error: NodeJS.ErrnoException) => {
    console.warn(
      `[workspace] ${id}: ${dir} is not a folder of its own (${error.code}), so pnpm's store locks have no runtime dir there`
    );
  });
  if (!handle) {
    return;
  }
  try {
    // biome-ignore lint/suspicious/noBitwiseOperators: a mode's permission bits
    if (((await handle.stat()).mode & 0o777) !== 0o700) {
      await handle.chmod(0o700);
    }
  } finally {
    await handle.close();
  }
};

/**
 * Whether `path`, in workspace `id`'s scratch dir, is reached from the
 * scratch dir through folders of its own: no entry on the way down is a
 * link (or anything but a folder), each looked at without following it.
 * One not there yet is the scratch dir's own: `mkdir` makes it there.
 */
export const ownInScratch = async (
  id: string,
  path: string
): Promise<boolean> => {
  let at = scratchOf(id);
  for (const part of relative(at, path).split("/")) {
    at = join(at, part);
    const found = await lstat(at).catch(() => undefined);
    if (!found) {
      return true;
    }
    if (!found.isDirectory()) {
      return false;
    }
  }
  return true;
};
