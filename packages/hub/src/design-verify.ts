/**
 * Enforcement of a project's design system is agentic (Projects spec §5.7;
 * owner: "a deterministic scan for values wouldn't be a good nor accurate
 * approach, it should be agentic"). A separate verifier session, never the
 * builder, judges the rendered work against the project's system and its
 * CSS practices, and its must-fix findings, each tied to an element, go
 * back to the builder before the person sees the result. Jev takes no part.
 * It runs as needed, not to a count (owner, 2026-10-16, Q2: "why do u need
 * to stick to 1 or 2 or 3? wasteful, do as needed, some stuff don't even
 * need reviews"):
 *
 * - **When.** An attempt's `finish_item` (work-items.ts `designHold`), before
 *   it lands, when its task is design-shaped (design-offers.ts
 *   `designShaped`: the project's template, the task's labels, its outputs)
 *   and its workspace's base branch on origin holds a design system
 *   (design-system.ts `designOnBase`): the project's, by ancestry, never by
 *   any machine's clock. A system only the attempt's own commits hold is its
 *   build, which the person judges in review; work that is not design work
 *   is never checked. One path.
 * - **What is judged.** The builder's working tree as it stands, committed
 *   or not, keyed by its git tree (a temporary index, so the builder's own
 *   index is never touched). The builder's commit is carried from its clone
 *   into the verifier's, on origin or not (workspaces.ts `detachNew`); what the tree adds
 *   on top of them goes to it as one patch in its inputs. A pass holds for
 *   that tree: committing the same files later needs no second check.
 * - **A round.** The hub files a `design_checks` row, says on the task and
 *   on the builder's chip that it is being checked against the design
 *   system, and starts the verifier: a fresh delegate landing nothing and
 *   reporting to no session (work-item-state.ts `verifierParent`). The task stays
 *   in its active stage; the builder's turns wait, not idle.
 * - **The verdict** (`design_verdict`, listed to the verifier alone):
 *   findings go back to the builder as one message, each tied to
 *   `file:line` and its selector, each a must-fix; the builder fixes and
 *   calls `finish_item` again, which starts the next round on the new tree.
 *   No findings is a pass: the hub runs the builder's held `finish_item`
 *   itself, so it lands, and its task goes on to review. The
 *   verdict also names the variant that holds to the system best, when the
 *   result offers several. It finishes the verifier's item, its clone put
 *   back first as it was cut ({@link RESTORE}): its stage serves that clone
 *   alone (agent stage.ts `treeOf`), so the builder's tree is judged there,
 *   and a clone left on the builder's commit with its patch applied held the
 *   verifier's workspace for good once its item ended (work-items.ts
 *   `leftoversIn`; agent workspace.ts `holding`, whose `origin` refs no
 *   landing of the builder's ever moves in this clone).
 * - **Ends.** A verifier that ends with no verdict fails its round, and the
 *   builder is told; its next `finish_item` starts another. A builder that
 *   ends while checked stops its verifier. A hub that restarts keeps every
 *   round (the rows), and its chips say so again.
 * - **In a chat** (design graph E1). A round runs by itself only on a
 *   task. In a chat, a round is asked of an artifact (`artifact_read({
 *   verify: true })`, or the panel's Verify): keyed on the artifact, on the
 *   tree of the workspace its stage runs in, when that repository holds a
 *   system (`design/manifest.json`). The same verifier
 *   judges it; its verdict goes to the session that asked, as one message,
 *   and nothing is held or finished.
 */

import type { Made } from "@cawco/core/linked";
import { answerShare } from "@cawco/core/prompt-budget";
import type { InstanceRow } from "@cawco/core/protocol";
import { artifactLink, sessionLink } from "@cawco/core/references";
import { SAFE_GIT_SHELL } from "@cawco/core/safe-git";
import { shellQuote } from "@cawco/core/shell-quote";
import { shortId, shortSha } from "@cawco/core/short-id";
import { CHECKED_ARTIFACT } from "@cawco/core/triggers";
import { triggerWords } from "@cawco/core/words/triggers";
import { workWords } from "@cawco/core/words/work";
import { workspaceIdKindOf } from "@cawco/core/workspace-id";
import { stageCloneId } from "@cawco/core/workspace-policy";
import { ElysiaStatus } from "elysia";
import type { AskedArtifact, DesignAsk } from "./artifacts/shapes";
import type { DbShape } from "./db";
import type { DesignCheckRow } from "./db/design-checks";
import type { WorkItemRow } from "./db/project-work";
import type {
  DesignFinding,
  DesignPick,
  WorkItemSubmission,
} from "./db/stored-types";
import { designShaped } from "./design-offers";
import { designOnBase, ownLandings, type Run } from "./design-system";
import {
  COMMIT_UNCARRIED,
  MachineProblem,
  SOURCE_UNREAD,
} from "./machine-answers";
import { hubActor, type Tasks } from "./tasks";
import {
  type CloneAt,
  commandIn,
  dropPatch,
  snapshotTree,
  type TreeSnapshot,
} from "./tree-snapshot";
import { isLive, type Parent, verifierParent } from "./work-item-state";
import type {
  DesignHoldProblem,
  HubStart,
  WorkItemRequest,
  WorkItems,
} from "./work-items";

