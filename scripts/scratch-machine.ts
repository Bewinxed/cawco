/**
 * A machine for the scratch stack (scratch-stack.sh): the real agent, from
 * this checkout, in a home of its own holding one long Claude Code
 * conversation, joined to the scratch hub. The fixture's sessions all sit on
 * machines that are not there, so without it no conversation on the stack
 * can be opened. Runs on Linux and macOS.
 *
 *   bun scripts/scratch-machine.ts seed <dir> <turns>
 *     Writes the conversation under <dir>/home and prints its machine id,
 *     session id and folder, one line, for the stack to hand a fixture row.
 *   bun scripts/scratch-machine.ts run <dir> <hub port>
 *     Runs the agent against the hub on 127.0.0.1:<hub port> until it is
 *     stopped. Its MCP gateway takes <hub port>+3, and its browsers' ports
 *     are moved off the fixed range (core browser.ts `BROWSER_PORTS`) to
 *     <hub port>+299 on, past the stack's previews (scratch-stack.sh: its
 *     dashboard port, the hub one above, previews 200 to 250 above), so it
 *     runs beside a machine's own agent and beside another stack. Its
 *     runtime dir is <dir>/run (mode 0700, made fresh, removed on stop). A
 *     TERM or INT, or the agent's own exit, ends every process the agent
 *     started, however it left the agent's process group (a sessiond, a
 *     workspace's view, a served preview), then this one: see {@link sweep}.
 *   bun scripts/scratch-machine.ts append <dir> <turns>
 *     Adds turns to the conversation, stamped now: what it says while a page
 *     is away. The agent streams them to the hub as it would a live session.
 *   bun scripts/scratch-machine.ts end <stack dir>
 *     Ends every process whose environment names <stack dir> in
 *     `SCRATCH_STACK_DIR`, which the stack gives each process it starts and
 *     `run` hands its agent: whatever any run of that stack left, wherever
 *     it was reparented. The stack runs it as it starts and as it stops.
 */
import { dlopen, FFIType } from "bun:ffi";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { connect } from "node:net";
import { join, resolve } from "node:path";
import { BROWSER_PORTS } from "../packages/core/src/browser";
import { CLAUDE_DIR_NAME } from "../packages/core/src/claude-dirs";
import {
  processArgs,
  processTable,
} from "../packages/core/src/process-identity";
import { listedPid, signal } from "../packages/core/src/signal";

/** The machine id the agent registers as (core machine-id.ts reads `CAWCO_MACHINE_ID`). */
const MACHINE = "scratch-machine";
const SESSION = "5c4a7c4e-0000-4000-8000-5c4a7c4e0001";
const WORDS =
  "the socket page transcript scroll resume hub board layout frame composer sidebar sheet render virtual row measure height anchor offset cache reload shown hidden".split(
    " "
  );

/** Whether something answers on the unix socket at `path`: a running process's, not a file left behind. */
const answers = (path: string): Promise<boolean> =>
  new Promise((done) => {
    const socket = connect(path);
    socket.once("connect", () => {
      socket.destroy();
      done(true);
    });
    socket.once("error", () => done(false));
  });

/**
 * Makes this process the child subreaper of everything under it (Linux
 * `prctl(PR_SET_CHILD_SUBREAPER, 1)`, prctl(2)): a process the agent starts
 * detached (`setsid`, as its sessiond and a workspace's view holder are) or
 * double-forked is reparented here when its parent ends, never to init, so it
 * stays in this process's tree for {@link sweep}. The same rule as a
 * boundary's launcher in a place (agent boundary/runner.ts). macOS has no
 * subreaper: there a process is found only while its parent lives, which
 * {@link sweep}'s listing, taken before anything is signalled, covers.
 */
const PR_SET_CHILD_SUBREAPER = 36;
/** waitpid(2)'s "return immediately if no child has exited". */
const WNOHANG = 1;
/** How often the ended orphans are reaped. Our call: a stack ends a few hundred an hour. */
const REAP_MS = 5000;
/**
 * Takes the orphans under this process ({@link PR_SET_CHILD_SUBREAPER}), and
 * answers what reaps those that have ended, as init would: unreaped, each
 * stands as a zombie and holds its process id, and a stack of two hours held
 * 900, past which its workspace could start no process (EAGAIN). `own`: the
 * child the runtime started and waits for itself, never reaped here.
 */
