/**
 * Many files as commits hold them, read by one git (`git cat-file --batch`):
 * a git a file is a process a file, and the 580 migrations read so against
 * two commits held the migrations check for 22 of its 36 seconds
 * (2026-12-26).
 */

/** The text of each of `objects` (a blob's id, or `<commit>:<path from the root>`), undefined for one the repository at `cwd` does not hold. */
export const textsAt = (
  cwd: string,
  objects: readonly string[]
): Map<string, string | undefined> => {
  const texts = new Map<string, string | undefined>();
  if (objects.length === 0) {
    return texts;
  }
  const { exitCode, stderr, stdout } = Bun.spawnSync(
    ["git", "cat-file", "--batch"],
    {
      cwd,
      env: process.env,
      stdin: Buffer.from(`${objects.join("\n")}\n`),
      stdout: "pipe",
      stderr: "pipe",
    }
  );
  if (exitCode !== 0) {
    throw new Error(`git cat-file --batch: ${stderr.toString().trim()}`);
  }
  // Each answer in turn: `<id> <kind> <size>`, the bytes and a line's end;
  // or the name asked for and ` missing`.
  let at = 0;
  for (const object of objects) {
    const end = stdout.indexOf(10, at);
    const said = stdout.subarray(at, end).toString();
    at = end + 1;
    if (said.endsWith(" missing")) {
      texts.set(object, undefined);
      continue;
    }
    const size = Number(said.split(" ").at(-1));
    texts.set(object, stdout.subarray(at, at + size).toString());
    at += size + 1;
  }
  return texts;
};
