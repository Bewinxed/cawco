/**
 * A project's folder on the hub as the rail lists it (ProjectFilesRail):
 * every file under it (`GET /api/projects/:id/folder`, recursive), read as
 * the project is shown and again whenever the hub says its tasks or its
 * folder changed (`tasks.changed`); and a file added from this device
 * (`PUT /api/projects/:id/folder/file`, its bytes as base64), written only
 * where no file stands at its path.
 */

import { detach } from "@cawco/core/detach";
import { untrack } from "svelte";
import { hub } from "#lib/platform/hub.js";
import { failureWords, hubData, hubRefusal } from "#lib/platform/hub-read.js";
import { track } from "#lib/platform/track.js";
import { tickersStore } from "../../stores/tickers.svelte";

/** An entry of the folder, as the hub lists it. */
export interface FolderEntry {
  kind: "file" | "folder" | "link";
  /** From the folder's root, `/` between parts. */
  path: string;
  /** Bytes, for a file. */
  size?: number;
}

/** A file's bytes as base64, the way the folder's write takes a file that is not text. */
async function base64Of(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

export class ProjectFolder {
  /** Every entry under the folder, depth first in name order; null until the first read answers. */
  entries = $state<FolderEntry[] | null>(null);
  /** The hub stopped listing at its cap. */
  truncated = $state(false);
  /** Why the last read failed; null while it reads. */
  problem = $state<string | null>(null);
  /** The files being added, by name. */
  adding = $state<string[]>([]);
  /** The file the last add stopped at, and why; null once another goes. */
  addProblem = $state<{ name: string; why: string } | null>(null);

  readonly #project: () => string | null;
  /** The project the entries are of. */
  #of: string | null = null;

  constructor(project: () => string | null) {
    this.#project = project;
    $effect(() => {
      const id = this.#project();
      if (!id) {
        return;
      }
      track(tickersStore.tasksChangedOf(id));
      untrack(() => {
        if (id !== this.#of) {
          // Another project's files never stand under this one's name.
          this.#of = id;
          this.entries = null;
          this.problem = null;
          this.addProblem = null;
        }
        detach(this.read(id), "list the project's files");
      });
    });
  }

  async read(id = this.#project()): Promise<void> {
    if (!id) {
      return;
    }
    try {
      const listing = await hubData(
        hub.api.projects({ id }).folder.get({ query: { recursive: true } })
      );
      if (id !== this.#project()) {
        return;
      }
      this.entries = listing.entries;
      this.truncated = listing.truncated;
      this.problem = null;
    } catch (error) {
      if (id === this.#project()) {
        this.problem = failureWords(error);
      }
    }
  }

  /** Each file into the folder's root under its own name, then the listing read again. */
  async add(files: readonly File[]): Promise<void> {
    const id = this.#project();
    if (!id || files.length === 0) {
      return;
    }
    this.addProblem = null;
    this.adding = files.map((file) => file.name);
    let at = "";
    try {
      for (const file of files) {
        at = file.name;
        await hubData(
          hub.api.projects({ id }).folder.file.put({
            path: file.name,
            content: await base64Of(file),
            encoding: "base64",
            read: null,
          }),
          (refused) => hubRefusal(refused)
        );
      }
    } catch (error) {
      this.addProblem = { name: at, why: failureWords(error) };
    } finally {
      this.adding = [];
      await this.read(id);
    }
  }
}
