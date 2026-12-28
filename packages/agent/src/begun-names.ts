/**
 * THE NAMES A FOLDER HAD AS A LINUX VIEW OF IT BEGAN. A macOS copy has the
 * folder as it was beside it; a view shows the folder itself, so a file that
 * is gone from there leaves nothing to tell it was ever there: an editor's
 * new file renamed over the old one carries no mark of it. The list is what
 * tells a file the person deleted from one the delegate made (layer.ts
 * `stoodThere`).
 *
 * Every file and link is kept as the hash of its path, eight bytes, in
 * order: a folder of a million files takes 8 MB. Two names of one hash make a
 * conflict of a new file, and lose nothing. The list is written once, in the
 * background as the view starts, for the least of the processor and the disk,
 * and nothing waits for it but what asks it. With no list, as when the agent
 * ended before it was whole, or an agent before 2026-12-26 made the view, a
 * file is told by its folder's times (layer.ts `maybeGoneIn`).
 */
import { join } from "node:path";
import { hostEnvironment } from "@cawco/core/session-env";
import { writeStateFile } from "@cawco/core/state-file";
import { type Bytes, bytesOf, onDisk, pathIn } from "./byte-names";
import { wayFrom } from "./text-names";

/** A list being written: its end, and what ends it early. */
interface Listing {
  done: Promise<void>;
  stop: AbortController;
}

/** Each list under way, by its file. */
const listing = new Map<string, Listing>();

/**
 * The files of the folder `folder` listed into `file`, once: each disk in it
 * that its view has a layer of, by where it is mounted (`at`), and no other;
 * but for `left`, paths no view carries, which are not gone into.
 */
export const listNames = (
  file: string,
  folder: string,
  { at, left }: { at: readonly string[]; left: readonly string[] }
): void => {
  const stop = new AbortController();
  const done = writeNames(file, folder, { at, left, stop: stop.signal })
    .catch((error: unknown) => {
      if (!stop.signal.aborted) {
        console.warn(
          `[workspace] what ${folder} has was not listed, so a file someone deletes there can't be told for certain from a new one: ${error instanceof Error ? error.message : String(error)}`
        );
      }
    })
    .finally(() => listing.delete(file));
  listing.set(file, { done, stop });
};

/** The list `file` not written any further: its view goes. */
export const stopNames = async (file: string | undefined): Promise<void> => {
  const under = file === undefined ? undefined : listing.get(file);
  under?.stop.abort();
  await under?.done;
};

const hashOf = (path: Bytes): bigint => Bun.hash.xxHash64(onDisk(path));

/** How many hashes are taken together before more room is made. */
const ROOM = 65_536;

/** What `find` takes for a name in it, and not a pattern. */
const asNamed = (path: string): string => path.replace(/[*?[\]\\]/gu, "\\$&");

/** Runs what follows with what nobody else asks of the processor and the disk. */
const LEAST = ["ionice", "-c", "3", "nice", "-n", "19"];

const writeNames = async (
  file: string,
  folder: string,
  {
    at,
    left,
    stop,
  }: { at: readonly string[]; left: readonly string[]; stop: AbortSignal }
): Promise<void> => {
  let all = new BigUint64Array(ROOM);
  let count = 0;
  for (const root of at) {
    const under = wayFrom(folder, root);
    const skipped = left.flatMap((path) => {
      const inside = under === "" ? path : wayFrom(under, path);
      return under === "" || path.startsWith(`${under}/`)
        ? ["-path", `./${asNamed(inside)}`, "-prune", "-o"]
        : [];
    });
    const find = Bun.spawn(
      [
        ...LEAST,
        ...["find", ".", "-xdev", ...skipped],
        ...["(", "-type", "f", "-o", "-type", "l", ")", "-print0"],
      ],
      {
        cwd: root,
        env: hostEnvironment(),
        signal: stop,
        stderr: "ignore",
        stdout: "pipe",
      }
    );
    let rest = "";
    for await (const chunk of find.stdout) {
      const names = (rest + Buffer.from(chunk).toString("latin1")).split("\0");
      rest = names.pop() ?? "";
      for (const name of names) {
        if (count === all.length) {
          const wider = new BigUint64Array(all.length * 2);
          wider.set(all);
          all = wider;
        }
        all[count] = hashOf(pathIn(bytesOf(under), name.slice("./".length)));
        count += 1;
      }
    }
    await find.exited;
    stop.throwIfAborted();
  }
  const sorted = all.subarray(0, count).sort();
  // Not made anew where the workspace went meanwhile.
  await writeStateFile(
    file,
    new Uint8Array(sorted.buffer, 0, count * sorted.BYTES_PER_ELEMENT),
    { inPlace: true }
  );
};

/** Whether the list `file` has a path; undefined where there is no list. */
export const namesListed = async (
  file: string | undefined
): Promise<((path: Bytes) => boolean) | undefined> => {
  if (file === undefined) {
    return;
  }
  await listing.get(file)?.done;
  const bytes = await Bun.file(file)
    .arrayBuffer()
    .catch(() => undefined);
  if (!bytes) {
    return;
  }
  const all = new BigUint64Array(
    bytes,
    0,
    Math.floor(bytes.byteLength / BigUint64Array.BYTES_PER_ELEMENT)
  );
  return (path) => {
    const wanted = hashOf(path);
    let [from, to] = [0, all.length];
    while (from < to) {
      const middle = Math.floor((from + to) / 2);
      if ((all[middle] ?? 0n) < wanted) {
        from = middle + 1;
      } else {
        to = middle;
      }
    }
    return all[from] === wanted;
  };
};

/** Where the view whose layer's folder is `dir` has its list. */
export const namesFile = (dir: string): string => join(dir, "names");
