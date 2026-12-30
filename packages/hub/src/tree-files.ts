/**
 * Files read out of a tree by its id (a clone workspace, a place, a design
 * folder), as a session bound to its root reads them (agent inputs.ts: a
 * path that leaves the root, through `..` or a link, is refused there, and
 * what every boundary hides), a retired workspace brought back first
 * (artifact-events.ts `placeWhere`, tsk-615: a graph's states files read
 * after its workspace retired): what one session hands another by path
 * (handed-inputs.ts), and a file a reply names (routes/workspaces.ts).
 */
import { basename, posix } from "node:path";
import { ElysiaStatus, problem } from "elysia";
import type { FolderReader } from "./artifacts/design-files";
import type { ClosureContext } from "./closure-context";

export const createTreeFiles = (
  ctx: Pick<ClosureContext, "machineFiles" | "placeWhere">
) => {
  /** Where `path` in tree `at` is read, as a session bound to its root reads it; refused when the tree is gone or the path leaves it. */
  const placed = async (at: string, path: string) => {
    const where = await ctx.placeWhere(at);
    if (where instanceof ElysiaStatus) {
      return where;
    }
    const { root } = where;
    const named = posix.resolve(root.path, path);
    if (!named.startsWith(`${root.path}/`)) {
      return problem(400, {
        code: "place-path-outside",
        detail: `${path} is outside the tree's root; name a path from its root, inside it.`,
      });
    }
    const reader: FolderReader = {
      machineId: where.machineId,
      reach: [root, null],
    };
    return { machineId: where.machineId, named, reader };
  };
  /** The files `path` names in tree `at`: a file, or a folder's at any depth, as bytes. Refused in words when the tree is gone or the machine refuses. */
  const files = async (at: string, path: string) => {
    const place = await placed(at, path);
    return place instanceof ElysiaStatus
      ? place
      : await ctx.machineFiles.read(place.reader, place.named);
  };
  /** The one of `named` that is the file `path` names; a folder is refused. */
  const oneOf = <F extends { name: string }>(
    named: readonly F[],
    path: string
  ) => {
    const [one] = named;
    return one && named.length === 1 && one.name === basename(path)
      ? one
      : problem(409, {
          code: "place-path-folder",
          detail: `${path} is a folder, not a file.`,
        });
  };
  /** The one file `path` names in tree `at`; a folder is refused. */
  const file = async (at: string, path: string) => {
    const read = await files(at, path);
    if (!Array.isArray(read)) {
      return read;
    }
    const one = oneOf(read, path);
    return one instanceof ElysiaStatus ? one : one.bytes;
  };
  /**
   * The one file `path` names in tree `at`, read a range at a time
   * (media-parts.ts), on the machine it is on; a folder is refused.
   */
  const fileParts = async (at: string, path: string) => {
    const place = await placed(at, path);
    if (place instanceof ElysiaStatus) {
      return place;
    }
    const admitted = await ctx.machineFiles.admit(place.reader, place.named);
    if (admitted instanceof ElysiaStatus) {
      return admitted;
    }
    const one = oneOf(admitted, path);
    return one instanceof ElysiaStatus
      ? one
      : {
          machineId: place.machineId,
          read: ctx.machineFiles.parts(place.reader, one, path),
        };
  };
  return { file, fileParts, files };
};
