/**
 * A GitHub connection's call that puts commits on a branch, judged as a push
 * is before it goes: a workspace's session's, by its own machine, which holds
 * what its commits are judged by (agent github-judge.ts), as the hub holds the
 * credential. Nothing goes that the machine did not judge. A session outside
 * a workspace is asked nothing, as its pushes are judged nowhere.
 */
import type { Bounded } from "@cawco/core/bounded";
import {
  CONTROL_JUDGE_GITHUB_TOOL,
  type GithubToolCall,
  isCommittingTool,
} from "@cawco/core/github-calls";
import type { InstanceRow } from "@cawco/core/protocol";
import { unknownControlWords } from "@cawco/core/session/controls";
import { githubCallWords } from "@cawco/core/words/own-config";
import type { WorkspaceRef } from "@cawco/core/workspace/controls";
import { workspaceIdKindOf } from "@cawco/core/workspace-id";
import type { ConnectionRow } from "./db/connections";
import type { ControlAnswer, Unanswered } from "./machine-answers";

interface ConnectionJudgeDeps {
  /** The call judged on `machineId`. */
  judge: (
    machineId: string,
    workspace: WorkspaceRef,
    call: GithubToolCall
  ) => Promise<Bounded<ControlAnswer<typeof CONTROL_JUDGE_GITHUB_TOOL>>>;
  machineName: (machineId: string) => string;
  silentWords: (machineId: string, answer: Unanswered) => string;
  workspaceOf: (session: InstanceRow) => WorkspaceRef | undefined;
}

const GITHUB = /github/iu;

/** Whether a connection's server is GitHub's: by its service, its address or its command, as whoever added it named them. */
const isGitHub = ({ args, command, service, url }: ConnectionRow): boolean =>
  [service, url, command, ...(args ?? [])].some(
    (word) => word !== null && GITHUB.test(word)
  );

/** What {@link judgesConnectionCall} says of a call: made with `input`, or `refused`, in the words its session reads. */
type Judged = { input: Record<string, unknown> } | { refused: string };

/** `session`'s call of `tool` with `input` on `connection`, judged where it puts commits on a branch of GitHub's. */
export const judgesConnectionCall =
  ({ judge, machineName, silentWords, workspaceOf }: ConnectionJudgeDeps) =>
  async (
    session: InstanceRow,
    connection: ConnectionRow,
    tool: string,
    input: Record<string, unknown>
  ): Promise<Judged> => {
    const workspace = workspaceOf(session);
    if (
      !(isCommittingTool(tool) && isGitHub(connection) && workspace) ||
      workspaceIdKindOf(workspace.id) !== "clone"
    ) {
      return { input };
    }
    const refused = (why: string): Judged => ({
      refused: githubCallWords.refused(`\`${tool}\``, why),
    });
    const { machineId } = session;
    const answer = await judge(machineId, workspace, { input, tool });
    if (answer.kind === "unanswered") {
      return refused(
        githubCallWords.silentMachine(silentWords(machineId, answer))
      );
    }
    if (!answer.value.ok) {
      const { error } = answer.value;
      return refused(
        error?.includes(unknownControlWords(CONTROL_JUDGE_GITHUB_TOOL))
          ? githubCallWords.olderMachine(machineName(machineId))
          : githubCallWords.unknown(error ?? "it gave no reason")
      );
    }
    const verdict = answer.value.result;
    return verdict.kind === "refused"
      ? { refused: verdict.why }
      : { input: { ...input, ...verdict.held } };
  };
