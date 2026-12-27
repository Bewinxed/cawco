/**
 * The hands of story-files-out.ts: git asked in this checkout, the plan's
 * files written to the folder as the check asks them to be, and the move
 * itself ({@link take}).
 */
import {
  existsSync,
  mkdirSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { ROOT } from "../../lib/repo-files";
import { movedTo, type Plan } from "./story-files";

export const ran = (
  args: readonly string[],
  { env, input = "" }: { env?: Record<string, string>; input?: string } = {}
) =>
  Bun.spawnSync(["git", "-C", ROOT, ...args], {
    env: { ...process.env, ...env },
    stdin: Buffer.from(input),
    stdout: "pipe",
    stderr: "pipe",
  });

/** git's stdout, whole; an exit but 0 throws its words. */
export const git = (...asked: Parameters<typeof ran>): string => {
  const { exitCode, stderr, stdout } = ran(...asked);
  if (exitCode !== 0) {
    throw new Error(
      `git ${asked[0].join(" ")} exited ${exitCode}: ${stderr.toString().trim()}`
    );
  }
  return stdout.toString();
};
export const line = (...args: string[]): string => git(args).trim();

/** The files at `paths` as the check asks them to be written. */
const formatted = (paths: readonly string[]): void => {
  if (paths.length === 0) {
    return;
  }
  // Its findings are the check's to say: here it only sorts what moved.
  Bun.spawnSync(
    [process.execPath, "scripts/lint/biome-mocks.ts", "--write", ...paths],
    { cwd: ROOT, env: process.env, stdio: ["ignore", "ignore", "ignore"] }
  );
  const { exitCode, stderr } = Bun.spawnSync(
    [process.execPath, "scripts/fmt.ts", ...paths],
    {
      cwd: ROOT,
      env: process.env,
      stdin: "ignore",
      stdout: "ignore",
      stderr: "pipe",
    }
  );
  if (exitCode !== 0) {
    throw new Error(`fmt exited ${exitCode}: ${stderr.toString().trim()}`);
  }
};

/** `plan`'s files written to the folder, linted and formatted. */
export const placed = ({ moves }: Plan): string[] => {
  for (const [file, { bytes }] of moves) {
    const to = join(ROOT, movedTo(file));
    mkdirSync(dirname(to), { recursive: true });
    writeFileSync(to, bytes);
  }
  const paths = [...moves.keys()].map(movedTo);
  formatted(paths);
  return paths;
};

/** `file` gone from the tree, and each folder it leaves empty. */
const gone = (file: string): void => {
  rmSync(join(ROOT, file), { force: true });
  for (let dir = dirname(file); dir !== "."; dir = dirname(dir)) {
    try {
      rmdirSync(join(ROOT, dir));
    } catch {
      // Not empty, or gone already.
      return;
    }
  }
};

/** `plan` done in the working tree; stopped, nothing written, where the folder has a file of that name already. */
export const take = (plan: Plan): void => {
  const twice = [...plan.moves.keys()].filter((file) =>
    existsSync(join(ROOT, movedTo(file)))
  );
  if (twice.length > 0) {
    throw new Error(
      `These stand in the folder already, put there since it was made. Bring into each what only the one beside its component has, remove that one, then run this again:\n${twice.map((file) => `  ${movedTo(file)}`).join("\n")}`
    );
  }
  placed(plan);
  for (const file of plan.moves.keys()) {
    gone(file);
  }
};
