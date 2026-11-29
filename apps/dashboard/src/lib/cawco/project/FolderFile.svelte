<script lang="ts">
  /**
   * A file of the project's folder on the hub, at its address on the
   * project page (`?file=<path>`, folderFileHref), opened in the file card
   * (files/viewer/FileViewer): drawn as what it is, whatever it is. A Caw
   * reply's chips, a report's file chips, Configure's project delegate
   * types and a task's attached files link to it. It opens in the page
   * (The Open Page Rule): the card beside the view on a desk, its own page
   * with Back under 900px.
   *
   * The card reads nothing itself; this reads the folder for it, which
   * only the hub reads: the file's bytes (`/folder/raw`, a workbook served
   * calculated), its words when it is text (`/folder/file`, which refuses
   * a file that is not text: the card then shows what it can of it), its
   * copies (`/folder/history`, each a commit in the folder's git), a copy
   * brought back (`/folder/restore`), and an Office edit
   * (`/folder/office-edit`: a cell, a tracked change, a comment, a slide's
   * line, made on the hub by Paper's packages and committed as the
   * person's), after each of which the copies and the file are read again
   * (`version`). A path the hub refuses says so in the hub's words.
   */
  import type { OfficeEdit } from "@cawco/core/file-viewer";
  import { fileCardWords } from "@cawco/core/words/file-viewer";
  import { filesWords } from "@cawco/core/words/files";
  import { untrack } from "svelte";
  import { hub } from "#lib/platform/hub.js";
  import {
    failureWords,
    hubAsk,
    hubData,
    hubRefusal,
  } from "#lib/platform/hub-read.js";
  import FileViewer from "../files/viewer/FileViewer.svelte";
  import type { FileCopies } from "../files/viewer/file-viewer";
  import { folderRawFile } from "../project-tasks";

  let {
    projectId,
    path,
    onclose,
    page,
    reviewShown = false,
  }: {
    projectId: string;
    path: string;
    /** Close on a desk; Back on a phone. */
    onclose: () => void;
    /** Under 900px: the file is its own page, with Back to `backTo` (the view's name, Back's tooltip and accessible name), not a card beside the view. */
    page?: { backTo: string };
    /** A Word document's review pane stands open as it opens. */
    reviewShown?: boolean;
  } = $props();

  let reviewOpen = $state(untrack(() => reviewShown));

  /** The folder's author name for the person (hub project-folder.ts `YOU`). */
  const PERSON = "you";

  /** Bumped by a restore: the file is read again. */
  let version = $state(0);
  let copies = $state<FileCopies>({ state: "reading" });

  const source = $derived(folderRawFile(projectId, path));

  const readText = async (): Promise<string | null> => {
    const asked = await hubAsk(
      hub.api.projects({ id: projectId }).folder.file.get({ query: { path } })
    );
    if (asked.ok) {
      return asked.value.content;
    }
    if (asked.refused.response.status === 415) {
      return null;
    }
    throw hubRefusal(asked.refused, filesWords.notReadThen(path));
  };

  /** The file's copies as the folder's git holds them, newest first. */
  const readCopies = async (pid: string, at: string): Promise<FileCopies> => {
    try {
      const history = await hubData(
        hub.api
          .projects({ id: pid })
          .folder.history.get({ query: { path: at } })
      );
      return {
        state: "read",
        copies: history.commits.map((one) => ({
          sha: one.sha,
          at: one.date,
          by: one.author === PERSON ? fileCardWords.you : one.author,
          subject: one.message,
        })),
      };
    } catch (error) {
      return { state: "unread", why: failureWords(error) };
    }
  };

  $effect(() => {
    const pid = projectId;
    const at = path;
    copies = { state: "reading" };
    let live = true;
    readCopies(pid, at).then((read) => {
      if (live) {
        copies = read;
      }
    });
    return () => {
      live = false;
    };
  });

  const restore = async (sha: string) => {
    await hubData(
      hub.api.projects({ id: projectId }).folder.restore.post({ path, sha })
    );
    version += 1;
    copies = await readCopies(projectId, path);
  };

  /** A deck's editable lines, as the hub reads them with Paper. */
  const readSlideText = async () =>
    (
      await hubData(
        hub.api
          .projects({ id: projectId })
          .folder["office-text"].get({ query: { path } })
      )
    ).slides;

  const edit = async (asked: OfficeEdit) => {
    await hubData(
      hub.api
        .projects({ id: projectId })
        .folder["office-edit"].post({ path, edit: asked })
    );
    version += 1;
    copies = await readCopies(projectId, path);
  };
</script>

<FileViewer
  {copies}
  {onclose}
  onEdit={edit}
  onrestore={restore}
  {page}
  {path}
  {projectId}
  {readSlideText}
  {readText}
  {source}
  {version}
  bind:reviewOpen
/>
