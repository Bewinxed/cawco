/**
 * `bun scripts/git-hooks/old-history.ts <commit>...`: the pre-push hook's ask
 * whether a push would put back what the rewrite of the history took out
 * (core rewritten-history.ts). Exit 0 when it would not; else exit 1, with why.
 */
import { oldHistoryIn } from "../../packages/agent/src/git/old-history";

const why = await oldHistoryIn(Bun.argv.slice(2), async (args) => {
  const ran = Bun.spawn(["git", ...args], {
    env: process.env,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([
    new Response(ran.stdout).text(),
    new Response(ran.stderr).text(),
    ran.exited,
  ]);
  return { code, err, out };
});
if (why !== undefined) {
  console.error(`pre-push: not pushed: ${why}`);
  process.exit(1);
}