/**
 * What the builder's chip says while a verifier works: read whole, beside
 * "+N" on a phone's row (dashboard DelegateTray `delegateWidth`), as the
 * acceptance check's "being checked by Advisor" is.
 */
const CHECKING = "being checked by the design system";
/** What a verifier's brief opens with: what the probe kit keys its turns by. */
const VERIFIER_BRIEF = "You are the design system verifier";
/** Whether the clone holds a design system to judge against (its manifest, the one test, hub landed.ts): one line, `system`, when it does. */
const HAS_SYSTEM = "if [ -f design/manifest.json ]; then echo system; fi";
/** The patch's name in the verifier's `$TMPDIR/inputs/`. */
const PATCH = "design-check.patch";
/** The most of a page's HTML a brief carries. */
const PAGE_CHARS = answerShare(40_000);

/**
 * A verifier's clone put back as it was cut, undoing what its brief's set-up
 * did and nothing else, inside its boundary: only while HEAD is the judged
 * commit `head`, the builder's uncommitted part reversed when it is still
 * applied as handed, then the workspace's own `branch` (cut at its base on
 * origin) checked out again. A commit or a file of the verifier's own is
 * left where it is: its workspace holds it, and `finish_item` names it.
 */
const RESTORE = (head: string, branch: string): string =>
  [
    SAFE_GIT_SHELL,
    "set -e",
    `[ "$(git rev-parse HEAD)" = ${shellQuote(head)} ] || exit 0`,
    `p="$TMPDIR/inputs/${PATCH}"`,
    'if [ -f "$p" ] && git apply -R --check --binary "$p" 2>/dev/null; then git apply -R --binary "$p"; fi',
    `git checkout --quiet ${shellQuote(branch)}`,
  ].join("\n");

/** A verifier's verdict as `design_verdict` takes it. */
export interface DesignVerdict {
  findings: DesignFinding[];
  pick?: DesignPick;
  summary: string;
}

export interface DesignVerifyDeps {
  /** A hub artifact a result names: its kind and name, and a page's HTML. */
  readonly artifact: (
    id: string
  ) => { html: string | null; kind: string; name: string } | undefined;
  /** What the check of item `itemId` waits on now, as its worker reads it (check-waits.ts); undefined when it waits on nothing. */
  readonly checkWaits: (itemId: string) => string | undefined;
  readonly db: Pick<
    DbShape,
    "designChecks" | "project" | "taskLandings" | "workItem" | "workspacesNamed"
  >;
  /** Runs a command, inside the named workspace's boundary (design-system.ts `Run`). */
  readonly run: Run;
  readonly tasks: Pick<Tasks, "comment" | "get">;
  readonly workItems: {
    finishItem: (
      instanceId: string,
      request: WorkItemSubmission
    ) => ReturnType<WorkItems["finishItem"]>;
    holdWords: (itemId: string, words: string | null) => void;
    judgedMocks: WorkItems["judgedMocks"];
    sentBack: WorkItems["sentBack"];
    startForHub: (
      request: Omit<HubStart, "reuse">,
      parent: Parent
    ) => ReturnType<WorkItems["startForHub"]>;
    stopForHub: (itemId: string, why: string) => void;
    tellSession: (instanceId: string, content: string) => void;
  };
}

/** One finding as the builder and the task read it. */
const findingLine = (finding: DesignFinding, at: number): string =>
  `${at + 1}. \`${finding.file}:${finding.line}\` \`${finding.selector}\`: ${finding.problem}`;

/** What a chat's ask hears of the last round on the same tree: it passed, or its findings stand; null when a new round starts. */
const askedBefore = (
  latest: DesignCheckRow | undefined,
  tree: string
): string | null => {
  if (latest?.tree !== tree) {
    return null;
  }
  if (latest.state === "passed") {
    return "It passed the design system check on this very tree: nothing changed since.";
  }
  if (latest.state === "findings") {
    return `Its findings on this tree are still open: nothing changed since.\n\n${(latest.findings ?? []).map(findingLine).join("\n")}`;
  }
  return null;
};