const takeOrphans = (): ((own: number | undefined) => void) => {
  if (process.platform !== "linux") {
    return () => undefined;
  }
  const { prctl, waitpid } = dlopen("libc.so.6", {
    waitpid: {
      args: [FFIType.i32, FFIType.ptr, FFIType.i32],
      returns: FFIType.i32,
    },
    prctl: {
      args: [FFIType.i32, FFIType.u64, FFIType.u64, FFIType.u64, FFIType.u64],
      returns: FFIType.i32,
    },
  }).symbols;
  if (prctl(PR_SET_CHILD_SUBREAPER, 1, 0, 0, 0) !== 0) {
    console.error(
      "scratch-machine.ts: the kernel refused prctl(PR_SET_CHILD_SUBREAPER), so a process the agent detaches can outlive the stack"
    );
    process.exit(1);
  }
  return (own) => {
    setInterval(async () => {
      for (const { pid, ppid, state } of await processTable()) {
        if (ppid === process.pid && pid !== own && state.startsWith("Z")) {
          waitpid(pid, null, WNOHANG);
        }
      }
    }, REAP_MS).unref();
  };
};

/**
 * Every living process under this one, from core's process reader (Linux
 * `/proc`, macOS `kern.proc.all`). A zombie is left out: it runs nothing,
 * and an orphan reparented here is one until it is reaped ({@link takeOrphans}).
 */
const descendants = async (): Promise<number[]> => {
  const children = new Map<number, number[]>();
  for (const row of await processTable()) {
    if (row.state.startsWith("Z")) {
      continue;
    }
    const under = children.get(row.ppid) ?? [];
    under.push(row.pid);
    children.set(row.ppid, under);
  }
  const found: number[] = [];
  const next = [process.pid];
  for (let pid = next.pop(); pid !== undefined; pid = next.pop()) {
    for (const child of children.get(pid) ?? []) {
      found.push(child);
      next.push(child);
    }
  }
  return found;
};

/**
 * The variable every process a scratch stack starts carries, naming its
 * scratch dir (scratch-stack.sh `clean`): the machine hands it to its agent,
 * and what the agent starts inherits it, a sessiond it detaches among them.
 */
const MARK = "SCRATCH_STACK_DIR";
/** What a session's boundary gives a process to reach the network and keep packages with. */
const WAY_OUT = [
  "HTTPS_PROXY",
  "HTTP_PROXY",
  "NO_PROXY",
  "BUN_INSTALL_CACHE_DIR",
] as const;

/**
 * Every living process, this one aside, whose environment names `stack` in
 * {@link MARK}: what any run of that stack started, wherever it went since.
 * A sessiond the agent detached (`setsid`) is reparented to init once this
 * machine ends without sweeping (a KILL to it or its process group), and
 * {@link descendants} never sees it again; its environment still names the
 * stack.
 */
const marked = async (stack: string): Promise<number[]> => {
  const line = `${MARK}=${stack}`;
  const rows = (await processTable()).filter(
    (row) => row.pid !== process.pid && !row.state.startsWith("Z")
  );
  const named = await Promise.all(
    rows.map(async (row) =>
      (await processArgs(row.pid))?.env.includes(line) ? row.pid : undefined
    )
  );
  return named.filter((pid): pid is number => pid !== undefined);
};

/** One gone between the listing and the signal is no matter. */
const signalAll = (pids: readonly number[], name: NodeJS.Signals): void => {
  for (const pid of pids) {
    signal(listedPid(pid), name);
  }
};

/** How long the agent's processes have to end on a TERM before they are killed. */
const SWEEP_TERM_MS = 5000;
/** How long a killed process has to leave the listing. */
const SWEEP_KILL_MS = 2000;
const SWEEP_LOOK_MS = 100;

/**
 * Ends every process `find` lists ({@link descendants}, or {@link marked}):
 * a TERM to each, again to any that appears while they end, then a KILL to
 * what is left after {@link SWEEP_TERM_MS}. Returns what still runs after
 * the KILL, which should be nothing.
 */
const sweep = async (find: () => Promise<number[]>): Promise<number[]> => {
  const termUntil = Date.now() + SWEEP_TERM_MS;
  const termed = new Set<number>();
  for (let left = await find(); left.length > 0; left = await find()) {
    if (Date.now() >= termUntil) {
      signalAll(left, "SIGKILL");
      const killUntil = Date.now() + SWEEP_KILL_MS;
      while (left.length > 0 && Date.now() < killUntil) {
        await Bun.sleep(SWEEP_LOOK_MS);
        left = await find();
      }
      return left;
    }
    const fresh = left.filter((pid) => !termed.has(pid));
    signalAll(fresh, "SIGTERM");
    for (const pid of fresh) {
      termed.add(pid);
    }
    await Bun.sleep(SWEEP_LOOK_MS);
  }
  return [];
};

