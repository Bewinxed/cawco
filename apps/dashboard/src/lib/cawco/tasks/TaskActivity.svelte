<script lang="ts">
  import { detach } from "@cawco/core/detach";
  import { waitWords } from "@cawco/core/words/waits";
  /**
   * A task's activity: what was said about it (its `## Comments`) and what
   * happened to it (its file's history, task-history.ts), in one stream,
   * oldest first. A run of more than three history lines folds to "N
   * changes"; All · Comments narrows it to what was said. A comment's own
   * commit is the comment, so it is not said twice.
   *
   * The composer comes last. Your comment goes where the hub sends it
   * (jev-tasks.ts `commented`): a live attempt reads it at once; an ended
   * one's session continues with it, or a fresh attempt starts, unless the
   * task is done or dropped or was never attempted. The hint says which.
   *
   * A comment carried from GitHub or Linear (its `via`) is its words alone,
   * under its author's login with the source's mark and a link out to it
   * there; "edited" when its words were changed there since.
   */
  import Choice from "#lib/cawco/config/Choice.svelte";
  import {
    stageLabel,
    type TaskComment,
    type TaskHistoryEvent,
  } from "#lib/cawco/project-tasks.js";
  import { sectionHeadVariants } from "#lib/components/ui/section-header/index.js";
  import tasksActivityBones from "#lib/components/ui/skeleton/bones/tasks-activity.bones.json";
  import tasksActivityEmptyBones from "#lib/components/ui/skeleton/bones/tasks-activity.empty.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import { failureWords, unreachable } from "#lib/platform/hub-read.js";
  import { idForWords, type SentWords } from "#lib/platform/id.js";
  import RowFault from "../RowFault.svelte";
  import Composer from "../transcript/Composer.svelte";
  import { ComposerDraft } from "../transcript/composer-draft.svelte";
  import { composerFleet } from "../transcript/composer-fleet";
  import ActivityStream, {
    type ActivityLine,
    type ActivityPiece,
  } from "./ActivityStream.svelte";

  let {
    projectId,
    taskId,
    comments,
    history,
    historyProblem,
    rereadHistory,
    reaches,
    oncomment,
  }: {
    /** Its project, whose Caw its waiting comments may wait on. */
    projectId: string;
    /** The task's id: its skeleton keeps the shape this task's activity last took. */
    taskId: string;
    comments: TaskComment[];
    /** Its file's commits, oldest first; null while they are read. */
    history: TaskHistoryEvent[] | null;
    /** Why the history did not read, in the hub's words; the comments still stand. */
    historyProblem: string | null;
    /** Reads the history again. */
    rereadHistory: () => unknown;
    /**
     * Where your comment goes past the file: `live`, the working session
     * (by its name) reads it; `resumes`, its last session continues or a
     * new one starts; null, it waits in the file for the next brief.
     */
    reaches: { kind: "live"; session: string } | { kind: "resumes" } | null;
    /** Writes the comment; throws the hub's refusal. */
    /** A comment's words and its id, which this box chooses (`sendComment`). */
    oncomment: (text: string, id: string) => Promise<void>;
  } = $props();

  let only = $state<"all" | "comments">("all");

  /** Your comment, in the session Composer at the stream's foot. */
  const commentDraft = new ComposerDraft();
  let commenting = $state(false);
  let commentRefused = $state("");
  /** The comment never reached the hub: its line offers Send again. */
  let commentAgain = $state(false);
  /** What the Composer stands over its foot: its box holds that much room. */
  let commentFoot = $state(0);
  /** The comment goes; a refusal puts the words back with the hub's reason over them. */
  /** The words a comment that did not go through carried, and its id: the same words again are the same comment. */
  let unsent: SentWords | null = null;
  async function sendComment(text: string) {
    commenting = true;
    commentRefused = "";
    commentAgain = false;
    unsent = idForWords(unsent, text);
    try {
      await oncomment(text, unsent.id);
      unsent = null;
    } catch (error) {
      commentDraft.restore(text);
      commentAgain = unreachable(error);
      commentRefused = commentAgain
        ? "Your comment may not have gone: the hub didn't answer. Your words are back in the field. Send again once the hub answers, and it goes once."
        : failureWords(error);
    } finally {
      commenting = false;
    }
  }

  const who = (name: string) => (name === "you" ? "You" : name);

  /** The hub's commit verbs (tasks.ts: `update priority, labels`, `tick td-2`), said as done. */
  const DONE: Record<string, string> = {
    update: "changed",
    tick: "ticked",
    untick: "unticked",
    add: "added",
    reword: "reworded",
  };
  const VERB = /^(update|tick|untick|add|reword)\b/u;
  const done = (what: string) =>
    what.replace(VERB, (verb) => DONE[verb] ?? verb);

  /** A commit, said as what it did. */
  function changeOf(event: TaskHistoryEvent): string {
    const why = event.reason ? `: ${event.reason}` : "";
    switch (event.kind) {
      case "created":
        return event.stage
          ? `made the task in ${stageLabel(event.stage.to)}${why}`
          : `made the task${why}`;
      case "moved":
        return event.stage?.from
          ? `moved it from ${stageLabel(event.stage.from)} to ${stageLabel(event.stage.to)}${why}`
          : `moved it to ${stageLabel(event.stage?.to ?? "")}${why}`;
      case "archived":
        return "archived it";
      case "unarchived":
        return "took it out of the archive";
      case "renamed":
        return "renamed its file";
      case "deleted":
        return "deleted its file";
      case "edited":
        return `edited the file by hand${why}`;
      case "changed":
      case "commented":
      case "comment_edited":
        break;
    }
    return `${done(event.what)}${why}`;
  }

  /** History runs longer than three fold; comments always stand. */
  function piecesOf(lines: ActivityLine[]): ActivityPiece[] {
    const pieces: ActivityPiece[] = [];
    let run: ActivityLine[] = [];
    const flush = () => {
      // @limit asked: cawco:decision/4a2d30bd-1d73-4788-b9f1-1834866eeb2f/rows
      if (run.length > 3) {
        pieces.push({ kind: "fold", key: `fold-${run[0].key}`, lines: run });
      } else {
        for (const line of run) {
          pieces.push({ kind: "one", line });
        }
      }
      run = [];
    };
    for (const line of lines) {
      if (line.kind === "change") {
        run.push(line);
      } else {
        flush();
        pieces.push({ kind: "one", line });
      }
    }
    flush();
    return pieces;
  }

  const said = $derived.by<ActivityLine[]>(() => {
    // Two by one author in one millisecond: the later counts up.
    const seen = new Map<string, number>();
    return comments.map((comment) => {
      const key = `comment-${comment.at}-${comment.author.name}`;
      const twins = seen.get(key) ?? 0;
      seen.set(key, twins + 1);
      return {
        kind: "comment",
        key: twins ? `${key}-${twins}` : key,
        at: comment.at,
        who: comment.via ? comment.via.author.login : who(comment.author.name),
        text: comment.text,
        via: comment.via,
        waits: comment.waits ?? null,
      };
    });
  });
  /**
   * The stream in the history's own order. The hub writes each comment as
   * its own commit (`commented`), oldest first as the comments are, so each
   * comment stands where its commit does: a commit's time is whole seconds
   * and a comment's is not, so their times alone would mis-order a comment
   * and a change made in the same second. Comments past the last commented
   * commit (written after the history was read) follow it.
   */
  const stream = $derived.by<ActivityLine[]>(() => {
    const waiting = [...said];
    const lines: ActivityLine[] = [];
    for (const event of history ?? []) {
      if (event.kind === "commented") {
        const next = waiting.shift();
        if (next) {
          lines.push(next);
        }
      } else {
        lines.push({
          kind: "change",
          key: event.commit,
          at: event.at,
          who: who(event.actor.name),
          text: changeOf(event),
        });
      }
    }
    return [...lines, ...waiting];
  });
  const pieces = $derived(
    only === "comments"
      ? said.map((line): ActivityPiece => ({ kind: "one", line }))
      : piecesOf(stream)
  );