const pickLine = (pick: DesignPick | null | undefined): string =>
  pick
    ? `\n\nOf the variants, “${pick.variant}” holds to the system best: ${pick.why}`
    : "";

/** What the work named it made, as the verifier is told it: each artifact as it is, each link by its address. */
const madeOf = (
  made: Made | null,
  read: DesignVerifyDeps["artifact"]
): string => {
  const artifacts = made?.artifacts ?? [];
  const links = made?.links ?? [];
  if (artifacts.length === 0 && links.length === 0) {
    return "It names no artifacts: judge the screens and styles its changes touch.";
  }
  return [
    ...artifacts.map((id) => {
      const found = read(id);
      if (!found) {
        return `- artifact ${id} (gone from the hub)`;
      }
      const html = found.html
        ? `\n\n\`\`\`html\n${found.html.length > PAGE_CHARS ? `${found.html.slice(0, PAGE_CHARS)}\n<!-- cut here -->` : found.html}\n\`\`\``
        : "";
      const sheet =
        found.kind === "component"
          ? " (a design graph: open its states file with artifact_create kind component on your own stage, then read what was drawn with artifact_read, each state's delta with state)"
          : "";
      return `- ${found.kind} “${found.name}”${sheet}${html}`;
    }),
    ...links.map((link) => `- link ${link.url}`),
  ].join("\n");
};

/** The Tailwind theme a manifest's text names; null for none, or a manifest that is no JSON. */
const tailwindOf = (manifest: string): string | null => {
  try {
    const read: unknown = JSON.parse(manifest);
    return typeof read === "object" &&
      read !== null &&
      "tailwind" in read &&
      typeof read.tailwind === "string"
      ? read.tailwind
      : null;
  } catch {
    return null;
  }
};

/** A brief's `## The system`, for the system's kind. */
const systemSection = (at: Snapshot): string =>
  at.tailwind
    ? `## The system\n\ndesign/ as the work has it: DESIGN.md (the rules and recipes) and SKILL.md. Its tokens are the project's Tailwind theme, declared by hand in \`${at.tailwind}\`, and the work's own changes to that file are part of what you judge. Load the design-system skill with the Skill tool and read its references/tailwind.md: how a theme system holds its tokens.`
    : "## The system\n\ndesign/ as the work has it: DESIGN.md (the rules and recipes), tokens.resolver.json and its token files, the generated tokens.css, specimens/, SKILL.md. Load the design-system skill with the Skill tool: its references/css.md holds the CSS practices the work must follow.";

/** What a brief's `## How` judges against, for the system's kind; with a theme, what to judge in the work's own diff of it. */
const judgedAgainst = (at: Snapshot): string =>
  at.tailwind
    ? `Judge it as a designer against DESIGN.md and the theme: a value that is no token, a role used for the wrong job, a rule DESIGN.md states broken. In the work's own diff of \`${at.tailwind}\`, judge three things: a raw value where the theme has a token for it; a token the work added that repeats an existing token's value, or that stands outside Tailwind's namespace for its kind (a colour outside \`--color-*\`, a radius outside \`--radius-*\`); a shared token's value changed when the task did not ask for it. Nothing that would not block the work: no nits, no suggestions.`
    : "Judge it as a designer against DESIGN.md, the tokens and the CSS practices: a value that is no token, a role used for the wrong job, a rule DESIGN.md states broken, a practice css.md asks for not followed. Nothing that would not block the work: no nits, no suggestions.";

/** A working tree as the design check reads it: the snapshot, and its system's Tailwind theme. */
interface Snapshot extends TreeSnapshot {
  /** The stylesheet the system's Tailwind theme is declared in, as its manifest names it; null for a system of DTCG token files. */
  tailwind: string | null;
}

