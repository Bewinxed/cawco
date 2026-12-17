/**
 * What a session's changed files are to its Changes: why one starts folded,
 * the row each takes in the tree, and which of them a filter and a search
 * leave.
 */
import type { FolderChangedFile } from "@cawco/core/session/controls";

/** A new file over this many lines starts folded. */
// @limit asked: cawco:artifact/23652cca-bf50-4a25-8299-a7d86029da98
const NEW_LINES = 40;
/** A changed file over this many changed lines starts folded. */
// @limit asked: cawco:artifact/23652cca-bf50-4a25-8299-a7d86029da98
const CHANGED_LINES = 200;

/** The files a package manager writes whole. */
const LOCKFILES: ReadonlySet<string> = new Set([
  "bun.lock",
  "bun.lockb",
  "Cargo.lock",
  "composer.lock",
  "flake.lock",
  "Gemfile.lock",
  "go.sum",
  "gradle.lockfile",
  "package-lock.json",
  "Package.resolved",
  "Pipfile.lock",
  "pnpm-lock.yaml",
  "Podfile.lock",
  "poetry.lock",
  "uv.lock",
  "yarn.lock",
]);

/** A name or a folder that says a tool writes the file, where the repository's own .gitattributes doesn't. */
const GENERATED =
  /\.generated\.|\.min\.(?:js|css)$|\.snap$|(?:^|\/)(?:dist|__snapshots__|Generated)\//u;

export const nameOf = (path: string): string =>
  path.slice(path.lastIndexOf("/") + 1);

/** The folder a path stands in, with no slash after it; empty at the root. */
const folderOf = (path: string): string =>
  path.slice(0, Math.max(0, path.lastIndexOf("/")));

/** What a file is where its lines are not read one by one; null for any other. */
export type FileKind = "binary" | "generated" | "lockfile";
export function kindOf(file: FolderChangedFile): FileKind | null {
  if (file.added === null || file.removed === null) {
    return "binary";
  }
  if (LOCKFILES.has(nameOf(file.path))) {
    return "lockfile";
  }
  return file.generated || GENERATED.test(file.path) ? "generated" : null;
}

/** Whether a file has lines to show: a binary one, one only moved and an empty one are their head alone. */
export const hasLines = ({ added, removed }: FolderChangedFile): boolean =>
  (added ?? 0) + (removed ?? 0) > 0;

/** Whether a file starts folded: what nobody reads line by line, and what is too long to pass at a glance. */
export function startsFolded(file: FolderChangedFile): boolean {
  if (kindOf(file) !== null || file.status === "deleted") {
    return true;
  }
  const lines = (file.added ?? 0) + (file.removed ?? 0);
  return lines > (file.status === "added" ? NEW_LINES : CHANGED_LINES);
}

/** A file's type as a filter names it: its extension with its dot, or none. */
export function typeOf(path: string): string {
  const name = nameOf(path);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot) : "";
}

/**
 * The slash inside a tree row that names a folder and the one file in it.
 * Trees (1.4.0) has a row for a chain of folders and none for a folder and
 * its file, so the two are one name to it, joined by a slash it does not
 * part paths at: the division slash, a thin space either side, as the house
 * face cuts it to stand between figures.
 */
const JOINED = "\u2009\u2215\u2009";

/** The folders of `paths` whose one change is one file: each is one row with it. */
function loneFolders(paths: readonly string[]): Set<string> {
  const files = new Map<string, number>();
  /** The folders holding another folder that holds a change. */
  const holding = new Set<string>();
  for (const path of paths) {
    const folder = folderOf(path);
    files.set(folder, (files.get(folder) ?? 0) + 1);
    let above = folderOf(folder);
    while (above !== "" && !holding.has(above)) {
      holding.add(above);
      above = folderOf(above);
    }
  }
  return new Set(
    [...files].flatMap(([folder, count]) =>
      folder !== "" && count === 1 && !holding.has(folder) ? [folder] : []
    )
  );
}

/** A changed file as its row in the tree and its head over the diffs name it. */
export interface FileRow {
  /** The folder it stands in, past what `name` says; empty at the root. */
  folder: string;
  /** Its name, after its folder's where the two are one row. */
  name: string;
  /** Its path as the tree holds it. */
  row: string;
}

/** Each of `paths` as the tree holds and names it. */
export function treeRows(paths: readonly string[]): Map<string, FileRow> {
  const lone = loneFolders(paths);
  return new Map(
    paths.map((path) => {
      const own = folderOf(path);
      if (!lone.has(own)) {
        return [path, { folder: own, name: nameOf(path), row: path }];
      }
      const folder = folderOf(own);
      const names = [nameOf(own), nameOf(path)];
      return [
        path,
        {
          folder,
          name: names.join("/"),
          row: `${folder === "" ? "" : `${folder}/`}${names.join(JOINED)}`,
        },
      ];
    })
  );
}

/** What the filter leaves out of the tree and the diffs. */
export interface ChangesFilter {
  /** The files whose status is one of these. */
  hiddenStatuses: ReadonlySet<FolderChangedFile["status"]>;
  /** The files whose type ({@link typeOf}) is one of these. */
  hiddenTypes: ReadonlySet<string>;
  /** The files viewed as they stand. */
  hideViewed: boolean;
}

export const NO_FILTER: ChangesFilter = {
  hiddenStatuses: new Set(),
  hiddenTypes: new Set(),
  hideViewed: false,
};

export const isFiltering = (filter: ChangesFilter): boolean =>
  filter.hideViewed ||
  filter.hiddenStatuses.size > 0 ||
  filter.hiddenTypes.size > 0;

const SPACES = /\s+/u;

/** Whether path `path` holds every word of `query`, anywhere in it and in either case. */
export function matchesPath(path: string, query: string): boolean {
  const low = path.toLowerCase();
  return query
    .toLowerCase()
    .split(SPACES)
    .every((word) => low.includes(word));
}
