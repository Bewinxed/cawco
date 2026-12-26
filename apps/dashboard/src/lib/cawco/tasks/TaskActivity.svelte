<script lang="ts">
  import type { Said } from "@cawco/core/comments/model";
  import { detach } from "@cawco/core/detach";
  import { commentEntry, commentParts } from "@cawco/core/task-comment-files";
  import { commentWords } from "@cawco/core/words/comments";
  import { waitWords } from "@cawco/core/words/waits";
  import { untrack } from "svelte";
  /**
   * A task's activity: what was said about it (its `## Comments`) and what
   * happened to it (its file's history, task-history.ts), in one stream,
   * oldest first. A run of more than three history lines folds to "N
   * changes"; All · Comments narrows it to what was said. A comment's own
   * commit is the comment, so it is not said twice.
   *
   * The composer comes last, the one a page's comments are written in
   * (CommentComposer). Your comment goes where the hub sends it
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
  import CommentComposer from "../preview/CommentComposer.svelte";
  import { type HeldDraft, holdBox } from "../preview/comment-drafts.svelte";
  import RowFault from "../RowFault.svelte";
  import { type Reader, readerSkills } from "../reader-skills.svelte";
  import { setSkills, skillsOf } from "../skill-chips";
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
     * (`id`, by its name) reads it; `resumes`, its last session continues or a
     * new one starts; null, it waits in the file for the next brief.
     */
    reaches:
      | { id: string; kind: "live"; session: string }
      | { kind: "resumes" }
      | null;
    /** Writes the comment said, under the id this box chooses for it (`sendComment`); throws the hub's refusal. */
    oncomment: (said: Said, id: string) => Promise<void>;
  } = $props();

  let only = $state<"all" | "comments">("all");

  /** Who reads what you write next: the attempt at work on it, else whichever session of the project takes it. */
  const reader = $derived<Reader>(
    reaches?.kind === "live" ? { session: reaches.id } : { project: projectId }
  );
  const heardSkills = $derived(skillsOf(readerSkills(reader)));
  setSkills(() => heardSkills);

  /** Your comment on this task, kept across a reload as a page's is. */
  let held = $state.raw<HeldDraft | null>(null);
  /** Its box's name, one value however often the task is read again. */
  const box = $derived(`task-comment:${projectId}:${taskId}`);
  $effect.pre(() => {
    const named = box;
    const mine = untrack(() => holdBox(named));
    held = mine;
    return () => mine.release();
  });
  let commenting = $state(false);
  let commentRefused = $state("");
  /** The comment never reached the hub: its line offers Send again. */
  let commentAgain = $state(false);
  /** What a comment that did not go through said, and its id: the same again is the same comment. */
  let unsent: SentWords | null = null;
  /** The comment goes; a refusal puts all of it back, with the hub's reason over it. */
  async function sendComment({ draft, keeping }: HeldDraft, comment: Said) {
    commenting = true;
    commentRefused = "";
    commentAgain = false;
    unsent = idForWords(
      unsent,
      commentEntry(comment.text, comment.attachments)
    );
    try {
      await oncomment(comment, unsent.id);
      unsent = null;
      draft.settle();
      keeping.end();
    } catch (error) {
      if (draft.unsent) {
        draft.fill(draft.unsent);
        draft.settle();
      }
      commentAgain = unreachable(error);
      commentRefused = commentAgain
        ? "Your comment may not have gone: the hub didn't answer. It's back in the field. Send again once the hub answers, and it goes once."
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
        // One written elsewhere is its author's text whole, its lists its own.
        ...(comment.via
          ? { text: comment.text, attachments: [] }
          : {
              text: commentParts(comment.text).words,
              attachments: commentParts(comment.text).attachments,
            }),
        yours: comment.author.mover === "you",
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
    {#if held}
      {const mine = $derived(held)}
      <CommentComposer
        action="Comment"
        draft={mine.draft}
        onchange={() => mine.keeping.changed()}
        onsubmit={(said) => {
          detach(sendComment(mine, said), "sendComment");
        }}
        placeholder={commentWords.taskHint}
        sendAgain={commentAgain}
        sendError={commentRefused}
        sending={commenting}
        to={reader}
      />
    {/if}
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