export const createDesignVerify = (deps: DesignVerifyDeps) => {
  const { db, workItems } = deps;

  /** A command in the builder's live clone, inside its boundary (core safe-git.ts). */
  const command = (workspace: CloneAt, cmd: string, moves?: string) =>
    commandIn(deps.run, workspace, cmd, moves);

  /** The builder's tree, with design/manifest.json as the tree has it, when it has one. */
  const snapshot = async (workspace: CloneAt): Promise<Snapshot> => {
    const at = await snapshotTree(deps.run, workspace, PATCH, {
      mocks: deps.workItems.judgedMocks,
      after:
        "if [ -f design/manifest.json ]; then cat design/manifest.json; fi",
    });
    return { ...at, tailwind: tailwindOf(at.rest.join("\n")) };
  };

  const comment = async (
    check: Pick<DesignCheckRow, "projectId" | "taskId">,
    text: string,
    why: string
  ): Promise<void> => {
    const unwritten = (words: string) =>
      console.warn(
        `[design-verify] ${check.taskId}: its comment was not written: ${words}`
      );
    try {
      const written = await deps.tasks.comment(
        check.projectId,
        check.taskId,
        text,
        hubActor(why)
      );
      if (written instanceof ElysiaStatus) {
        unwritten(written.response.detail);
      }
    } catch (error) {
      unwritten(error instanceof Error ? error.message : String(error));
    }
  };

  /** The verifier's brief: the work, the system, how to judge, how to answer. */
  const briefOf = (
    item: WorkItemRow,
    task: { description: string; id: string; title: string },
    project: string,
    base: string,
    at: Snapshot
  ): string => {
    const result = item.taskResult;
    const setUp = at.patch
      ? `Your clone is checked out at it, detached. Run \`git apply --binary "$TMPDIR/inputs/${PATCH}"\` first: what the builder has not committed yet. Read the changes with \`git diff origin/${base}\` and \`git status\`.`
      : `Your clone is checked out at it, detached. Read the changes with \`git diff origin/${base}...${at.head}\`.`;
    return [
      `${VERIFIER_BRIEF} for project “${project}”. A builder session handed in ${task.id} “${task.title}”. Before the person sees it, you judge it against the project's design system. You never edit or fix the work: you judge, and the builder fixes.`,
      `## The work\n\nThe builder's work sits on commit ${at.head}, on top of origin/${base}; its objects are in your clone. ${setUp}${at.mocks}\n\nThe task:\n\n${task.description.trim() || "(no description)"}\n\nThe builder's hand-in:\n\n${result?.summary.trim() || "(none)"}\n\nWhat it shows:\n\n${madeOf(item.made, deps.artifact)}`,
      systemSection(at),
      `## How\n\nRender what the work changed in your own workspace: a component or screen with artifact_create kind component on your stage, read with artifact_read (what was drawn, a state's computed-style delta with state, the moves' animations; render: true draws it in the machine's browser when no panel has); a page with artifact_create kind page. Read the computed styles of the elements it touched. ${judgedAgainst(at)}`,
      "## Your answer\n\nCall design_verdict once. Each finding is a must-fix tied to one element: its file and line, its CSS selector, what is wrong and what the system says instead. No findings is a pass. When the result offers variants, name the one that holds to the system best in `pick`, and why. design_verdict puts your clone back as it was cut (the uncommitted part reversed, your own branch checked out again) and finishes your item: then end your turn.",
    ].join("\n\n");
  };

  /** A chat round's brief: the artifact, the system, how to judge, how to answer. */
  const askedBriefOf = (
    artifact: AskedArtifact,
    base: string,
    at: Snapshot
  ): string => {
    const setUp = at.patch
      ? `Your clone is checked out at it, detached. Run \`git apply --binary "$TMPDIR/inputs/${PATCH}"\` first: what is not committed yet.`
      : "Your clone is checked out at it, detached.";
    return [
      `${VERIFIER_BRIEF}. A session asked you, in a chat, to judge its ${artifact.kind} “${artifact.name}” against the project's design system. You never edit or fix the work: you judge, and the session fixes.`,
      `## The work\n\nIt sits on commit ${at.head}${base ? `, on top of origin/${base}` : ""}; its objects are in your clone. ${setUp}${at.mocks} Its states files: ${artifact.files.map((file) => `\`${file}\``).join(", ") || "(none named)"}.`,
      systemSection(at),
      `## How\n\nOpen its states files with artifact_create kind component on your own stage, then read what was drawn with artifact_read: each frame, each forced state's computed-style delta with state, the moves' animations; render: true draws it in the machine's browser. ${judgedAgainst(at)}`,
      "## Your answer\n\nCall design_verdict once. Each finding is a must-fix tied to one element: its file and line, its CSS selector, what is wrong and what the system says instead. No findings is a pass. design_verdict puts your clone back as it was cut (the uncommitted part reversed, your own branch checked out again) and finishes your item: then end your turn.",
    ].join("\n\n");
  };

  /** A chat round's words to the session that asked, once its verdict is in. */
  const toRequester = (check: DesignCheckRow, words: string): void => {
    if (check.requesterId) {
      workItems.tellSession(check.requesterId, words);
    }
  };

  /**
   * Opens round `check` on `at` and starts its verifier with `prompt`; the
   * patch the verifier was handed is removed either way. Answers why the
   * verifier did not start, and whether its commit could not be brought to
   * it (`uncarried`), which asking again alone does not change; or null when
   * it did start.
   */
  const openRound = async (
    check: DesignCheckRow,
    workspace: { id: string; machineId: string; path: string },
    at: Snapshot,
    brief: {
      /** Whose work it reads, by its link. */
      of: string;
      origin: WorkItemRequest["origin"];
      projectId: string;
      prompt: string;
    }
  ): Promise<{ uncarried: boolean; why: string } | null> => {
    db.designChecks.open(check);
    try {
      const begun = await workItems.startForHub(
        {
          title: "Check against the design system",
          notice: triggerWords.check(brief.of),
          prompt: brief.prompt,
          lands: "none",
          cwd: workspace.path,
          machineId: workspace.machineId,
          origin: brief.origin,
          mayStart: [],
          // Carried and checked out by the hub before the verifier starts: a
          // commit that changes a path the boundary keeps is written on the
          // host, never dropped by the verifier's own checkout.
          detachAt: { commit: at.head, workspace: workspace.id },
          ...(at.patch ? { inputs: [at.patch] } : {}),
        },
        verifierParent("design", {
          instanceId:
            check.requesterId ?? db.workItem(check.itemId)?.instanceId,
          itemId: check.itemId,
          projectId: brief.projectId,
          machineId: workspace.machineId,
          cwd: workspace.path,
        })
      );
      if (begun instanceof ElysiaStatus) {
        db.designChecks.set(check.id, { state: "failed", endedAt: new Date() });
        return {
          uncarried: begun.response.code === SOURCE_UNREAD,
          why: begun.response.detail,
        };
      }
      db.designChecks.set(check.id, { verifierItemId: begun.item.id });
      return null;
    } catch (error) {
      db.designChecks.set(check.id, { state: "failed", endedAt: new Date() });
      return {
        uncarried:
          error instanceof MachineProblem &&
          error.problem.response.code === COMMIT_UNCARRIED,
        why: error instanceof Error ? error.message : String(error),
      };
    } finally {
      // Copied into the verifier's inputs as it started, or not needed.
      if (at.patch) {
        await dropPatch(deps.run, workspace, at.patch).catch((error: unknown) =>
          console.warn(
            `[design-verify] ${shortId(check.itemId)}: ${at.patch} was not removed: ${error instanceof Error ? error.message : String(error)}`
          )
        );
      }
    }
  };

  /** Starts a round on `at` for the builder's item; answers what its finish_item says, or its task's refused read. */
  const startRound = async (
    item: WorkItemRow & { projectId: string; taskId: string },
    submission: WorkItemSubmission,
    workspace: { base: string; id: string; machineId: string; path: string },
    at: Snapshot
  ) => {
    const project = db.project(item.projectId);
    const task = await deps.tasks.get(item.projectId, item.taskId);
    if (task instanceof ElysiaStatus) {
      return task;
    }
    const check: DesignCheckRow = {
      id: crypto.randomUUID(),
      projectId: item.projectId,
      taskId: item.taskId,
      itemId: item.id,
      artifactId: null,
      requesterId: null,
      tree: at.tree,
      head: at.head,
      verifierItemId: null,
      state: "checking",
      submission,
      findings: null,
      createdAt: new Date(),
      endedAt: null,
    };
    const failed = await openRound(check, workspace, at, {
      of: sessionLink(item.instanceId, item.title),
      prompt: briefOf(
        item,
        task,
        project?.name ?? item.projectId,
        workspace.base,
        at
      ),
      // Kept work (Caw's, let finish as you turned him off) finishes with
      // its check, as yours does.
      origin: item.origin === "kept" ? "you" : item.origin,
      projectId: item.projectId,
    });
    if (failed) {
      return `Your result needs checking against the project's design system before it reaches review, and the verifier did not start: ${failed.why}. ${failed.uncarried ? "Fix what that names in your work and commit it, then call finish_item. When it names nothing you can fix, finish with `blocked` and quote it." : "Call finish_item again to start it again."}`;
    }
    workItems.holdWords(item.id, CHECKING);
    await comment(
      check,
      `Being checked against the design system: a verifier session judges attempt ${shortId(item.id)}'s work (on ${shortSha(at.head)}${at.patch ? ", with changes not yet committed" : ""}) before it reaches review.`,
      `attempt ${shortId(item.id)} handed in design work`
    );
    console.log(
      `[design-verify] ${item.taskId}: attempt ${shortId(item.id)}, tree ${shortSha(at.tree)}, goes to a verifier`
    );
    return "Not yet: this project has a design system, so a verifier session (never you) checks your result against it before it reaches review. Its findings come back to you as one message, each a must-fix: fix them and call finish_item again. On a pass the hub finishes your item itself. End your turn now.";
  };

  /**
   * A verifier ended with no verdict: its round fails, and whoever waits on
   * it hears so: a chat's asker, or the builder whose finish it holds.
   */
  const endedUnjudged = (check: DesignCheckRow, verifier: WorkItemRow) => {
    const why = `ended ${verifier.state} with no verdict${verifier.error ? ` (${verifier.error.split("\n")[0]})` : ""}`;
    if (check.artifactId) {
      db.designChecks.set(check.id, { state: "failed", endedAt: new Date() });
      toRequester(
        check,
        `The design system check of your artifact ${why}. Ask again with artifact_read({ id, verify: true }).`
      );
      return;
    }
    failRound(check);
    const builder = db.workItem(check.itemId);
    if (builder && isLive(builder.state)) {
      workItems.sentBack(
        builder,
        `The design system check of your work ${why}. Call finish_item again to check it again.`
      );
    }
  };

  /** A round that ends with no verdict: the builder's chip and its hold let go. */
  const failRound = (check: DesignCheckRow): void => {
    db.designChecks.set(check.id, { state: "failed", endedAt: new Date() });
    workItems.holdWords(check.itemId, null);
  };

  /**
   * Whether an attempt's result is judged against its project's system:
   * design work, in a workspace whose base branch holds a system (one only
   * its own commits hold, or its own open task landed, is its build, the
   * person's to judge in review).
   * Its task and workspace when it is; the problem of a task or a history that could not be read.
   */
  const judged = async (item: WorkItemRow) => {
    const { projectId, taskId } = item;
    const project = projectId ? db.project(projectId) : undefined;
    if (!(projectId && taskId && project)) {
      return;
    }
    const task = await deps.tasks.get(projectId, taskId);
    if (task instanceof ElysiaStatus) {
      return task;
    }
    const [workspace] = db.workspacesNamed(item.workspaceId);
    if (!(workspace && designShaped(project.template ?? null, task))) {
      return;
    }
    const onBase = await designOnBase(
      deps.run,
      workspace,
      ownLandings(
        db.taskLandings(projectId, taskId),
        task.kind !== "done" && task.kind !== "dropped"
      )
    );
    if (onBase instanceof ElysiaStatus) {
      return onBase;
    }
    return onBase ? { projectId, taskId, workspace } : undefined;
  };

  /** A pass: said on the task, and the builder's held finish_item run as it asked (landing, review). */
  const passedVerdict = async (
    check: DesignCheckRow,
    live: WorkItemRow | undefined,
    verdict: DesignVerdict
  ): Promise<void> => {
    await comment(
      check,
      `Passed the design system check: ${verdict.summary}${pickLine(verdict.pick)}`,
      "the design check passed"
    );
    if (!(live && check.submission)) {
      return;
    }
    // A pass that lands needs no word to the builder; anything else does.
    const { instanceId } = live;
    workItems
      .finishItem(instanceId, check.submission)
      .then((text) => {
        if (text instanceof ElysiaStatus) {
          workItems.tellSession(
            instanceId,
            `Your result passed the design check, and its finish could not run: ${text.response.detail}. Call finish_item again.`
          );
        } else if (db.workItem(check.itemId)?.state !== "done") {
          workItems.tellSession(instanceId, text);
        }
      })
      .catch((error: unknown) =>
        workItems.tellSession(
          instanceId,
          `Your result passed the design check, and its finish could not run: ${error instanceof Error ? error.message : String(error)}. Call finish_item again.`
        )
      );
  };

  /** The check the session verifies, still waiting for its verdict; refused to any other session. */
  const openCheckOf = (actor: InstanceRow): DesignCheckRow => {
    const mine = actor.workItemId ? db.workItem(actor.workItemId) : undefined;
    const check = mine ? db.designChecks.ofVerifier(mine.id) : undefined;
    if (!check) {
      throw new Error(
        "design_verdict is a design check's verifier's alone; this session runs none."
      );
    }
    if (check.state !== "checking") {
      throw new Error(`This check's verdict is in already (${check.state}).`);
    }
    return check;
  };

  /**
   * The verifier's clone put back as it was cut ({@link RESTORE}) before its
   * item ends. One that could not be is left as it is: its finish_item names
   * what is left, and its workspace holds it.
   */
  const restore = async (
    actor: InstanceRow,
    check: DesignCheckRow
  ): Promise<void> => {
    const mine = actor.workItemId ? db.workItem(actor.workItemId) : undefined;
    const [workspace] = mine ? db.workspacesNamed(mine.workspaceId) : [];
    if (workspace?.state !== "active") {
      return;
    }
    try {
      // A move to its branch: the builder's commit may change a path the
      // boundary keeps, which the checkout back writes on the host.
      await command(
        workspace,
        RESTORE(check.head, workspace.branch),
        workspace.branch
      );
    } catch (error) {
      console.warn(
        `[design-verify] ${shortId(check.itemId)}: verifier ${shortId(actor.id)}'s clone was not put back at ${workspace.branch}: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  };

  /** Must-fixes: said on the task, and to the builder as one message. */
  const findingsVerdict = async (
    check: DesignCheckRow,
    live: WorkItemRow | undefined,
    verdict: DesignVerdict
  ): Promise<void> => {
    const list = verdict.findings.map(findingLine).join("\n");
    await comment(
      check,
      `The design system check found ${verdict.findings.length} must-fix:\n\n${list}${pickLine(verdict.pick)}`,
      "the design check found must-fixes"
    );
    if (live) {
      workItems.sentBack(
        live,
        `A verifier session checked your work on ${shortSha(check.head)} against the project's design system. Each of these must be fixed before your result reaches review:\n\n${list}\n\n${verdict.summary}${pickLine(verdict.pick)}\n\nFix each, then call finish_item again: the next hand-in is checked again.`,
        workWords.designUnmet,
        verdict.findings.map(({ file, line }) => `${file}:${line}`)
      );
    }
  };

  return {
    /** work-items.ts `designHold`: the words a `finish_item` answers while held, or nothing to go on; the problem of a task or a history that could not be read. */
    async hold(
      item: WorkItemRow,
      submission: WorkItemSubmission
    ): Promise<string | undefined | DesignHoldProblem> {
      const subject = await judged(item);
      if (!subject || subject instanceof ElysiaStatus) {
        return subject;
      }
      const { projectId, taskId, workspace } = subject;
      const latest = db.designChecks.latest(item.id);
      if (latest?.state === "checking") {
        return [
          "Your result is still being checked against the design system; the verifier's word comes to you.",
          deps.checkWaits(item.id),
          "End your turn.",
        ]
          .filter(Boolean)
          .join(" ");
      }
      const at = await snapshot(workspace);
      const same = latest?.tree === at.tree;
      if (same && latest?.state === "passed") {
        return;
      }
      if (same && latest?.state === "findings") {
        return `The verifier's findings on this work are still open: nothing changed since. Fix each, then call finish_item again:\n\n${(latest.findings ?? []).map(findingLine).join("\n")}`;
      }
      return await startRound(
        { ...item, projectId, taskId },
        submission,
        workspace,
        at
      );
    },

    /**
     * A chat's ask (design graph E1): a round on `artifact`, in the
     * workspace its stage runs in, judged as a task's is; its verdict goes to
     * `requester`. Answers what the ask did, one sentence.
     */
    async ask(requester, artifact) {
      const key = `${CHECKED_ARTIFACT}${artifact.id}`;
      // A sheet made in a place (a session with no work item) names the
      // place; its stage runs in the place's stage clone, the workspace a
      // round is cut from (core workspace-policy.ts `stageCloneId`). A
      // design folder is no repository: no round is cut from it (a design
      // is refused before this, kinds/component.ts `askVerify`).
      let cutFrom: string;
      switch (workspaceIdKindOf(artifact.workspaceId)) {
        case "place":
          cutFrom = stageCloneId(artifact.workspaceId);
          break;
        case "clone":
        case undefined:
          cutFrom = artifact.workspaceId;
          break;
        case "design":
          return `“${artifact.name}” is a design folder, which no repository holds, so there is no design system to check it against.`;
      }
      const [workspace] = db.workspacesNamed(cutFrom);
      if (!workspace) {
        return `The workspace ${shortId(artifact.workspaceId)} its stage ran in is gone, so “${artifact.name}” can't be checked.`;
      }
      if (!(await command(workspace, HAS_SYSTEM)).includes("system")) {
        return "This repository holds no design system (no design/manifest.json), so there is nothing to check it against.";
      }
      const latest = db.designChecks.latest(key);
      if (latest?.state === "checking") {
        return [
          "It is being checked against the design system already: the verifier's word comes to you as a message.",
          deps.checkWaits(key),
        ]
          .filter(Boolean)
          .join(" ");
      }
      const at = await snapshot(workspace);
      const before = askedBefore(latest, at.tree);
      if (before) {
        return before;
      }
      const check: DesignCheckRow = {
        id: crypto.randomUUID(),
        projectId: artifact.projectId ?? "",
        taskId: "",
        itemId: key,
        artifactId: artifact.id,
        requesterId: requester.id,
        tree: at.tree,
        head: at.head,
        verifierItemId: null,
        state: "checking",
        submission: null,
        findings: null,
        createdAt: new Date(),
        endedAt: null,
      };
      const failed = await openRound(check, workspace, at, {
        of: artifactLink(artifact.id, artifact.name),
        prompt: askedBriefOf(artifact, workspace.base, at),
        origin: "you",
        projectId: artifact.projectId ?? "",
      });
      if (failed) {
        return `The verifier did not start: ${failed.why}.${failed.uncarried ? "" : " Ask again."}`;
      }
      console.log(
        `[design-verify] artifact ${shortId(artifact.id)}: tree ${shortSha(at.tree)}, goes to a verifier (asked by ${shortId(requester.id)})`
      );
      return "A verifier session (never you) is checking it against the project's design system now; its findings come to you as one message, each a must-fix.";
    },

    /** work-items.ts `designHeld`: a verifier is judging the item's result now. */
    held: (itemId: string): boolean =>
      db.designChecks.latest(itemId)?.state === "checking",

    /** The session judging item `itemId`'s result now, once it started; undefined while none does. */
    reviewerOf(itemId: string): string | undefined {
      const latest = db.designChecks.latest(itemId);
      return latest?.state === "checking" && latest.verifierItemId
        ? db.workItem(latest.verifierItemId)?.instanceId
        : undefined;
    },

    /** `design_verdict`, from a design check's verifier alone. */
    async verdict(actor: InstanceRow, verdict: DesignVerdict) {
      const check = openCheckOf(actor);
      const passed = verdict.findings.length === 0;
      db.designChecks.set(check.id, {
        state: passed ? "passed" : "findings",
        findings: verdict.findings,
        endedAt: new Date(),
      });
      if (check.artifactId) {
        // A chat's round: its word to the session that asked, nothing held.
        toRequester(
          check,
          passed
            ? `The design system check of your artifact passed: ${verdict.summary}${pickLine(verdict.pick)}`
            : `A verifier session checked your artifact against the project's design system. Each of these must be fixed:\n\n${verdict.findings.map(findingLine).join("\n")}\n\n${verdict.summary}${pickLine(verdict.pick)}`
        );
      } else {
        workItems.holdWords(check.itemId, null);
        const builder = db.workItem(check.itemId);
        const live = builder && isLive(builder.state) ? builder : undefined;
        await (passed ? passedVerdict : findingsVerdict)(check, live, verdict);
      }
      console.log(
        `[design-verify] ${check.taskId}: ${passed ? "passed" : `${verdict.findings.length} findings`}, tree ${shortSha(check.tree)}`
      );
      await restore(actor, check);
      const finished = await workItems.finishItem(actor.id, {
        headline: passed
          ? "Passed the design system check."
          : `Found ${verdict.findings.length} must-fix against the design system.`,
        summary: verdict.summary,
      });
      if (typeof finished !== "string") {
        return finished;
      }
      return { recorded: passed ? "passed" : "findings", finished };
    },

    /**
     * A work item ended. A verifier's with no verdict fails its round, and
     * its builder hears it; a builder's while checked stops its verifier.
     */
    itemEnded(item: WorkItemRow): void {
      const mine = db.designChecks.ofVerifier(item.id);
      if (mine?.state === "checking") {
        endedUnjudged(mine, item);
        return;
      }
      const theirs = db.designChecks.latest(item.id);
      if (theirs?.state === "checking") {
        failRound(theirs);
        if (theirs.verifierItemId) {
          workItems.stopForHub(
            theirs.verifierItemId,
            `the attempt it checked ended ${item.state}`
          );
        }
      }
    },

    /** The hub started: every round still checking says so on its builder's chip again. */
    start(): void {
      for (const check of db.designChecks.checking()) {
        if (!check.artifactId) {
          workItems.holdWords(check.itemId, CHECKING);
        }
      }
    },
  } satisfies { ask: DesignAsk; [member: string]: unknown };
};
