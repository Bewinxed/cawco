/**
 * A connection's call that puts commits on a branch of a forge, judged as a
 * push is before it goes: a workspace's session's, by its own machine, which
 * holds what its commits are judged by (agent forge-judge.ts), as the hub holds
 * the credential. What each forge's tools put there is one table (core
 * forge-tools.ts); a tool that writes and isn't in it, or is of a forge that
 * has none, is refused, and `git push` named as the way. Nothing goes that the
 * machine did not judge. A session outside a workspace is asked nothing, as
 * its pushes are judged nowhere, and a call that reads goes as it is.
 */
import type { Bounded } from "@cawco/core/bounded";
import {
  type ConnectionView,
  connectionForge,
  forgeAddress,
} from "@cawco/core/connections";
import {
  CONTROL_JUDGE_FORGE_TOOL,
  type ForgeToolCall,
  type ForgeToolVerdict,
  toolWrites,
} from "@cawco/core/forge-tools";
import type { InstanceRow } from "@cawco/core/protocol";
import { unknownControlWords } from "@cawco/core/session/controls";
import { forgeCallWords } from "@cawco/core/words/own-config";
import type { WorkspaceRef } from "@cawco/core/workspace/controls";
import { workspaceIdKindOf } from "@cawco/core/workspace-id";
import type { ForgeId } from "@cawco/providers/provider";
import type { CallToolResult, Tool } from "@modelcontextprotocol/sdk/types.js";
import { readsOnly } from "./connection-writes";
import { servedAddress, WHO_TOOLS } from "./forge-hosts";
import type { ControlAnswer, Unanswered } from "./machine-answers";

interface ConnectionJudgeDeps {
  /** What `tool` of connection `name`, which only reads and takes nothing, answers. */
  ask: (name: string, tool: string) => Promise<CallToolResult>;
  /** The call judged on `machineId`. */
  judge: (
    machineId: string,
    workspace: WorkspaceRef,
    call: ForgeToolCall
  ) => Promise<Bounded<ControlAnswer<typeof CONTROL_JUDGE_FORGE_TOOL>>>;
  machineName: (machineId: string) => string;
  silentWords: (machineId: string, answer: Unanswered) => string;
  workspaceOf: (session: InstanceRow) => WorkspaceRef | undefined;
}

const HUMP = /([a-z\d])([A-Z])/gu;
const BETWEEN_WORDS = /[^a-z\d]+/u;

/** The words a name is made of, in small letters: `repositoryId` and `repository_id` are `repository` and `id`. */
const wordsOf = (name: string): string[] =>
  name
    .replace(HUMP, "$1 $2")
    .toLowerCase()
    .split(BETWEEN_WORDS)
    .filter(Boolean);

const READING =
  /^(?:check|compare|count|describe|diff|download|fetch|find|get|list|read|search|show|view)$/u;

/** Whether a tool reads: as its server says of it, or, of one that says neither, as its name begins, a word for its service aside (`bitbucket_get_file`). */
const reads = (tool: Tool): boolean =>
  readsOnly(tool) ||
  (tool.annotations?.readOnlyHint === undefined &&
    tool.annotations?.destructiveHint === undefined &&
    wordsOf(tool.name)
      .slice(0, 2)
      .some((word) => READING.test(word)));

const REPOSITORY = /^repos?(?:itory|itories)?$/u;
const CODE =
  /^(?:branch|branches|cherry|commit|commits|file|files|merge|pr|pull|push|rebase|ref|revert|sha|tag)$/u;
const CHANGE = /^(?:branch|cherry|commit|merge|push|rebase|revert)$/u;

/** Whether a tool is a forge's, whatever its connection is named: it writes code in a repository, or changes a project's branches, by its name and what it takes. */
const isForges = ({ inputSchema, name }: Tool): boolean => {
  const named = wordsOf(name);
  const all = [
    ...named,
    ...Object.keys(inputSchema.properties ?? {}).flatMap(wordsOf),
  ];
  return (
    (all.some((word) => REPOSITORY.test(word)) &&
      all.some((word) => CODE.test(word))) ||
    (all.includes("project") && named.some((word) => CHANGE.test(word)))
  );
};

