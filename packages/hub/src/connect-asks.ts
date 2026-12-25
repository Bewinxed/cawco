/**
 * `connect_ask`: a session asks the person to sign the hub in to one of the
 * fleet's MCP servers that signs in with OAuth (Configure › MCP, hub
 * fleet-mcp.ts), so its tools reach the session. The ask is a row of the
 * hub's asks (asks.ts, kind `connect`), carrying the server, the reason,
 * the provider's page and the access it signs in with
 * ({@link ConnectAskFrame}): a card in the session's transcript at the
 * call, in Needs you and on the phone. The call answers as it asks, and the
 * ask's answer reaches the session as a message that wakes it, as every
 * ask's does; it stays through the session's process ending and a restart
 * of the hub.
 *
 * Connect is the hub's own sign-in for that server (`POST
 * /api/fleet/mcp/:name/sign-in`, with the ask's access): the hub keeps the
 * credential, sealed, and every session with the server gets its tools.
 * The sign-in landing, from the card or the MCP page
 * ({@link ConnectAsks.signedIn}), takes the card down; the session is told
 * once it has taken the sign-in ({@link ConnectAsks.taking}: its machine's
 * fleet sync wrote it, and its harness redialled the server), with as whom
 * and with what access when the server's tools are in its tool list, and
 * with its harness's words when they are not. So "connected" is said only
 * of a server the session holds. A sign-in no such take answered is looked
 * at again as its machine's next fleet report or register comes
 * ({@link ConnectAsks.look}), the one after a hub restart included: a
 * session with a process is asked what it holds
 * ({@link ConnectAsksDeps.heal}), and one with none is woken by the word
 * that the hub is signed in, which claims no more than that. Not now
 * answers the ask as declined (asks.ts `answer`).
 *
 * A server the hub is signed in to already raises no card: the session is
 * asked whether it holds the server's tools, taking it again where it holds
 * it broken, and the call answers what it said. That is its machine's
 * answer, never a wait on the person. A session has one connect ask at a
 * time.
 *
 * A session whose denied tools cover every tool of the server (its
 * delegate type's, or the fleet baseline's) is refused at once, before any
 * card, in words that say which: a sign-in would bring it nothing.
 */

import type {
  ConnectAccess,
  ConnectAccessSet,
  ConnectAskFrame,
} from "@cawco/core/act-asks";
import type { AskRecord } from "@cawco/core/asks";
import { mcpServerDeniedBy } from "@cawco/core/delegate-types";
import { detach } from "@cawco/core/detach";
import type { InstanceRow } from "@cawco/core/protocol";
import type {
  FleetMcpChange,
  FleetMcpTaken,
} from "@cawco/core/session/controls";
import { askWords } from "@cawco/core/words/asks";
import { connectAnsweredWords } from "@cawco/core/words/connect-lines";
import { z } from "zod";
import type { Asks } from "./asks";
import type { AskFacts } from "./fleet-mcp";
import { defineTool, sentence } from "./mcp-tool";
import { allows } from "./roles";

/** The session tools connect asks give, by name: what a call is routed by (delegation-mcp.ts). */
export const CONNECT_TOOLS: ReadonlySet<string> = new Set(["connect_ask"]);

const DESCRIPTION =
  "Asks the person to sign in to one of the fleet's MCP servers, so its tools reach this session without any credential reaching you; the answer arrives later as a message while you carry on. " +
  "Use it when you need a server's tools and they are missing or refused for want of a sign-in.";

/** What a session is denied, by where each denial comes from. */
export interface SessionDenials {
  /** The fleet baseline, which every session is denied. */
  readonly fleet: readonly string[];
  /** Its delegate type's own, when it was started as one. */
  readonly type?: { name: string; denyTools: readonly string[] };
}

/** What a session's take of fleet MCP changes came to: its harness's answer, or none in time. */
export type FleetMcpTook =
  { kind: "taken"; servers: readonly FleetMcpTaken[] } | { kind: "unanswered" };

