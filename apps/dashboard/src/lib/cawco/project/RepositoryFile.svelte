<script lang="ts">
  /**
   * A file of the project's repository, as it landed, at its address on the
   * project page (`?file=<path>&in=repository`, core `repositoryFileHref`),
   * opened in the file viewer: a task that asks which of two kept copies
   * goes on links to both. Read on a machine with a checkout of the project
   * (hub file-history.ts): its bytes, its copies (each a commit on the
   * landed branch), and a copy brought back, committed there and pushed.
   *
   * Where two people changed it and both copies were kept, it says so while
   * the task that asks stands open: Keep both leaves the files and settles
   * the task, Restore that copy puts the other in this one's place first.
   */
  import type { FileToucher } from "@cawco/core/file-history";
  import { KEPT_BOTH_FIELD, keptFieldPaths } from "@cawco/core/kept-both";
  import { fileCardWords } from "@cawco/core/words/file-viewer";
  import { hub } from "#lib/platform/hub.js";
  import { hubFile } from "#lib/platform/hub-file.js";
  import { failureWords, hubData } from "#lib/platform/hub-read.js";
  import { track } from "#lib/platform/track.js";
  import FileViewer from "../files/viewer/FileViewer.svelte";
  import type {
    FileClash,
    FileCopies,
    FileSource,
  } from "../files/viewer/file-viewer";
  import type { TaskSummary } from "../project-tasks";

  let {
    projectId,
    path,
    tasks,
    onsettled,
    onclose,
    page,
  }: {
    projectId: string;
    path: string;
    /** The project's tasks, among them any that asks which copy goes on. */
    tasks: readonly TaskSummary[];
    /** The task that asked is answered: it moves to done. */
    onsettled: (taskId: string) => Promise<void>;
    /** Close on a desk; Back on a phone. */
    onclose: () => void;
    /** Under 900px: its own page, with Back to `backTo`. */
    page?: { backTo: string };
  } = $props();

  let copies = $state.raw<FileCopies>({ state: "reading" });
  let older = $state<string | null>(null);
  let version = $state(0);
  /** Who made the other kept copy. */
  let copyBy = $state<string | null>(null);

  const project = $derived(hub.api.projects({ id: projectId }));
  const source = $derived.by((): FileSource => {
    const route = project["repository-file"];
    const at = older === null ? { path } : { path, sha: older };
    return {
      file: hubFile(route, at),
      view: hubFile(route, { ...at, view: true }),
    };
  });

  /** Who made a copy, as the viewer names them. */
  const named = (by: FileToucher): string => {
    switch (by.kind) {
      case "person":
        return fileCardWords.you;
      case "session":
        return by.title ?? fileCardWords.someone;
      case "other":
        return by.name;
      default:
        return by satisfies never;
    }
  };

  const readCopies = async (): Promise<FileCopies> => {
    try {
      const history = await hubData(
        project["file-history"].get({ query: { path } })
      );
      return {
        state: "read",
        copies: history.copies.map(({ at, by, sha, subject }) => ({
          at,
          by: named(by),
          sha,
          subject,
        })),
        more: history.more,
        // The file as it landed is its newest copy.
        stands: { kind: "saved" },
      };
    } catch (error) {
      return { state: "unread", why: failureWords(error) };
    }
  };
  $effect(() => {
    track(path);
    let live = true;
    readCopies().then((read) => {
      if (live) {
        copies = read;
      }
    });
    return () => {
      live = false;
    };
  });

  /** The task that asks which of this file's two copies goes on, and the other's path. */
  const asked = $derived.by(() => {
    for (const task of tasks) {
      const pair = keptFieldPaths(task.fields[KEPT_BOTH_FIELD] ?? "");
      if (
        pair?.path === path &&
        task.kind !== "done" &&
        task.kind !== "dropped"
      ) {
        return { copy: pair.copy, taskId: task.id };
      }
    }
    return null;
  });
  const other = $derived(asked?.copy ?? null);
  $effect(() => {
    const at = other;
    if (at === null) {
      return;
    }
    let live = true;
    hubData(
      project["file-history"].get({ query: { limit: 1, path: at } })
    ).then(
      ({ copies: [newest] }) => {
        if (live && newest) {
          copyBy = named(newest.by);
        }
      },
      () => undefined
    );
    return () => {
      live = false;
    };
  });

  const written = async () => {
    older = null;
    version += 1;
    copies = await readCopies();
  };
  const clash = $derived.by((): FileClash | undefined => {
    if (!asked) {
      return;
    }
    const { copy, taskId } = asked;
    return {
      by: copyBy ?? fileCardWords.someone,
      copy,
      onkeep: () => onsettled(taskId),
      onrestore: async () => {
        await hubData(project["file-replace"].post({ from: copy, path }));
        await written();
        await onsettled(taskId);
      },
    };
  });
</script>

<FileViewer
  {clash}
  {copies}
  {older}
  {onclose}
  onolder={(sha) => {
    older = sha;
  }}
  onrestore={async (sha) => {
    await hubData(project["file-restore"].post({ path, sha }));
    await written();
  }}
  {page}
  {path}
  {source}
  {version}
/>
