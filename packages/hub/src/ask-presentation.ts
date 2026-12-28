/**
 * The hub's half of what a permission prompt says (core
 * permission-presentation.ts): the facts only the hub holds — which session
 * asked and what it is called, the fleet's memory as it stands, which named
 * settings already exist — handed to the one reading every surface renders.
 * Stamped onto the ask's payload as it parks (pending.ts `presentWith`), so a
 * memory write's diff is the change from what the fleet held at that moment.
 */

import { cawcoToolOf } from "@cawco/core/cawco-tools";
import { maskMcpConfig, openUrl } from "@cawco/core/fleet-secrets";
import type {
  ArrivingAsk,
  ParkedAsk,
  PermissionRequestFrame,
} from "@cawco/core/frames";
import {
  type AdminGroup,
  presentPermission,
  redact,
  type SetOwner,
  type SetStanding,
} from "@cawco/core/permission-presentation";

import { questionsOf } from "@cawco/core/question";
import type { PermissionResult } from "@cawco/core/session-messages";
import { shortId } from "@cawco/core/short-id";
import { subagentAsker } from "@cawco/core/words/permission-lines";
import type { DbShape } from "./db";
import type { DelegateTypesShape } from "./db/delegate-types";
import { boardTitle } from "./labels";

/** Whether a parked ask is a permission, not a question. */
const isPermission = (payload: PermissionRequestFrame): boolean =>
  !questionsOf(payload.toolName, payload.input);

const MCP_SERVERS_WRITE = "admin_mcp_servers_write";

/** A connector write's `config.url` with its secret parts cut, as every read says it. */
const withOpenUrl = (
  input: Record<string, unknown>
): Record<string, unknown> => {
  const { config } = input;
  if (
    typeof config !== "object" ||
    config === null ||
    !("url" in config) ||
    typeof config.url !== "string"
  ) {
    return input;
  }
  return { ...input, config: { ...config, url: openUrl(config.url) } };
};

/**
 * A parked ask as it leaves the hub for a client, an app or a parent session
 * (a dashboard and app broadcast, `GET /api/pending`, an ask escalated to
 * the person, an ask handed to its delegate's parent): its tool input with
 * every secret hidden by field, as the card shows it. Each value under a
 * field core `redact` reads as secret is `(hidden)` (an `env` or `headers`
 * map by its keys), and a connector write's `config.url` is cut to its open
 * part. A question is left whole: its answer is written into its input.
 *
 * The ledger keeps the original, and {@link answeredWithOriginal} puts it
 * back on the way in, so an Approve runs the call as it was asked. Each of
 * those senders takes only this type; a machine's send alone takes the ask
 * itself (wire-socket.ts `sendToClient`, `sendToMachine`). TypeScript reads
 * a class with a `#` field by name, and its constructor is private, so
 * {@link AskCard.of} is the one place a card is made.
 */
export class AskCard {
  readonly #ask: ParkedAsk;

  private constructor(ask: ParkedAsk) {
    this.#ask = ask;
  }

  /** The card of a parked ask, its input hidden by field. */
  static of(ask: ParkedAsk): AskCard {
    const { payload } = ask;
    if (!isPermission(payload)) {
      return new AskCard(ask);
    }
    const input = Object.fromEntries(
      Object.entries(payload.input).map(([key, value]) => [
        key,
        redact(key, value),
      ])
    );
    return new AskCard({
      ...ask,
      payload: {
        ...payload,
        input:
          (cawcoToolOf(payload.toolName) ?? payload.toolName) ===
          MCP_SERVERS_WRITE
            ? withOpenUrl(input)
            : input,
      },
    });
  }

  /** The ask as its card shows it: what goes on the wire. */
  get ask(): ParkedAsk {
    return this.#ask;
  }
}

/**
 * An answer to a parked permission, carrying the call's own input: clients
 * only ever held its card ({@link AskCard}), so the input they
 * echo back is replaced by the ledger's.
 */
export const answeredWithOriginal = (
  parked: ParkedAsk,
  result: PermissionResult
): PermissionResult =>
  isPermission(parked.payload) && result.behavior === "allow"
    ? { ...result, updatedInput: parked.payload.input }
    : result;