/** How connect asks reach the rest of the hub. */
export interface ConnectAsksDeps {
  /** The hub's asks (asks.ts), which keep each one and tell its answer. */
  readonly asks: Pick<Asks, "act" | "acted" | "outcome" | "standing">;
  /** What `actor`'s session is denied, as its spawn resolved it. */
  readonly denials: (actor: InstanceRow) => SessionDenials;
  /** What an ask for the server says (fleet-mcp.ts `askFacts`); throws the sentence the agent reads. */
  readonly facts: (server: string) => AskFacts;
  /**
   * Asks `actor`'s session whether it holds `server`'s tools, taking the
   * server again where it holds it broken (core `CONTROL_MCP_FLEET_HEAL`,
   * named): its harness's answer, or none in time. Never rejects.
   */
  readonly heal: (actor: InstanceRow, server: string) => Promise<FleetMcpTook>;
  /** The session `instanceId`, as the hub holds it now. */
  readonly instance: (instanceId: string) => InstanceRow | undefined;
  /** The fleet's MCP servers that sign in with OAuth and reach `actor`'s sessions, by name. */
  readonly servers: (actor: InstanceRow) => string[];
  /** Whether the hub is signed in to `server` now. */
  readonly signedIn: (server: string) => boolean;
  /**
   * Whether `machineId` is here, with nothing of `server` still on its way
   * to it: a change that is lands with its fleet sync, whose take answers.
   */
  readonly synced: (machineId: string, server: string) => boolean;
  /** Whether `server` is on and the hub holds no sign-in for it: its tools reach no session until the person signs in. */
  readonly waits: (server: string) => boolean;
  /** Whether the session has no process, and a message starts one (server.ts `wakesForSend`). */
  readonly wakes: (instanceId: string) => boolean;
}

/**
 * The access an ask signs in with: a reconnect's held one; else the one the
 * agent named, when the server offers it; else the server's one, or
 * read-only of two (the least that lets an agent work, CawCo's own call);
 * null when the server names no scopes.
 */
const accessOf = (
  offers: readonly ConnectAccessSet[],
  named: ConnectAccess | undefined,
  held: ConnectAccess | null
): ConnectAccess | null => {
  if (held) {
    return held;
  }
  const offered = (access: ConnectAccess | undefined) =>
    offers.find((offer) => offer.access === access)?.access;
  return offered(named) ?? offered("read") ?? offers[0]?.access ?? null;
};

/** The server `asked` names among `servers`, matched without regard to case; throws the sentence the agent reads. */
const serverNamed = (asked: string, servers: readonly string[]): string => {
  const found = servers.find(
    (one) => one.toLowerCase() === asked.trim().toLowerCase()
  );
  if (found) {
    return found;
  }
  throw new Error(
    servers.length === 0
      ? "No MCP server of the fleet's that signs in with OAuth reaches this session. The person adds one on the MCP page first."
      : `No MCP server named ${asked} signs in with OAuth here. The ones that do: ${servers.join(", ")}.`
  );
};

/** Whether `denials` cover every tool of `server`: a sign-in would bring the session nothing. */
const allDenied = (server: string, denials: SessionDenials): boolean =>
  mcpServerDeniedBy(
    [...denials.fleet, ...(denials.type?.denyTools ?? [])],
    server
  ) !== undefined;

/** Throws the sentence the agent reads when `denials` cover every tool of `server`. */
const refuseDenied = (server: string, denials: SessionDenials): void => {
  if (mcpServerDeniedBy(denials.fleet, server)) {
    throw new Error(askWords.connectDeniedByFleet(server));
  }
  if (denials.type && mcpServerDeniedBy(denials.type.denyTools, server)) {
    throw new Error(askWords.connectDeniedByType(server, denials.type.name));
  }
};

/**
 * What a session's take of a signed-in server came to, in words: connected
 * when the server's tools are in its tool list (`said`), else its
 * harness's words, or that its machine did not say (`failed`); `later`
 * when the session is started again at its next rest to hold them.
 */
