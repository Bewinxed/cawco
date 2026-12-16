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
 *     runs beside a machine's own agent and beside another stack.
 *   bun scripts/scratch-machine.ts append <dir> <turns>
 *     Adds turns to the conversation, stamped now: what it says while a page
 *     is away. The agent streams them to the hub as it would a live session.
 */
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { connect } from "node:net";
import { join, resolve } from "node:path";
import { BROWSER_PORTS } from "../packages/core/src/browser";
import { CLAUDE_DIR_NAME } from "../packages/core/src/claude-dirs";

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

const [, , verb, dirArg, numberArg] = process.argv;
if (!(verb && dirArg)) {
  console.error("usage: scratch-machine.ts seed|run|append <dir> <number>");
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
    // under XDG_RUNTIME_DIR, which the empty environment below leaves
    // unset, so they go in this machine's own home.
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
        },
      }
    );
    const stop = (): void => {
      agent.kill("SIGTERM");
    };
    process.on("SIGTERM", stop);
    process.on("SIGINT", stop);
    agent.on("exit", (code) => process.exit(code ?? 0));
    break;
  }
  default:
    console.error(`scratch-machine.ts: no verb ${verb}`);
    process.exit(2);
}