const [, , verb, dirArg, numberArg] = process.argv;
if (!(verb && dirArg)) {
  console.error(
    "usage: scratch-machine.ts seed|run|append <dir> <number> | end <stack dir>"
  );
  process.exit(2);
}
const dir = resolve(dirArg);
const home = join(dir, "home");
const cwd = join(dir, "project");
/** Claude Code's folder for a project: its path with every separator a dash. */
const transcript = join(
  home,
  CLAUDE_DIR_NAME,
  "projects",
  cwd.replaceAll(/[^A-Za-z0-9]/gu, "-"),
  `${SESSION}.jsonl`
);

let seed = 7;
const pick = (): string => {
  seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
  return WORDS[seed % WORDS.length];
};
const sentence = (count: number): string => {
  const words = Array.from({ length: count }, pick).join(" ");
  return `${words[0].toUpperCase()}${words.slice(1)}.`;
};

/** `count` turns, each a prompt, an answer with a tool call, its result and a closing answer, chained from `parent`. */
function turns(
  from: number,
  count: number,
  parent: string | null,
  start: Date
): string[] {
  const lines: string[] = [];
  let last = parent;
  let at = start.getTime();
  const record = (type: "user" | "assistant", message: unknown): void => {
    at += 700;
    const uuid = randomUUID();
    lines.push(
      JSON.stringify({
        parentUuid: last,
        isSidechain: false,
        userType: "external",
        cwd,
        sessionId: SESSION,
        version: "2.1.0",
        gitBranch: "main",
        type,
        message,
        uuid,
        timestamp: new Date(at).toISOString(),
      })
    );
    last = uuid;
  };
  for (let turn = from; turn < from + count; turn += 1) {
    record("user", { role: "user", content: `Turn ${turn}: ${sentence(12)}` });
    const tool = `toolu_${randomUUID().replaceAll("-", "").slice(0, 20)}`;
    record("assistant", {
      id: `msg_${randomUUID().replaceAll("-", "").slice(0, 20)}`,
      type: "message",
      role: "assistant",
      model: "claude-opus-5-5",
      content: [
        { type: "text", text: `Answer ${turn}. ${sentence(24)}` },
        {
          type: "tool_use",
          id: tool,
          name: "Bash",
          input: { command: `ls /tmp/${turn}`, description: "List files" },
        },
      ],
      stop_reason: "tool_use",
      usage: { input_tokens: 10, output_tokens: 50 },
    });
    record("user", {
      role: "user",
      content: [
        {
          type: "tool_result",
          tool_use_id: tool,
          content: `${sentence(6)}\n${sentence(6)}`,
        },
      ],
    });
    record("assistant", {
      id: `msg_${randomUUID().replaceAll("-", "").slice(0, 20)}`,
      type: "message",
      role: "assistant",
      model: "claude-opus-5-5",
      content: [{ type: "text", text: `${sentence(30)}\n\n${sentence(18)}` }],
      stop_reason: "end_turn",
      usage: { input_tokens: 10, output_tokens: 80 },
    });
  }
  return lines;
}

