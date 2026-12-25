<script lang="ts">
  /**
   * A file of the project's folder on the hub, at its address on the
   * project page (`?file=<path>`, folderFileHref), opened in the file viewer
   * (files/viewer/FileViewer) as what it is. A Caw reply's chips, a report's
   * file chips, Configure's project delegate types, a task's outputs and its
   * attached files link to it. It opens in the page (The Open Page Rule):
   * the card beside the view on a desk, its own page with Back under 900px.
   *
   * The viewer reads nothing itself; this reads the folder for it, which
   * only the hub reads: the file's bytes, as it stands or as an older copy
   * left them, its copies (each a commit in the folder's git), a copy
   * brought back, and an Office edit, made on the hub and committed as the
   * person's. A file someone else changes meanwhile is read again where the
   * person stands in it, once nothing they typed waits to be saved.
   */
  import type { OfficeEdit } from "@cawco/core/office-edit";
  import { fileCardWords } from "@cawco/core/words/file-viewer";
  import { untrack } from "svelte";
  import { hub } from "#lib/platform/hub.js";
  import { failureWords, hubData } from "#lib/platform/hub-read.js";
  import { track } from "#lib/platform/track.js";
  import FileViewer from "../files/viewer/FileViewer.svelte";
  import type { FileCopies, FilePlace } from "../files/viewer/file-viewer";
  import { folderFileSource } from "../project-tasks";
  import { tickersStore } from "../stores/tickers.svelte";

  let {
    projectId,
    path,
    onclose,
    page,
  }: {
    projectId: string;
    path: string;
    /** Close on a desk; Back on a phone. */
    onclose: () => void;
    /** Under 900px: the file is its own page, with Back to `backTo` (the view's name, Back's tooltip and accessible name), not a card beside the view. */
    page?: { backTo: string };
  } = $props();

  /** The folder's author name for the person (hub project-folder.ts `YOU`). */
  const PERSON = "you";

  let copies = $state.raw<FileCopies>({ state: "reading" });
  /** The older copy on show; null: the file as it stands. */
  let older = $state<string | null>(null);
  let place = $state<FilePlace>({});
  let historyOpen = $state(false);
  /** The file as it stood when it was read ({@link standing}): another, and it is read again. */
  let readAs = $state<string | null>(null);
  let version = $state(0);

  const folder = $derived(hub.api.projects({ id: projectId }).folder);
  const source = $derived(folderFileSource(projectId, path, older));

  /** The file's copies as the folder's git holds them, newest first. */
  const readCopies = async (): Promise<FileCopies> => {
    try {
      const history = await hubData(folder.history.get({ query: { path } }));
      return {
        state: "read",
        copies: history.commits.map((one) => ({
          sha: one.sha,
          at: one.date,
          by: one.author === PERSON ? fileCardWords.you : one.author,
          subject: one.message,
        })),
        more: history.more,
        // None: a folder stands at the path now, and no file.
        stands: history.stands ?? { kind: "gone" },
      };
    } catch (error) {
      return { state: "unread", why: failureWords(error) };
    }
  };

  // Read as it opens, as History does (a session at work on the file writes
  // it with no word to the hub), and each time the hub says the project
  // changed.
  $effect(() => {
    track(historyOpen);
    track(tickersStore.tasksChangedOf(projectId));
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

  /** Which the file as it stands is: its newest copy, or when it was last written while it is in none. */
  const standing = $derived.by(() => {
    if (copies.state !== "read") {
      return null;
    }
    const { stands } = copies;
    return stands.kind === "unsaved"
      ? stands.at
      : (copies.copies[0]?.sha ?? null);
  });

  // The file changed since it was read: it is read again, once nothing typed
  // waits to be saved in it.
  $effect(() => {
    const now = standing;
    if (now === null || now === readAs || (place.typing ?? 0) > 0) {
      return;
    }
    untrack(() => {
      if (readAs !== null) {
        version += 1;
      }
      readAs = now;
    });
  });

  const restore = async (sha: string) => {
    await hubData(folder.restore.post({ path, sha }));
    older = null;
    copies = await readCopies();
  };

  /** The words an edit can change, as the hub reads them. */
  const readText = () =>
    hubData(folder["office-text"].get({ query: { path } }));

  const edit = async (asked: OfficeEdit, read: string) => {
    await hubData(folder["office-edit"].post({ path, read, edit: asked }));
    copies = await readCopies();
  };
</script>

<FileViewer
  {copies}
  {older}
  {onclose}
  onEdit={edit}
  onolder={(sha) => {
    older = sha;
  }}
  onrestore={restore}
  {page}
  {path}
  {readText}
  {source}
  {version}
  bind:historyOpen
  bind:place
/>
