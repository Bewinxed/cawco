<script lang="ts">
  /**
   * The file card's live seam (FileViewer.stories.ts): the card as the
   * project page stands it beside the view on a desk, its own page under
   * 900px, over a deal folder's files (file-viewer-fixture). History lists
   * the file's copies; Restore brings one back after the store's wait, as
   * the folder's restore would, and the file is read again. Where the deck's
   * two copies were kept, Keep both and Restore that copy settle it.
   *
   * Edits go through the mock store as the folder's would: a cell saved
   * from the formula bar, a change accepted or rejected, a comment
   * resolved or a slide's line saved waits the store's wait, then lands as
   * the newest copy, by you, and the file is read again where the person
   * stood. The store holds no Office tools, so the file reads back as its
   * fixture: the edit's own words land only in History. With `refuse` set,
   * the store refuses every edit in the words the hub refuses that file's
   * with (file-viewer-fixture `EDIT_REFUSALS`).
   */
  import type { OfficeEdit } from "@cawco/core/office-edit";
  import { officeEditWords } from "@cawco/core/words/file-viewer";
  import { MediaQuery } from "svelte/reactivity";
  import FileViewer from "./FileViewer.svelte";
  import type { FileClash, FileCopies } from "./file-viewer";
  import {
    EDIT_REFUSALS,
    editSubject,
    FILES,
    type FixtureFile,
    fixtureCopies,
    fixtureSource,
    fixtureWords,
    KEPT_COPY,
  } from "./file-viewer-fixture";

  let {
    file = "document",
    stored = false,
    clash = false,
    history = false,
    refuse = false,
    unsaved = false,
  }: {
    /** The file opened. */
    file?: FixtureFile;
    /** The workbook could not be calculated, so it is served as stored. */
    stored?: boolean;
    /** Two copies of the file were kept side by side. */
    clash?: boolean;
    /** History opens with the card. */
    history?: boolean;
    /** The store refuses every edit. */
    refuse?: boolean;
    /** A session is at work on the file and has saved no copy of it yet. */
    unsaved?: boolean;
  } = $props();

  /** The store's wait before it answers a restore. */
  const WAIT_MS = 700;
  const narrow = new MediaQuery("max-width: 899px");

  /** What the mock store holds, by file: the copies after a restore, a restore's round, the clash settled. */
  let restored = $state<Partial<Record<FixtureFile, FileCopies>>>({});
  let version = $state(0);
  /** The older copy on show. */
  let older = $state<string | null>(null);
  let settled = $state<Partial<Record<FixtureFile, boolean>>>({});

  const copies = $derived(restored[file] ?? fixtureCopies(file, unsaved));
  const wait = () => new Promise((done) => setTimeout(done, WAIT_MS));

  /** The file's name, as a commit names it. */
  const named = $derived(FILES[file].path.split("/").at(-1) ?? "");

  const onEdit = async (edit: OfficeEdit) => {
    await wait();
    if (refuse) {
      throw new Error(EDIT_REFUSALS[file] ?? officeEditWords.stale);
    }
    const all = copies.state === "read" ? copies.copies : [];
    restored[file] = {
      state: "read",
      more: false,
      stands: { kind: "saved" },
      copies: [
        {
          sha: `e${version}`.padEnd(40, "0"),
          at: new Date().toISOString(),
          by: "you",
          subject: editSubject(edit, named),
        },
        ...all,
      ],
    };
    version += 1;
  };

  const onrestore = async (sha: string) => {
    await wait();
    const all = copies.state === "read" ? copies.copies : [];
    const back = all.find((one) => one.sha === sha);
    if (back) {
      restored[file] = {
        state: "read",
        more: false,
        stands: { kind: "saved" },
        copies: [
          {
            ...back,
            sha: `${sha.slice(0, 8)}r${version}`.padEnd(40, "0"),
            at: new Date().toISOString(),
            by: "you",
            subject: `Bring back ${FILES[file].path} as it was in ${sha.slice(0, 8)}`,
          },
          ...all,
        ],
      };
    }
    version += 1;
    older = null;
  };

  const kept = $derived<FileClash | undefined>(
    clash && !settled[file]
      ? {
          ...KEPT_COPY,
          onkeep: async () => {
            await wait();
            settled[file] = true;
          },
          onrestore: async () => {
            await wait();
            settled[file] = true;
            version += 1;
          },
        }
      : undefined
  );
</script>

<div
  class="flex h-dvh min-h-0 w-full flex-col ground-here p-inset max-desk:p-0"
>
  <FileViewer
    clash={kept}
    {copies}
    historyOpen={history}
    {older}
    onolder={(sha) => {
      older = sha;
    }}
    onclose={() => undefined}
    {onEdit}
    {onrestore}
    page={narrow.current ? { backTo: "Northwind" } : undefined}
    path={FILES[file].path}
    readText={fixtureWords(file)}
    source={fixtureSource(file, stored)}
    {version}
  />
</div>
