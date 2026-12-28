/**
 * WHAT AN AGENT OF 0.1.24 READS OF A FOLDER WORKSPACE TO TELL A FILE SOMEONE
 * DELETED FROM ONE THE DELEGATE MADE. It knows no baseline (baseline.ts). A
 * machine whose update was rolled back goes on with the work this build
 * began, and with nothing to say that a file was there it wrote the
 * delegate's version of a deleted one back with no word. It is told in three
 * places: the list of the files the folder had as the work began (`names`
 * beside the layer, {@link listForOlder}), and `had` in the layer's record
 * and in the carry's (layer.ts `writeLayer`, `keepBegun`).
 *
 * Until 0.1.26: 0.1.24 is the last release that reads any of them, so this
 * module and `had` go once no machine can be rolled back to it.
 */
import { join } from "node:path";
import { writeStateFile } from "@cawco/core/state-file";
import { Table } from "./baseline-table";

/** Where that agent looks for the list, in the layer's folder `dir`. */
export const namesFile = (dir: string): string => join(dir, "names");

/** The files and links that the table `table` has, listed into `file` as that agent reads them: the hash of each path, eight bytes, in order (its begun-names.ts). Throws where the workspace went meanwhile. */
export const listForOlder = async (
  table: string,
  file: string
): Promise<void> => {
  const hashes = Table.of(await Bun.file(table).arrayBuffer())
    ?.pathsHeld()
    .sort();
  if (hashes) {
    await writeStateFile(file, new Uint8Array(hashes.buffer), {
      inPlace: true,
    });
  }
};