const tookWords = (
  server: string,
  took: FleetMcpTook,
  facts: ConnectAsksDeps["facts"]
): { said: string } | { failed: string } | "later" => {
  const taken =
    took.kind === "taken"
      ? took.servers.find((one) => one.name === server)
      : undefined;
  if (!taken) {
    return { failed: askWords.connectTakeUnanswered(server) };
  }
  if (taken.later) {
    return "later";
  }
  if (!taken.holds) {
    const said = `${taken.status}${taken.error ? `, ${taken.error}` : ""}`;
    return { failed: askWords.connectNotTaken(server, said) };
  }
  const { as, held } = facts(server);
  return {
    said: connectAnsweredWords({
      outcome: "connected",
      server,
      as,
      access: held,
    }),
  };
};

/** The connect asks of `asks`, each with the server it names. */
const connects = (
  asks: readonly AskRecord[]
): { ask: AskRecord; server: string }[] =>
  asks.flatMap((ask) =>
    ask.asked.kind === "connect"
      ? [{ ask, server: ask.asked.connect.server }]
      : []
  );

export const createConnectAsks = (deps: ConnectAsksDeps) => {
  /** The signed-in asks whose session is being asked what it holds now, by request id: one question each. */
  const asking = new Set<string>();

  /**
   * Ask `id`'s session answered `took`: it is told what that comes to. One
   * that holds the server only once it is started again is told then
   * ({@link launched}).
   */
  const answerFromTake = (
    id: string,
    server: string,
    took: FleetMcpTook
  ): void => {
    asking.delete(id);
    const told = tookWords(server, took, deps.facts);
    if (told !== "later") {
      deps.asks.outcome(id, told);
    }
  };

  /**
   * A signed-in ask nothing is answering yet, answered from its session as
   * it stands: asked what it holds, or, with no process, told that the hub
   * is signed in, which starts one. Nothing while its machine is away or
   * has yet to take the sign-in: its next sync or register looks again.
   */
  const lookOne = (ask: AskRecord, server: string): void => {
    const row = deps.instance(ask.instanceId);
    if (!row || asking.has(ask.id) || !deps.synced(row.machineId, server)) {
      return;
    }
    if (deps.wakes(row.id)) {
      deps.asks.outcome(ask.id, { failed: askWords.connectAsleep(server) });
      return;
    }
    asking.add(ask.id);
    detach(
      deps.heal(row, server).then((took) => {
        answerFromTake(ask.id, server, took);
      }),
      `connect ask ${ask.id}`
    );
  };

  /** The asks signed in for whose session is yet to answer. */
  const signedInAsks = () =>
    connects(deps.asks.standing("connect")).filter(
      ({ ask }) => ask.state === "answered"
    );

  const asks = {
    /** Puts `actor`'s connect ask to the person, or, for a server signed in to already, asks its session what it holds: the words the call answers. */
    async ask(
      actor: InstanceRow,
      input: { access?: ConnectAccess; reason: string; server: string },
      toolUseId?: string
    ): Promise<string> {
      const server = serverNamed(input.server, deps.servers(actor));
      refuseDenied(server, deps.denials(actor));
      const facts = deps.facts(server);
      if (facts.signedIn) {
        console.log(
          `[connect] ${actor.id} asks for ${server}, signed in already: its session says whether it holds it`
        );
        const took = await deps.heal(actor, server);
        const told = tookWords(server, took, deps.facts);
        if (told === "later") {
          return askWords.connectAtNextStart(server);
        }
        if ("failed" in told) {
          throw new Error(told.failed);
        }
        return told.said;
      }
      const connect: ConnectAskFrame = {
        access: accessOf(
          facts.offers,
          input.access,
          facts.ended ? facts.held : null
        ),
        again: facts.ended,
        reason: input.reason,
        server,
        url: facts.url,
      };
      return deps.asks.act(actor, { kind: "connect", connect }, toolUseId);
    },

    /**
     * The hub signed in to `server`: every card asking for it comes down.
     * Each session is told once it has taken the sign-in ({@link taking}):
     * its tools are not the hub's to answer for.
     */
    signedIn(server: string): void {
      for (const one of connects(deps.asks.standing("connect"))) {
        if (one.server === server && deps.asks.acted(one.ask.id)) {
          lookOne(one.ask, server);
        }
      }
    },

    /**
     * `instanceId`'s session is sent `changes` to take (hub fleet-sources.ts
     * `sendMcpChanges`, after its machine's fleet sync wrote them): the
     * answer to each of its asks whose sign-in landed before, on a server
     * the changes name, is what that take comes to. Called as the take is
     * sent, so a take sent before the sign-in answers nothing.
     */
    taking(
      instanceId: string,
      changes: readonly FleetMcpChange[]
    ): ((took: FleetMcpTook) => void) | undefined {
      const named = new Set(changes.map(({ name }) => name));
      const mine = signedInAsks().filter(
        ({ ask, server }) =>
          ask.instanceId === instanceId &&
          named.has(server) &&
          !asking.has(ask.id)
      );
      if (mine.length === 0) {
        return;
      }
      for (const { ask } of mine) {
        asking.add(ask.id);
      }
      return (took) => {
        for (const { ask, server } of mine) {
          answerFromTake(ask.id, server, took);
        }
      };
    },

    /**
     * `machineId` reported its fleet, or answered its register's welcome:
     * each ask signed in for there that no take is answering is answered
     * from its session as it stands ({@link lookOne}).
     */
    look(machineId: string): void {
      for (const { ask, server } of signedInAsks()) {
        if (deps.instance(ask.instanceId)?.machineId === machineId) {
          lookOne(ask, server);
        }
      }
    },

    /**
     * `instanceId`'s session is up: each of its asks signed in for that no
     * take is answering is answered from it as it stands, which is how one
     * whose harness takes a server only as a session starts hears of it.
     */
    launched(instanceId: string): void {
      for (const { ask, server } of signedInAsks()) {
        if (ask.instanceId === instanceId) {
          lookOne(ask, server);
        }
      }
    },

    /** As the hub comes back: an open ask whose server it signed in to as it went is answered by that sign-in. */
    boot(): void {
      const servers = connects(deps.asks.standing("connect")).map(
        ({ server }) => server
      );
      for (const server of new Set(servers)) {
        if (deps.signedIn(server)) {
          asks.signedIn(server);
        }
      }
    },

    /**
     * The servers a sign-in would bring `actor`'s session, by name, where it
     * can ask for one: said in what it launches with (launches.ts
     * `launchInstructions`), since no session loads a server that waits on
     * one (agent fleet-mcp-set.ts `loadedMcpAt`) and nothing else says they
     * are there.
     */
    waiting(actor: InstanceRow): string[] {
      if (!allows(actor, "connect_ask")) {
        return [];
      }
      const denials = deps.denials(actor);
      return deps
        .servers(actor)
        .filter((server) => deps.waits(server) && !allDenied(server, denials));
    },

    /** `connect_ask`, bound to the calling session (none for a listing). */
    tools(actor: InstanceRow | undefined, toolUseId?: string) {
      return [
        CONNECT_ASK_DEFINITION.run((input) =>
          actor
            ? asks.ask(actor, input, toolUseId)
            : Promise.reject(new Error("Discovery cannot execute tools"))
        ),
      ];
    },
  };
  return asks;
};

export type ConnectAsks = ReturnType<typeof createConnectAsks>;

const CONNECT_ASK_DEFINITION = defineTool(
  "connect_ask",
  DESCRIPTION,
  {
    server: z
      .string()
      .trim()
      .min(1)
      .describe("The server's name as the MCP page lists it."),
    reason: z
      .string()
      .trim()
      .min(1)
      .describe(
        'One sentence they read: what you need it for, e.g. "Import the Settings page design from Figma."'
      ),
    access: z
      .enum(["read", "write"])
      .optional()
      .describe(
        "What you need to do there: read (look only) or write (change things too). Ask for read unless the work changes something there."
      ),
  },
  sentence
);

/** The tools as a listing reads them, before any session's handlers are bound. */
export const CONNECT_DEFINITIONS = [CONNECT_ASK_DEFINITION.listed()];
