/**
 * The fleet's MCP servers of a session whose harness fixes them as it
 * starts: Antigravity takes them in `session/new`, Codex in its thread's
 * config, and neither takes one later. Claude Code, pi and OpenCode take a
 * server in place instead.
 *
 * What such a session is started with is what every harness loads
 * (fleet-mcp-set.ts `loadedMcpAt`), so a server that waits on the person's
 * sign-in is none of it. When the fleet's servers change, a sign-in among
 * them, the session is started again on its conversation at its next rest
 * (core harness.ts `GATEWAY_RELAUNCH`) and has them from then on, and it
 * answers the hub that they come later (core `FleetMcpTaken.later`).
 *
 * The servers a process was started with are named in its own environment
 * ({@link CAWCO_ENV.startedMcp}), where an agent that takes it back reads
 * them.
 */
import { CAWCO_ENV } from "@cawco/core/cawco-env";
import { inStartingSet } from "@cawco/core/delegate-types";
import type { FleetMcpConfig } from "@cawco/core/fleet";
import type { SpawnPayload } from "@cawco/core/protocol";
import type {
  FleetMcpChange,
  FleetMcpTakeAnswer,
  FleetMcpTaken,
} from "@cawco/core/session/controls";
import { MCP_SERVER_NAME } from "./delegation";
import { loadedMcpAt } from "./fleet-mcp-set";
import { startedWith } from "./harnesses/command-env";
import { configMark } from "./mcp-gate";

/** Fleet servers by the name sessions see, each as this machine launches it. */
type Servers = Record<string, FleetMcpConfig>;

/** Servers by name, each by the mark of its config (mcp-gate.ts `configMark`): what a process was started with. */
type Marks = ReadonlyMap<string, string>;

/**
 * The fleet's servers session `spec` in `cwd` is started with: what the
 * folder loads, held to the session's starting set. None for a fenced
 * session, which takes CawCo's server alone. A remote SSE server is left
 * out, said on the machine's log: neither harness takes that transport.
 */
export const startedMcpAt = async (
  spec: Pick<SpawnPayload, "fence" | "instanceId" | "startingSet">,
  cwd: string
): Promise<Servers> => {
  if (spec.fence) {
    return {};
  }
  const loaded = inStartingSet(await loadedMcpAt(cwd), spec.startingSet);
  return Object.fromEntries(
    Object.entries(loaded).filter(([name, config]) => {
      if (config.type === "sse") {
        console.warn(
          `[fleet] ${spec.instanceId}: ${name} not loaded: its harness takes no SSE server; give the row a streamable HTTP URL.`
        );
        return false;
      }
      return name !== MCP_SERVER_NAME;
    })
  );
};

const marksOf = (servers: Servers): Marks =>
  new Map(
    Object.entries(servers).map(([name, config]) => [name, configMark(config)])
  );

/**
 * The variable that names `servers` in the environment of the process started
 * with them. `needs` is what the process needs of its agent that 0.1.22 and
 * earlier don't give it, named as CawCo's own server, which is none of the
 * fleet's ({@link startedMcpAt}). An agent of theirs that takes the process
 * back, as an update is undone, reads a server the fleet doesn't have, and
 * so starts the session again at rest, on a process of its own.
 */
export const startedMcpEnv = (
  servers: Servers,
  needs?: string
): Record<string, string> => ({
  [CAWCO_ENV.startedMcp]: [
    ...marksOf(servers),
    ...(needs ? [[MCP_SERVER_NAME, needs]] : []),
  ]
    .map(([name, mark]) => `${name}=${mark}`)
    .join(","),
});

/** The servers process `pid` was started with; none for a process of a build before its launch named them. */
const startedMcpOf = async (pid: number): Promise<Marks | undefined> => {
  const named = (await startedWith(pid))(CAWCO_ENV.startedMcp);
  return named === undefined
    ? undefined
    : new Map(
        named
          .split(",")
          .filter(Boolean)
          .map((entry): [string, string] => {
            const [name = "", mark = ""] = entry.split("=");
            return [name, mark];
          })
          .filter(([name]) => name !== MCP_SERVER_NAME)
      );
};

/** What a session started with its servers holds of the fleet's, and whether it is to be started again for the rest. */
export class StartedMcp {
  readonly #held: Marks | undefined;
  /** The servers a start of the session now would take. */
  readonly #wanted: () => Promise<Servers>;
  #stale = false;

  private constructor(wanted: () => Promise<Servers>, held: Marks | undefined) {
    this.#wanted = wanted;
    this.#held = held;
  }

  /** Of a session started now with `servers`. */
  static started(wanted: () => Promise<Servers>, servers: Servers): StartedMcp {
    return new StartedMcp(wanted, marksOf(servers));
  }

  /**
   * Of a session taken back, whose process is `pid`: stale at once when the
   * fleet's servers changed while no agent was there to hear it, or when its
   * process names none, a build's before launches named them: a Codex session
   * of one has no fleet server at all.
   */
  static async takenBack(
    wanted: () => Promise<Servers>,
    pid: number
  ): Promise<StartedMcp> {
    const mcp = new StartedMcp(wanted, await startedMcpOf(pid));
    await mcp.#read();
    return mcp;
  }

  /** Whether the fleet's servers are others than the session was started with: it is started again at its next rest. */
  get stale(): boolean {
    return this.#stale;
  }

  async #read(): Promise<Marks> {
    const wanted = marksOf(await this.#wanted());
    const held = this.#held;
    this.#stale =
      !held ||
      held.size !== wanted.size ||
      [...wanted].some(([name, mark]) => held.get(name) !== mark);
    return wanted;
  }

  /** What `changes` come to in the session: held already, there once it is started again, or none of its servers. */
  async take(changes: readonly FleetMcpChange[]): Promise<FleetMcpTakeAnswer> {
    const wanted = await this.#read();
    const servers = changes.map(({ name, kind }): FleetMcpTaken => {
      const now = wanted.get(name);
      const had = this.#held?.get(name);
      if (now === undefined) {
        return {
          name,
          kind,
          holds: false,
          status:
            had === undefined ? "not loaded here" : "gone at its next start",
        };
      }
      return now === had
        ? { name, kind, holds: true, status: "loaded" }
        : {
            name,
            kind,
            holds: false,
            later: true,
            status: "loaded at its next start",
          };
    });
    return { servers };
  }

  /** What the session holds of the servers `names`, as a take of each answers. */
  heal(names: readonly string[]): Promise<FleetMcpTakeAnswer> {
    return this.take(names.map((name) => ({ name, kind: "signed-in" })));
  }
}

/** One take, as the machine's log says it. */
export const takeLine = ({ servers }: FleetMcpTakeAnswer): string =>
  servers
    .map(({ name, kind, status }) => `${name} ${kind}: ${status}`)
    .join("; ");