switch (verb) {
  case "seed": {
    mkdirSync(join(transcript, ".."), { recursive: true });
    mkdirSync(cwd, { recursive: true });
    const lines = turns(
      0,
      Number(numberArg) || 120,
      null,
      new Date(Date.now() - 3_600_000)
    );
    writeFileSync(transcript, `${lines.join("\n")}\n`);
    console.log(`${MACHINE} ${SESSION} ${cwd}`);
    break;
  }
  case "append": {
    const held = readFileSync(transcript, "utf8").trimEnd().split("\n");
    const last = JSON.parse(held.at(-1) ?? "{}") as { uuid?: string };
    const from = held.filter((line) =>
      line.includes('"content":"Turn ')
    ).length;
    appendFileSync(
      transcript,
      `${turns(from, Number(numberArg) || 1, last.uuid ?? null, new Date()).join("\n")}\n`
    );
    break;
  }
  case "run": {
    // macOS keeps every agent's sockets in one root per user, whatever HOME
    // says (core paths/roots.ts `darwinSocketRoot`), and an agent starting
    // removes and binds its git door there (agent hub-git.ts): beside a
    // machine's own agent, this one took that agent's
    // `cawco git-credential` socket from it (2026-12-15). Linux keeps them
    // under XDG_RUNTIME_DIR, which the agent gets below as a dir of this
    // machine's own.
    const shared = `/private/tmp/cawco-${process.getuid?.()}/git-credential.sock`;
    // A socket file an agent left when it stopped answers nobody: only one
    // something answers on is a running agent's (2026-12-16, a stale file
    // after `launchctl bootout` refused the scratch machine).
    if (
      process.platform === "darwin" &&
      existsSync(shared) &&
      (await answers(shared))
    ) {
      console.error(
        `scratch-machine.ts: a machine's own agent runs here (${shared}): on macOS the scratch agent would take its sockets. Run it where no agent runs.`
      );
      process.exit(1);
    }
    const hubPort = Number(numberArg);
    // The browsers' range, moved past the stack's own ports (see the usage above).
    const browsersFrom = hubPort + 299;
    if (browsersFrom + BROWSER_PORTS.last - BROWSER_PORTS.first > 65_535) {
      console.error(
        `scratch-machine.ts: the browsers' ports would start at ${browsersFrom} and run past 65535; start the stack on a lower port.`
      );
      process.exit(1);
    }
    const repo = resolve(import.meta.dir, "..");
    // An empty environment, as the stack's processes start from: the
    // person's own (their hub, their credentials, their config dirs) would
    // point this agent at their real fleet.
    mkdirSync(join(dir, "tmp"), { recursive: true });
    // Its own runtime dir: without one a workspace's boundary, and so a
    // served preview, is refused ("the agent has no XDG_RUNTIME_DIR"), and
    // the machine's own (/run/user/<uid>) holds that agent's sockets. Mode
    // 0700, as the XDG spec asks; fresh each run, so no socket of an
    // earlier one is met. Keep <dir> short: a socket under it holds at most
    // 107 bytes (core paths/workspace.ts `socketPathProblem`).
    const runtime = join(dir, "run");
    rmSync(runtime, { recursive: true, force: true });
    mkdirSync(runtime, { recursive: true });
    chmodSync(runtime, 0o700);
    const reapBeside = takeOrphans();
    const agent = spawn(
      process.execPath,
      [
        "--preload",
        join(repo, "scripts", "scratch-machine-ports.ts"),
        "src/cli.ts",
      ],
      {
        cwd: join(repo, "packages", "agent"),
        stdio: "inherit",
        env: {
          PATH: process.env.PATH,
          HOME: home,
          TMPDIR: join(dir, "tmp"),
          XDG_CONFIG_HOME: join(home, ".config"),
          XDG_DATA_HOME: join(home, ".local", "share"),
          XDG_RUNTIME_DIR: runtime,
          LANG: process.env.LANG ?? "en_US.UTF-8",
          CAWCO_MACHINE_ID: MACHINE,
          CAWCO_HUB_URL: `ws://127.0.0.1:${hubPort}/ws`,
          CAWCO_HUB_PORT: String(hubPort),
          CAWCO_MCP_PORT: String(hubPort + 3),
          SCRATCH_BROWSER_PORTS_FROM: String(browsersFrom),
          CAWCO_NO_MDNS: "1",
          // The PATH finds this computer's own Claude Code, OpenCode and
          // the rest, and the hub keeps a joined machine's tools current:
          // it ran `claude update` here (2026-12-16). This machine's agent
          // installs and updates none of them, and a Claude Code it starts
          // does not update itself.
          CAWCO_KEEP_TOOLS: "1",
          DISABLE_UPDATES: "1",
          BUN_CONFIG_MAX_HTTP_REQUESTS: "65535",
          // Run inside a session's boundary, the one way out is its proxy
          // and the one bun store it can write is the one named: without
          // them a workspace's install fails ("DNSResolveFailed downloading
          // tarball"). Outside one none is set, and none is passed.
          ...Object.fromEntries(
            WAY_OUT.flatMap((name) => {
              const value = process.env[name];
              return value ? [[name, value]] : [];
            })
          ),
          ...(process.env[MARK] ? { [MARK]: process.env[MARK] } : {}),
        },
      }
    );
    reapBeside(agent.pid);
    // One stop, whichever comes first: a signal to this process, or the
    // agent ending on its own (its sessiond and views would outlive it).
    let stopping: Promise<never> | undefined;
    const stop = (code: number): Promise<never> => {
      stopping ??= (async () => {
        const left = await sweep(descendants);
        if (left.length > 0) {
          console.error(
            `scratch-machine.ts: still running after a KILL: ${left.join(" ")}`
          );
        }
        rmSync(runtime, { recursive: true, force: true });
        process.exit(left.length > 0 ? 1 : code);
      })();
      return stopping;
    };
    process.on("SIGTERM", () => stop(0));
    process.on("SIGINT", () => stop(0));
    agent.on("exit", (code) => stop(code ?? 0));
    break;
  }
  case "end": {
    const left = await sweep(() => marked(dir));
    if (left.length > 0) {
      console.error(
        `scratch-machine.ts: still running after a KILL: ${left.join(" ")}`
      );
      process.exit(1);
    }
    break;
  }
  default:
    console.error(`scratch-machine.ts: no verb ${verb}`);
    process.exit(2);
}
