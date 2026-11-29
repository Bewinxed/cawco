/**
 * The rail's one switch while a project is in front (Sidebar): the fleet, or
 * the project's files (ProjectFilesRail). Which one stands is the person's
 * pick, per project, for this page's life; a project whose work lives in its
 * folder on the hub (no checkout of a repository) opens on its files, any
 * other on the fleet.
 *
 * What its files are to the work now: the project page, which reads the
 * tasks, says which files a running workstream writes and which wait on a
 * pick between two copies ({@link railFiles.touch}); the folder's listing
 * says which are new or changed since the person last opened them on this
 * device, against the sizes it last saw ({@link marksOf}).
 *
 * A phone's bar asks for the files in the rail's sheet ({@link railFiles.ask});
 * the Shell, which owns the sheet, opens it on each ask. A file pressed in
 * the rail opens where the project's page in front opens one ({@link
 * railFiles.opener}): beside its view in place, and the sheet goes.
 */

import { SvelteMap } from "svelte/reactivity";
import { store, stored } from "#lib/platform/storage.js";
import { track } from "#lib/platform/track.js";
import { checkoutOf, type ProjectRow } from "../../projects";
import type { FolderEntry } from "./project-folder.svelte";

export type RailMode = "fleet" | "files";

/** What a file is to the work now, the strongest first. */
export type FileMark = "clash" | "live" | "new" | "edited";

interface Touched {
  clash: ReadonlySet<string>;
  live: ReadonlySet<string>;
}

const NONE: Touched = { clash: new Set(), live: new Set() };

/** A project's work lives in its folder on the hub: it has no checkout. */
export const folderWork = (project: ProjectRow): boolean =>
  checkoutOf(project) === undefined;

class RailFiles {
  readonly #modes = new SvelteMap<string, RailMode>();
  readonly #touched = new SvelteMap<string, Touched>();
  readonly #openers = new SvelteMap<string, (path: string) => void>();
  /** How many times a phone's bar asked for the files: the Shell opens its sheet on each. */
  asks = $state(0);
  /** How many files the rail opened in place: the Shell puts its sheet away on each. */
  opened = $state(0);

  /** The switch's side for a project. */
  modeOf(project: ProjectRow): RailMode {
    return (
      this.#modes.get(project.id) ?? (folderWork(project) ? "files" : "fleet")
    );
  }

  set(projectId: string, mode: RailMode): void {
    this.#modes.set(projectId, mode);
  }

  /** The files in the rail's sheet, from a phone's bar. */
  ask(projectId: string): void {
    this.set(projectId, "files");
    this.asks += 1;
  }

  /**
   * The project's page in front opens its files with `open` while it stands
   * there; answers the call that lets it go.
   */
  opener(projectId: string, open: (path: string) => void): () => void {
    this.#openers.set(projectId, open);
    return () => {
      if (this.#openers.get(projectId) === open) {
        this.#openers.delete(projectId);
      }
    };
  }

  /** A file opens in place: some page of the project's stands to open it. */
  opensInPlace(projectId: string): boolean {
    return this.#openers.has(projectId);
  }

  /** Opens a file of the project where its page opens one, and puts the rail's sheet away. */
  open(projectId: string, path: string): void {
    this.#openers.get(projectId)?.(path);
    this.opened += 1;
  }

  /** The project page's word on what its running and clashing work touches. */
  touch(projectId: string, touched: Touched): void {
    this.#touched.set(projectId, touched);
  }

  touchedOf(projectId: string): Touched {
    return this.#touched.get(projectId) ?? NONE;
  }
}

export const railFiles = new RailFiles();

/** Where a device keeps the sizes of a project's files as it last saw them. */
export const seenKey = (projectId: string) => `cawco.files.seen.${projectId}`;

type Seen = Record<string, number>;

/** Moves each time this page writes what it has seen, so the marks read it again. */
const seenWrites = $state({ count: 0 });

const seenOf = (projectId: string): Seen | null => {
  const kept = stored("local", seenKey(projectId));
  if (!kept) {
    return null;
  }
  try {
    const read: unknown = JSON.parse(kept);
    return read && typeof read === "object" ? (read as Seen) : null;
  } catch {
    return null;
  }
};

/**
 * The folder's files as seen: a first listing on this device is all seen,
 * so nothing is new on a first visit; after it, a file opened is seen at
 * its size then.
 */
export function seeFiles(
  projectId: string,
  entries: readonly FolderEntry[],
  only?: string
): void {
  const seen = seenOf(projectId);
  if (seen && only === undefined) {
    return;
  }
  const next: Seen = { ...seen };
  for (const entry of entries) {
    if (entry.kind === "file" && (only === undefined || entry.path === only)) {
      next[entry.path] = entry.size ?? 0;
    }
  }
  store("local", seenKey(projectId), JSON.stringify(next));
  seenWrites.count += 1;
}

/** Each file's mark, by path: a clash, then what a running workstream writes, then what is new or changed since seen. */
export function marksOf(
  projectId: string,
  entries: readonly FolderEntry[],
  touched: Touched
): Map<string, FileMark> {
  track(seenWrites.count);
  const seen = seenOf(projectId);
  const marks = new Map<string, FileMark>();
  for (const entry of entries) {
    if (entry.kind !== "file") {
      continue;
    }
    const was = seen?.[entry.path];
    if (touched.clash.has(entry.path)) {
      marks.set(entry.path, "clash");
    } else if (touched.live.has(entry.path)) {
      marks.set(entry.path, "live");
    } else if (seen && was === undefined) {
      marks.set(entry.path, "new");
    } else if (seen && was !== (entry.size ?? 0)) {
      marks.set(entry.path, "edited");
    }
  }
  return marks;
}
