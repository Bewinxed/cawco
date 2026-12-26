/**
 * `boundary-judge.ts SOCKET HOOK GRACE_S EXEC PREFIX CLAUDE_TMP POLICY CAT RM BUILD`: a
 * workspace's judge, which answers its hook (`boundary/hook-judge.ts` `hookScript`)
 * for every shell or path-naming tool call of a work item's claude session
 * (`HOOKED_TOOLS`). sessiond holds it beside the boundary, so it outlives the
 * agent; the hook only hands it the call over SOCKET and says what it
 * answered. A process start per call cost the hook a fresh Bun every time,
 * which a loaded Mac takes long to schedule; this one starts once.
 *
 * A shell call (`Bash`, `Monitor`) runs through the CLI's shell prefix, which
 * the CLI applies after its permission rules: the workspace's PREFIX
 * (`boundary/hook-judge.ts` `claudePrefixScript`) runs it inside the boundary. So the
 * judge answers it with no decision, and the CLI's own rules (deny, ask,
 * allow, from every settings source) judge the command as the model wrote
 * it; never `allow`, which would answer an `ask` rule for the person. When
 * the CLI's prefix is another (a settings file's `env` changed it) the call
 * is refused: it would run outside the boundary. A CLI whose environment
 * names no prefix at all was launched by a build before the prefix (every
 * CLI since gets it, and a settings file can give a variable a string but
 * never take one away): its call is rewritten to run through the executor,
 * inside, as that build did, so a turn running across a deploy goes on, and
 * the agent relaunches it onto the prefix as the turn ends. The rewrite
 * carries the directory the command ended in back out (the executor's
 * `--cwd-out`, a file under CLAUDE_TMP, which nothing inside can write) and
 * `cd`s there, so the session's working directory still follows its `cd`s;
 * it runs in the CLI's own shell, on the host, so it names `cat` and `rm` by
 * their absolute paths. Every other call — the CLI's own file tools, MCP
 * calls — is judged by the workspace's policy (`workspace-judge.ts`, read
 * again for each call, since the agent writes it again as the machine
 * changes): each path it names that the policy refuses refuses the call,
 * with the reason the model reads. A call that loads a skill names none:
 * it is judged by every file the session loads from the clone by itself.
 *
 * The hook also runs before each compaction (`PreCompact`): Claude Code
 * reads its instruction files again once it has compacted, mid-turn, into
 * the request after it, and judges no tool call on the way. A compaction is
 * answered by the instruction files the session reads from the clone
 * (`workspace-judge.ts` `judgeInstructions`): one that leads to a file the
 * workspace does not read refuses it, and the CLI goes on uncompacted, with
 * the instruction files it read at the turn's start.
 *
 * It is a plain script on Bun, never a module of cawco: cawco's own start-up
 * took over 30s on a loaded machine. The agent writes this file, the judge
 * and the protocol (boundary/protocol.ts) beside it into the workspace's
 * state dir, which nothing inside the boundary can write. A binary install
 * runs it on cawco's own runtime (`BUN_BE_BUN=1`), and a checkout runs it on
 * bun. So it imports only Bun's and node's built-ins, the judge and the
 * protocol.
 *
 * The wire: the hook sends the call's JSON on one line and its CLI's shell
 * prefix, in hex, on the next (`-` when it names none); the judge answers
 * `0` and what the hook prints on stdout, or `2` and why the call is
 * refused, then its end mark (protocol.ts `JUDGE_ANSWER_END`), and closes. Anything it
 * cannot do answers `2`: a call never runs outside the boundary or the
 * policy. A reader takes the answer whole at its end mark, and never waits
 * for the connection's end: on macOS Bun's server at times never sent it
 * once the answer was written (2026-10-25, judge-answers j1: 3 of 3000
 * calls in a row, each hook holding its connection with nothing queued on
 * either end until its 80 s ran out; in a scratch fleet, 7 of some 270).
 *
 * A judge of another form (another build's) is replaced by starting the new
 * one on its own socket and pointing the hook at it. A hook already running
 * still asks this one, so it leaves only once HOOK has not named SOCKET for
 * GRACE_S, the longest a hook lives, and goes with the workspace's state dir.
 */
