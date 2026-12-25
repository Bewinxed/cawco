declare const git: (root: string, ...args: string[]) => Promise<string>;
declare const run: (argv: readonly string[]) => Promise<string>;
export const named = run(["diff", "--name-only", "HEAD"]);
export const committed = git("/r", "log", "--name-status", "main..HEAD");
export const worktrees = await git("/r", "worktree", "list", "--porcelain");
export const top = run(["rev-parse", "--show-toplevel"]);
// Each of these stands.
export const whole = run(["diff", "--name-only", "-z", "HEAD"]);
export const keys = run(["config", "--file", "f", "--name-only", "--list"]);
export const listed = git("/r", "worktree", "list", "--porcelain", "-z");
export const cut = git("/r", "worktree", "add", "/r2");
