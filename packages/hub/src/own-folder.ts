/** A session's own folder (core `ScratchWorktree`) as its repository moves. */
import type { ScratchWorktree } from "@cawco/core/protocol";

/**
 * The top of the repository an own folder was cut from, as the person names
 * it: the folder the session was started in, less where that is in the
 * repository. Git's own name for it (`root`) follows links, so it stands in
 * only where the start's folder was not kept or names it another way.
 */
export const repositoryOf = ({
  dir,
  from,
  path,
  root,
}: ScratchWorktree): string => {
  const inside = dir.slice(path.length);
  return from?.endsWith(inside)
    ? from.slice(0, from.length - inside.length)
    : root;
};

/**
 * `own` once its repository moved, each path of the repository's as `moved`
 * says it is now; the folder itself at `path`, where it was unless it moved
 * too.
 */
export const movedOwnFolder = (
  own: ScratchWorktree,
  moved: (path: string) => string,
  path: string = own.path
): ScratchWorktree => ({
  dir: `${path}${own.dir.slice(own.path.length)}`,
  path,
  root: moved(repositoryOf(own)),
  ...(own.from ? { from: moved(own.from) } : {}),
  // Its repository goes along with every commit, so it is cut again there.
  ...(own.retired ? { retired: own.retired } : {}),
});