import { randomUUID } from "node:crypto";
import { accessSync, constants, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import {
  JUDGE_ALLOWS,
  JUDGE_ANSWER_END,
  JUDGE_BUILD_QUESTION,
  JUDGE_NO_PREFIX,
  JUDGE_READY,
  JUDGE_REFUSES,
  JUDGE_USAGE,
  judgeArgsOf,
} from "./boundary/protocol";

/** The judge's module; only its type is imported here, which Bun erases. */
type Judge = typeof import("@cawco/core/workspace-judge");

/** CAT and RM: the agent's, as its PATH finds them (core workspace-needs.ts), for a rewrite's shell, whose PATH is the session's. */
const handed = judgeArgsOf(process.argv.slice(2));
if (!handed) {
  throw new Error(JUDGE_USAGE);
}
const {
  socket,
  hook,
  graceS,
  exec,
  prefix,
  claudeTmp,
  policyFile,
  cat,
  rm,
  build,
} = handed;

/** The copy the agent wrote beside this script (`JUDGE_SCRIPT`). */
const { judgeCall, judgeInstructions, readPolicy, SeenTrees }: Judge =
  await import(join(import.meta.dir, "workspace-judge.ts"));

/** What the looks over the whole clone keep for the next, a skill's load and a compaction each asking one. */
const trees = new SeenTrees();

/** The tools whose command runs through the CLI's shell prefix; every other tool is judged. */
const SHELL_TOOLS = new Set(["Bash", "Monitor"]);

const refuse = (reason: string): string => `${JUDGE_REFUSES}\n${reason}`;

/** What the model reads when its CLI's shell prefix is not the workspace's. */
const UNPREFIXED =
  "cawco: this session's shell commands would run outside the workspace's boundary (a settings file sets CLAUDE_CODE_SHELL_PREFIX to something other than the workspace's executor), so this call did not run. Say so and end your turn: that setting is the person's to change.";

const HEX = /^(?:[0-9a-f]{2})*$/u;

const quote = (value: string): string => `'${value.replaceAll("'", "'\\''")}'`;

/**
 * Shell call `call` of a CLI launched before the prefix, rewritten to run
 * inside the boundary through the executor, its directory carried back
 * (the module's doc), as that build's judge rewrote it, its `cat` and
 * `rm` the agent's (CAT, RM) where that build named `/bin`'s. Allowed,
 * as that build allowed it: the CLI judged its rules on this rewrite all
 * along, until it is relaunched.
 */
const throughExecutor = (
  call: Record<string, unknown>,
  written: string
): string => {
  const ended = quote(join(claudeTmp, `.cwd-${randomUUID()}`));
  const command = `${quote(exec)} --session --cwd-out ${ended} ${quote(written)}; __cawco_status=$?; if [ -s ${ended} ]; then cd -- "$(${quote(cat)} ${ended})"; fi; ${quote(rm)} -f ${ended}; (exit $__cawco_status)`;
  return `${JUDGE_ALLOWS}\n${JSON.stringify({
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      permissionDecision: "allow",
      updatedInput: { ...call, command },
    },
  })}`;
};

/**
 * The answer to a compaction in folder `cwd`: refused while an instruction
 * file the session reads from the clone leads to a file the workspace does
 * not read, which the CLI would read into the request after it.
 */
const compaction = (cwd: unknown): string => {
  if (typeof cwd !== "string") {
    throw new Error("the compaction names no working directory");
  }
  const verdict = judgeInstructions(
    readPolicy(policyFile),
    { harness: "claude", cwd, refusing: "this compaction" },
    trees
  );
  return verdict.ok ? `${JUDGE_ALLOWS}\n` : refuse(verdict.reason);
};

/** The answer to shell call `call` from a CLI whose shell prefix is `shellPrefix` (in hex). */
const shellCall = (
  call: Record<string, unknown>,
  shellPrefix: string
): string => {
  // Monitor's websocket form runs no command, so there is nothing to bound.
  if (typeof call.command !== "string") {
    return `${JUDGE_ALLOWS}\n`;
  }
  if (shellPrefix === JUDGE_NO_PREFIX) {
    return throughExecutor(call, call.command);
  }
  if (!HEX.test(shellPrefix)) {
    throw new Error("the hook sent no shell prefix");
  }
  // No decision: the CLI's own permission flow goes on, on the command as
  // written, and its prefix runs it inside.
  return Buffer.from(shellPrefix, "hex").toString("utf8") === prefix
    ? `${JUDGE_ALLOWS}\n`
    : refuse(UNPREFIXED);
};

/** The answer to one call, as the hook's JSON input names it, from a CLI whose shell prefix is `shellPrefix` (in hex). */
const answer = (text: string, shellPrefix: string): string => {
  try {
    // The workspace's executor is gone when the workspace was archived.
    accessSync(exec, constants.X_OK);
    // A plain Bun script beside the policy: read as unknown and narrowed.
    const parsed: unknown = JSON.parse(text);
    const field = (key: string): unknown =>
      typeof parsed === "object" && parsed !== null
        ? Reflect.get(parsed, key)
        : undefined;
    const toolInput = field("tool_input");
    const input = {
      cwd: field("cwd"),
      tool_input:
        typeof toolInput === "object" && toolInput !== null
          ? Object.fromEntries(Object.entries(toolInput))
          : undefined,
      tool_name: field("tool_name"),
      transcript_path: field("transcript_path"),
    };
    if (field("hook_event_name") === "PreCompact") {
      return compaction(input.cwd);
    }
    if (typeof input.tool_name !== "string") {
      throw new Error("the call names no tool");
    }
    const call = input.tool_input ?? {};
    if (input.tool_name === "PowerShell") {
      // Its commands are PowerShell's, which the executor's bash cannot run.
      return refuse(
        "cawco: PowerShell does not run in a workspace: its commands would run outside the workspace's boundary. Use Bash."
      );
    }
    if (SHELL_TOOLS.has(input.tool_name)) {
      return shellCall(call, shellPrefix);
    }
    if (typeof input.cwd !== "string") {
      throw new Error("the call names no working directory");
    }
    const verdict = judgeCall(
      readPolicy(policyFile),
      {
        harness: "claude",
        tool: input.tool_name,
        input: call,
        cwd: input.cwd,
        transcript:
          typeof input.transcript_path === "string"
            ? input.transcript_path
            : undefined,
      },
      trees
    );
    return verdict.ok ? `${JUDGE_ALLOWS}\n` : refuse(verdict.reason);
  } catch (error) {
    return refuse(
      `cawco: this call did not run, because the workspace boundary could not judge it: ${error instanceof Error ? error.message : String(error)}`
    );
  }
};

/**
 * What `received` asks, once it holds all of it: the agent's build question
 * on its one line, or a call on its first line with its CLI's shell prefix
 * on the second. Nothing while a line is still to come.
 */
const answerTo = (received: string): string | undefined => {
  const first = received.indexOf("\n");
  if (first < 0) {
    return;
  }
  const call = received.slice(0, first);
  if (call === JUDGE_BUILD_QUESTION) {
    return `${JUDGE_ALLOWS}\n${build}`;
  }
  const second = received.indexOf("\n", first + 1);
  return second < 0
    ? undefined
    : answer(call, received.slice(first + 1, second));
};

const server = createServer((connection) => {
  const chunks: Buffer[] = [];
  connection.on("data", (chunk: Buffer) => {
    chunks.push(chunk);
    if (!chunk.includes(10)) {
      return;
    }
    const answered = answerTo(Buffer.concat(chunks).toString("utf8"));
    if (answered === undefined) {
      return;
    }
    connection.removeAllListeners("data");
    connection.end(
      `${answered.replaceAll(JUDGE_ANSWER_END, "")}${JUDGE_ANSWER_END}`
    );
  });
  // A hook killed mid-call leaves nothing to answer.
  connection.on("error", () => connection.destroy());
});

rmSync(socket, { force: true });
server.listen(socket, () => {
  console.log(JUDGE_READY);
});

/** How often the judge looks whether the hook still names it. */
const LOOK_MS = 10_000;
const graceMs = Number(graceS) * 1000;
let unnamedSince: number | undefined;
setInterval(() => {
  let named = false;
  try {
    named = readFileSync(hook, "utf8").includes(socket);
  } catch {
    // The workspace's state dir is gone: so is its hook.
  }
  if (named) {
    unnamedSince = undefined;
    return;
  }
  unnamedSince ??= Date.now();
  if (Date.now() - unnamedSince >= graceMs) {
    server.close();
    rmSync(socket, { force: true });
    process.exit(0);
  }
}, LOOK_MS);