export const createAskPresenter = (
  db: DbShape,
  delegateTypes: DelegateTypesShape,
  /**
   * A starting set as it stands and its sessions' calls, for an asker in
   * `projectId` (unused-trim.ts `standing`): what a trim is drawn against.
   */
  standing: (
    owner: SetOwner,
    projectId: string | null
  ) => SetStanding | undefined,
  /** Whether a connection's tool, by the name a session calls it, says it may destroy something (connections.ts `sessionToolDestroys`). */
  destroys: (tool: string) => boolean
) => {
  /**
   * The session that asked, as the board names it (a project's conversation is Caw;
   * any other its given title, else the title its first message gave it,
   * else its folder), and its project by name.
   */
  const askerOf = (
    instanceId: string | undefined,
    payload: { proposer?: unknown; subagent?: string }
  ): { asker: string; project?: string } => {
    // A delegate type proposal (type-proposals.ts) is no session's: it
    // names who proposed it and its project ("Caw · cawco").
    if (typeof payload.proposer === "string") {
      return { asker: payload.proposer };
    }
    const [row] = instanceId ? db.getInstancesByIds([instanceId]) : [];
    if (row) {
      const session = sessionAsker(row);
      return payload.subagent
        ? { ...session, asker: subagentAsker(payload.subagent, session.asker) }
        : session;
    }
    return { asker: instanceId ? shortId(instanceId) : "A session" };
  };

  /** A session as an ask names it: as the board does, with its project. */
  const sessionAsker = (
    row: ReturnType<DbShape["getInstancesByIds"]>[number]
  ): { asker: string; project?: string } => {
    const project = row.projectId ? db.project(row.projectId)?.name : undefined;
    return {
      asker: boardTitle(row),
      ...(project ? { project } : {}),
    };
  };

  /** A setting as the fleet keeps it, under the names the write's input uses: what its before → after is read against. */
  const current = (
    group: AdminGroup,
    key: string
  ): Record<string, unknown> | undefined => {
    switch (group) {
      case "mcp_servers": {
        const row = db.getMcpServer(key);
        return (
          row && {
            // As a read says it: a held secret is never in a card.
            config: maskMcpConfig(row.config),
            enabled: row.enabled,
            projectId: row.projectId,
          }
        );
      }
      case "delegate_types": {
        const type = delegateTypes.get(key);
        return type && { ...type };
      }
      case "hooks": {
        const hook = db.getFleetHook(key);
        return hook && { ...hook };
      }
      case "rules": {
        const rule = db.getRule(key);
        return rule && { ...rule };
      }
      case "skills": {
        const skill = db.listSkills().find((one) => one.name === key);
        return (
          skill && {
            source: skill.source,
            enabled: skill.enabled,
            projectId: skill.projectId ?? null,
          }
        );
      }
      case "plugins": {
        const plugin = db.listPlugins().find((one) => one.id === key);
        return (
          plugin && {
            enabled: plugin.enabled,
            projectId: plugin.projectId ?? null,
          }
        );
      }
      case "connections": {
        // Never its key: the sealed secret stays out of every card.
        const row = db.connections.byName(key);
        return (
          row && {
            service: row.service,
            account: row.account,
            transport: row.transport,
            url: row.url,
            command: row.command,
            args: row.args,
            auth: row.auth,
            header: row.header,
            projects: db.connections.projectsOf(row.id),
          }
        );
      }
      case "subagents": {
        const agent = db.listFleetAgents().find((one) => one.name === key);
        return agent && { content: agent.content };
      }
      case "previews":
        return { ...db.previews.settings() };
      case "denied_tools": {
        const row = db.deniedTools().find((one) => one.tool === key);
        return row && { use_instead: row.useInstead ?? null };
      }
      default:
        return undefined;
    }
  };

  const projectName = (id: string): string | undefined => db.project(id)?.name;

  const memory = (path: string | null): string | undefined =>
    path === null
      ? db.getFleetMemory()?.content
      : db.getFleetMemoryDoc(path)?.content;

  /**
   * What the asking session does while a permission waits: one the hub keeps
   * (an approval it runs on yes, a permit) let it carry on; a harness's live
   * prompt holds its turn. A question says its own.
   */
  const stanceOf = (
    payload: ArrivingAsk["payload"]
  ): { stance?: "goesOn" | "stopped" } => {
    if (
      payload.requestKind === "question" ||
      questionsOf(payload.toolName, payload.input)
    ) {
      return {};
    }
    return { stance: payload.askId ? "goesOn" : "stopped" };
  };

  /** Stamps the ask's presentation onto its payload, read from what the hub holds now. */
  return (envelope: ArrivingAsk): void => {
    const { payload } = envelope;
    const instanceId = envelope.instanceId ?? payload.instanceId;
    const [row] = instanceId ? db.getInstancesByIds([instanceId]) : [];
    // Kept on the ask itself, so one held across a restart says it still,
    // before the connection has listed its tools again.
    const connectionTool = cawcoToolOf(payload.toolName);
    if (connectionTool !== undefined && destroys(connectionTool)) {
      payload.destructive = true;
    }
    payload.presentation = presentPermission(payload.toolName, payload.input, {
      ...askerOf(instanceId, payload),
      memory,
      current,
      projectName,
      startingSet: (owner) => standing(owner, row?.projectId ?? null),
      ...(payload.destructive ? { destructive: true } : {}),
      ...(payload.sourceFacts ? { source: payload.sourceFacts } : {}),
      ...stanceOf(payload),
    });
  };
};