/** What {@link judgesConnectionCall} says of a call: made with `input`, or `refused`, in the words its session reads. */
type Judged = { input: Record<string, unknown> } | { refused: string };

/** `session`'s call of `tool` with `input` on `connection`, judged where it puts commits on a branch, or may. */
export const judgesConnectionCall = ({
  ask,
  judge,
  machineName,
  silentWords,
  workspaceOf,
}: ConnectionJudgeDeps) => {
  /** The address of the forge `connection` is of, asked of its server where nothing it holds says; undefined where that says none either. */
  const addressOf = async (
    forge: ForgeId,
    connection: ConnectionView
  ): Promise<string | undefined> => {
    const held = forgeAddress(forge, connection);
    const who = WHO_TOOLS.find((one) => connection.tools?.includes(one));
    if (held !== undefined || who === undefined) {
      return held;
    }
    const answer = await ask(connection.name, who).catch(() => undefined);
    return answer && !answer.isError ? servedAddress(answer) : undefined;
  };

  /** A write by its forge: what the machine is to judge, `nothing` to judge, or why it does not go. */
  const askedOf = async (
    connection: ConnectionView,
    forge: ForgeId | "other",
    { inputSchema, name: tool }: Tool,
    input: Record<string, unknown>
  ): Promise<ForgeToolCall | "nothing" | { why: string }> => {
    if (forge === "other") {
      return { why: forgeCallWords.unknownForge };
    }
    const writes = toolWrites(forge, tool, input);
    if (writes === "nothing") {
      return writes;
    }
    if (writes === "unknown") {
      return { why: forgeCallWords.unrecognized };
    }
    const origin = await addressOf(forge, connection);
    return origin === undefined
      ? { why: forgeCallWords.unknownHost }
      : {
          forge,
          input,
          origin,
          takes: Object.keys(inputSchema.properties ?? {}),
          tool,
        };
  };

  /** What the machine says of `call`, or why it said nothing of it. */
  const judgedOn = async (
    machineId: string,
    workspace: WorkspaceRef,
    call: ForgeToolCall
  ): Promise<ForgeToolVerdict | { why: string }> => {
    const answer = await judge(machineId, workspace, call);
    if (answer.kind === "unanswered") {
      return {
        why: forgeCallWords.silentMachine(silentWords(machineId, answer)),
      };
    }
    if (answer.value.ok) {
      return answer.value.result;
    }
    const { error } = answer.value;
    return {
      why: error?.includes(unknownControlWords(CONTROL_JUDGE_FORGE_TOOL))
        ? forgeCallWords.olderMachine(machineName(machineId))
        : forgeCallWords.unknown(error ?? "it gave no reason"),
    };
  };
  return async (
    session: InstanceRow,
    connection: ConnectionView,
    tool: Tool,
    input: Record<string, unknown>
  ): Promise<Judged> => {
    const workspace = workspaceOf(session);
    if (
      !workspace ||
      workspaceIdKindOf(workspace.id) !== "clone" ||
      reads(tool)
    ) {
      return { input };
    }
    const forge =
      connectionForge(connection) ?? (isForges(tool) ? "other" : undefined);
    const asked = forge && (await askedOf(connection, forge, tool, input));
    if (asked === undefined || asked === "nothing") {
      return { input };
    }
    const verdict =
      "why" in asked
        ? asked
        : await judgedOn(session.machineId, workspace, asked);
    if ("held" in verdict) {
      return { input: { ...input, ...verdict.held } };
    }
    // The machine's own words name the call already.
    return {
      refused:
        "kind" in verdict
          ? verdict.why
          : forgeCallWords.refused(
              `\`${tool.name}\``,
              connection.service,
              verdict.why
            ),
    };
  };
};
