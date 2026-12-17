/**
 * One reading of a session's changes: the files in the tree's order, what
 * the filter and the search leave of them, which stand folded, and which
 * one the person is at. The tree (ChangesTree) and the diffs (ChangesDiffs)
 * both draw from it, so neither knows the other.
 */
import { detach } from "@cawco/core/detach";
import type { FolderChangedFile } from "@cawco/core/session/controls";
import { SvelteMap } from "svelte/reactivity";
import { failureWords } from "#lib/platform/hub-read.js";
import { toast } from "#lib/platform/toasts.js";
import {
  type ChangesFilter,
  type FileRow,
  hasLines,
  isFiltering,
  matchesPath,
  NO_FILTER,
  startsFolded,
  treeRows,
  typeOf,
} from "./changed-files";
import { changesOf, isViewed, markViewed } from "./changes.svelte";
import type { ChangesLibrary } from "./changes-library";

const NONE: FolderChangedFile[] = [];

/** Files as the tree holds them: each row's own path to its file, in the order the rows stand. */
export type TreeRows = ReadonlyMap<string, FolderChangedFile>;

export class ChangesReview {
  readonly #instanceId: () => string;
  readonly #library: ChangesLibrary;
  /** What the filter leaves out. */
  filter = $state.raw<ChangesFilter>(NO_FILTER);
  /** What the search field holds: it narrows the tree alone. */
  query = $state("");
  /** The file the diffs stand at: the one under the pinned head. */
  current = $state<string | null>(null);
  /** The file whose head the person last pressed: it alone moves as it changes; every other head is drawn as it is. */
  acted = $state<string | null>(null);
  /** The files the person folded or unfolded, as each stood then. */
  readonly #folds = new SvelteMap<
    string,
    { digest: string; folded: boolean }
  >();

  constructor(instanceId: () => string, library: ChangesLibrary) {
    this.#instanceId = instanceId;
    this.#library = library;
  }

  /** Every file changed. */
  readonly #changed = $derived.by(() => {
    const change = changesOf(this.#instanceId())?.change;
    return change?.repo === true ? change.files : NONE;
  });
  readonly #byPath = $derived(
    new Map(this.#changed.map((file) => [file.path, file]))
  );
  /** The files the filter leaves, as the tree holds them. */
  readonly #left = $derived(
    this.#rowsOf(this.#changed.filter((file) => this.#passes(file)))
  );
  /** The files the filter leaves, in the tree's order: the order their diffs stand in. */
  readonly shown = $derived([...this.#left.values()]);
  /** The tree's rows: what the filter and the search leave. */
  readonly rows = $derived.by((): TreeRows => {
    const query = this.query.trim();
    return query === ""
      ? this.#left
      : this.#rowsOf(this.shown.filter(({ path }) => matchesPath(path, query)));
  });
  /** How each file is named, in the tree and over its diff. */
  readonly #names = $derived(treeRows(this.shown.map(({ path }) => path)));
  readonly filtering = $derived(isFiltering(this.filter));
  readonly totals = $derived(
    this.#changed.reduce(
      (sum, file) => ({
        added: sum.added + (file.added ?? 0),
        files: sum.files + 1,
        removed: sum.removed + (file.removed ?? 0),
        viewed: sum.viewed + (this.isViewed(file) ? 1 : 0),
      }),
      { added: 0, files: 0, removed: 0, viewed: 0 }
    )
  );
  /** What happened to the files, each with how many, for the filter. */
  readonly statuses = $derived(
    countsOf(this.#changed.map(({ status }) => status))
  );
  /** The files' types, each with how many, most first, for the filter. */
  readonly types = $derived(
    countsOf(this.#changed.map(({ path }) => typeOf(path)))
  );

  /** `files` as the tree holds them, in its own order. */
  #rowsOf(files: readonly FolderChangedFile[]): TreeRows {
    const named = treeRows(files.map(({ path }) => path));
    const byRow = new Map(
      files.flatMap((file) => {
        const row = named.get(file.path)?.row;
        return row === undefined ? [] : [[row, file] as const];
      })
    );
    const ordered = this.#library.prepareFileTreeInput([...byRow.keys()], {
      flattenEmptyDirectories: true,
    }).paths;
    return new Map(
      ordered.flatMap((row) => {
        const file = byRow.get(row);
        return file ? [[row, file] as const] : [];
      })
    );
  }

  #passes(file: FolderChangedFile): boolean {
    const { hiddenStatuses, hiddenTypes, hideViewed } = this.filter;
    return !(
      hiddenStatuses.has(file.status) ||
      hiddenTypes.has(typeOf(file.path)) ||
      (hideViewed && this.isViewed(file))
    );
  }

  fileAt(path: string | null): FolderChangedFile | undefined {
    return path === null ? undefined : this.#byPath.get(path);
  }

  /** What `file`'s head calls it: its name, after its folder's where the two are one row of the tree, and the folder over that. */
  namesOf(file: FolderChangedFile): Pick<FileRow, "folder" | "name"> {
    return this.#names.get(file.path) ?? { folder: "", name: file.path };
  }

  isViewed(file: FolderChangedFile): boolean {
    return isViewed(this.#instanceId(), file);
  }

  /** Whether a file's diff is away: always where it has no lines; else as the person left it while it holds the same, else as it starts, a viewed one folded. */
  isFolded(file: FolderChangedFile): boolean {
    if (!hasLines(file)) {
      return true;
    }
    const own = this.#folds.get(file.path);
    return own?.digest === file.digest
      ? own.folded
      : this.isViewed(file) || startsFolded(file);
  }

  fold(file: FolderChangedFile, folded: boolean): void {
    this.acted = file.path;
    this.#folds.set(file.path, { digest: file.digest, folded });
  }

  foldAll(folded: boolean): void {
    this.acted = null;
    for (const { path, digest } of this.shown) {
      this.#folds.set(path, { digest, folded });
    }
  }

  /** Marks a file viewed, which folds it, or not, which opens it again. */
  view(file: FolderChangedFile, viewed: boolean): void {
    this.fold(file, viewed);
    detach(
      markViewed(this.#instanceId(), file, viewed).catch((error: unknown) => {
        this.fold(file, !viewed);
        toast.error(failureWords(error));
      }),
      "mark a file viewed"
    );
  }
}

/** Each of `values` with how many times it stands there, most first. */
function countsOf<T extends string>(values: readonly T[]): [T, number][] {
  const counts = new Map<T, number>();
  for (const value of values) {
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1]);
}