</script>

<section data-slot="activity" class="flex flex-col gap-items">
  <div class="flex items-end gap-items">
    <h3 class={sectionHeadVariants({ inset: "flush", class: "flex-auto" })}>
      Activity
    </h3>
    <Choice
      label="Show"
      onchange={(next) => {
        only = next;
      }}
      options={[
        { value: "all", label: "All" },
        { value: "comments", label: "Comments" },
      ]}
      value={only}
    />
  </div>
  {#if only === "all"}
    <RowFault reads again={rereadHistory} reason={historyProblem} />
  {/if}
  <SkeletonOf
    label={waitWords.activity}
    loading={history === null && historyProblem === null && only === "all"}
    bones={tasksActivityBones}
    empty={tasksActivityEmptyBones}
    place={`tasks:activity:${taskId}`}
    typical={{ count: 3 }}
  >
    <ActivityStream
      empty={only === "comments"
        ? "No comments yet."
        : "Nothing has happened yet."}
      {pieces}
      {projectId}
    />
  </SkeletonOf>
  <div data-slot="composer" class="flex flex-col gap-inside">
    <!-- The session Composer, words only; it stands on this box's foot
         (Composer .dock), the box as tall as what it stands. The dock
         rises by the screen's bottom inset, so the box holds it too
         (--safe-bottom is set only where data-safe-bottom is). -->
    <div
      data-slot="task-activity-field"
      class="relative w-full"
      data-safe-bottom
      style:block-size="calc({commentFoot}px + var(--spacing) * 4 +
      var(--safe-bottom))"
    >
      <Composer
        fleet={composerFleet}
        agentName={reaches?.kind === "live" ? reaches.session : "The task"}
        attach={false}
        draft={commentDraft}
        onfoot={(foot) => {
          commentFoot = foot.stack;
        }}
        onstop={() => undefined}
        onsubmit={(text) => {
          detach(sendComment(text), "sendComment");
        }}
        placeholder="Add a comment…"
        sendAgain={commentAgain}
        sendError={commentRefused}
        sending={commenting}
      />
    </div>
    {#if reaches?.kind === "live"}
      <p class="type-meta text-tx-2">
        {reaches.session} is working on this task and reads your comment now.
      </p>
    {:else if reaches?.kind === "resumes"}
      <p class="type-meta text-tx-2">
        Your comment picks the work up again: its last session continues, or a
        new session starts on it.
      </p>
    {/if}
  </div>
</section>
