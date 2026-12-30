/**
 * The source of a module a plugin of the page's Vite makes, one of no file:
 * unplugin-icons' `~icons/logos/claude-icon.svelte`, a whole icon on one
 * line. A place in it (Svelte's dev stack names one for every element it
 * draws) says nothing the host can look up: no file of the project's or of
 * a package's holds it. The module's own map carries it, as the page is
 * served it, so what its component does with a class it is given is read
 * from that as from any file (agent setter/setters.ts `landsOn`). A plugin
 * may give its map none (unplugin-icons does): the stage's own server is
 * asked for it then (agent setter/project.ts `made`), and on a page another
 * server serves nothing says what its component does.
 */

import { isMadeModule } from "@cawco/core/stage-tune";
import { getSourceMap } from "bippy/source";

/** Rollup's mark, as Vite writes it in an address. */
const NULL_BYTE = "\0";
const NULL_WRITTEN = "__x00__";
const CLIENT = /@vite\/client.*$/u;

/** Each made module's source, asked for once: its plugin makes it alike for the page's life. */
const kept = new Map<string, Promise<string | null>>();

async function readMade(file: string, base: string): Promise<string | null> {
  const address = `${base}@id/${file.replace(NULL_BYTE, NULL_WRITTEN)}`;
  const map = await getSourceMap(address, false).catch(() => null);
  return map?.sourcesContent?.[0] ?? null;
}

/** The source of each of `files` that a plugin makes, by its name, where Vite (`client`, its client's address) serves the page and its map holds it. */
export async function madeSources(
  files: Iterable<string>,
  client: string | null
): Promise<Record<string, string>> {
  const made = [...new Set(files)].filter(isMadeModule);
  if (!client || made.length === 0) {
    return {};
  }
  const base = client.replace(CLIENT, "");
  const read = await Promise.all(
    made.map(async (file) => {
      const source = kept.get(file) ?? readMade(file, base);
      kept.set(file, source);
      return [file, await source] as const;
    })
  );
  return Object.fromEntries(
    read.filter((one): one is [string, string] => one[1] !== null)
  );
}
