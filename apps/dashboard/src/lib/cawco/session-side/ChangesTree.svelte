<script lang="ts">
  /**
   * The changed files' tree: Pierre's FileTree, fed the rows the filter and
   * the search leave (changes-review.svelte.ts). A folder opens in place; a
   * file is taken to in the diffs (`onpick`). The row of the file the diffs
   * stand at is the one selected, and in view.
   *
   * A change small enough to take in at once stands open. A larger one
   * stands closed but for the folders down to the file the diffs stand at:
   * they open as the diffs reach it and close behind them, while a folder
   * the person opened stays.
   *
   * The tree reads the files and their marks as it draws, untracked: read
   * in the effect that draws it, every mark made the whole tree again. It is
   * told of each change through its own model instead.
   */
  import { sessionSideWords as words } from "@cawco/core/words/session-side";
  import type { FileTree, GitStatusEntry } from "@pierre/trees";
  import { untrack } from "svelte";
  import type { Attachment } from "svelte/attachments";
  import { on } from "svelte/events";
  import { IsCoarsePointer } from "#lib/hooks/is-mobile.svelte.js";
  import type { ChangesLibrary } from "./changes-library";
  import type { ChangesReview } from "./changes-review.svelte";

  let {
    library,
    review,
    onpick,
  }: {
    library: ChangesLibrary;
    review: ChangesReview;
    /** A file was chosen: the diffs go to it. */
    onpick: (path: string) => void;
  } = $props();

  /** A change of this many files or fewer stands open whole. */
  const OPEN_WHOLE = 100;
  /** A row's height, in px: the compact row, and a finger's. */
  const ROW = { coarse: 44, fine: 28 } as const;
  const coarse = new IsCoarsePointer();

  /**
   * What the tree's own rows need that its variables don't say: a name in
   * the row's ink whatever happened to its file, which its letter says; no
   * mark on a folder, as every one here holds a change; a viewed file
   * stepped back; a deleted one struck through; room under the last row; and
   * a name cut at its end alone, where the tree would cut it in its middle
   * to keep its last letters.
   */
  const ROWS_CSS = `
    [data-item-git-status] > [data-item-section="content"] { color: inherit; }
    [data-item-contains-git-change] > [data-item-section="git"] { visibility: hidden; }
    [data-viewed] > [data-item-section="content"] { color: var(--trees-fg-muted); }
    [data-item-git-status="deleted"] > [data-item-section="content"] { text-decoration: line-through; }
    [data-truncate-priority] { display: inline; }
    [data-item-type="folder"] { font-weight: var(--trees-font-weight-regular); }
    [data-file-tree-virtualized-scroll="true"] { padding-block-end: var(--tree-foot); }
    @container not style(--scroll-round-block: scrolls) {
      [data-file-tree-virtualized-scroll="true"] { overscroll-behavior: contain; }
    }
  `;

  let tree = $state.raw<FileTree>();
  /** The folders opened to reach the file the diffs stand at: closed behind it. */
  let followed: string[] = [];
  /** The tree moves a folder itself: no hand did. */
  let moving = false;

  const rowOf = $derived(
    new Map([...review.rows].map(([row, { path }]) => [path, row]))
  );
  /** What each row says happened to its file; a change in place is every other row, and says nothing. */
  const marks = $derived(
    [...review.rows].flatMap(([path, { status }]): GitStatusEntry[] =>
      status === "modified" ? [] : [{ path, status }]
    )
  );
  const openWhole = $derived(
    review.query.trim() !== "" || review.rows.size <= OPEN_WHOLE
  );

  /** The folders down to `row`, outermost first, as the tree names them. */
  const foldersTo = (row: string): string[] => {
    const names = row.split("/").slice(0, -1);
    return names.map((_, at) => `${names.slice(0, at + 1).join("/")}/`);
  };

  const stand: Attachment<HTMLElement> = (box) => {
    const made = untrack(
      () =>
        new library.FileTree({
          paths: [...review.rows.keys()],
          flattenEmptyDirectories: true,
          flattenedSegmentsTruncation: "keep-last",
          getRowAttributes: ({ path }) => {
            const file = untrack(() => review.rows.get(path));
            return file && untrack(() => review.isViewed(file))
              ? { "data-viewed": "" }
              : undefined;
          },
          gitStatus: marks,
          icons: { colored: false, set: "minimal" },
          initialExpansion: openWhole ? "open" : "closed",
          itemHeight: coarse.current ? ROW.coarse : ROW.fine,
          labels: {
            gitStatusTitles: {
              added: words.status.added,
              deleted: words.status.deleted,
              renamed: words.status.renamed,
            },
          },
          nameTruncationPriority: "start",
          onExpandedChange: (path) => {
            if (!moving) {
              followed = followed.filter((one) => one !== path);
            }
          },
          stickyFolders: true,
          unsafeCSS: ROWS_CSS,
        })
    );
    untrack(() => made.render({ containerWrapper: box }));
    followed = [];
    tree = made;
    // The rows are the tree's own buttons, so a key on one is a click too.
    const off = on(box, "click", pressed);
    return () => {
      off();
      tree = undefined;
      // Its own clean-up leaves the element it made.
      const element = made.getFileTreeContainer();
      made.cleanUp();
      element?.remove();
    };
  };

  /** A row's press, the pointer's or the keyboard's: a file's is taken to. A press on the file it stands at takes the diffs back to its head. */
  const pressed = (event: MouseEvent) => {
    const row = event
      .composedPath()
      .find(
        (one): one is HTMLElement =>
          one instanceof HTMLElement && one.dataset.itemType === "file"
      );
    const file = review.rows.get(row?.dataset.itemPath ?? "");
    if (file) {
      onpick(file.path);
      // The tree took a press with a modifier as one more row chosen.
      follow(file.path);
    }
  };

  /** Opens `row`'s folders, closing those opened for the one before it. */
  function open(model: FileTree, row: string): void {
    moving = true;
    const down = foldersTo(row);
    for (const path of followed.filter((one) => !down.includes(one))) {
      const folder = model.getItem(path);
      if (folder && "collapse" in folder) {
        folder.collapse();
      }
    }
    const kept = followed.filter((one) => down.includes(one));
    const opened = down.filter((path) => {
      const folder = model.getItem(path);
      if (!(folder && "expand" in folder) || folder.isExpanded()) {
        return false;
      }
      folder.expand();
      return true;
    });
    followed = [...kept, ...opened];
    moving = false;
  }

  /** The row of file `path` is the one chosen, its folders open and itself in view. */
  function follow(path: string): void {
    const row = rowOf.get(path);
    const model = tree;
    if (!(model && row !== undefined)) {
      return;
    }
    open(model, row);
    for (const other of model.getSelectedPaths()) {
      if (other !== row) {
        model.getItem(other)?.deselect();
      }
    }
    const item = model.getItem(row);
    if (item && !item.isSelected()) {
      item.select();
    }
    model.scrollToPath(row, { focus: false, offset: "nearest" });
  }

  // The rows the tree was last given.
  let given: ReadonlyMap<string, unknown> | undefined;
  $effect(() => {
    const model = tree;
    const { rows } = review;
    if (!model) {
      given = undefined;
      return;
    }
    untrack(() => {
      if (given && given !== rows) {
        const paths = [...rows.keys()];
        followed = [];
        model.resetPaths(paths, {
          initialExpandedPaths: openWhole
            ? [...new Set(paths.flatMap(foldersTo))]
            : model.getExpandedPaths(),
        });
        model.setGitStatus(marks);
      }
      given = rows;
    });
  });

  // The file the diffs stand at, as they move and as the rows change.
  $effect(() => {
    const { current } = review;
    // biome-ignore lint/complexity/noVoid: read for its change alone
    void rowOf;
    if (tree && current !== null) {
      untrack(() => follow(current));
    }
  });

  // A mark made: the rows it stands on are drawn again.
  $effect(() => {
    // biome-ignore lint/complexity/noVoid: read for its change alone
    void review.totals.viewed;
    const model = tree;
    untrack(() => model?.render({}));
  });
</script>

{#key coarse.current}
  <div
    class="changes-tree min-h-0 flex-auto"
    data-slot="changes-tree"
    {@attach stand}
  ></div>
{/key}
