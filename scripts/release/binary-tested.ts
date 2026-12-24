/**
 * Whether the binary's container tests passed on what `--commit` holds: every
 * rig installs, updates and rolls back a build as people's machines do, which
 * no step of the release runs. ship.sh asks before it starts a release: 9991
 * was published on 2026-12-23 without them, and a hub installed from it could
 * never have updated again. The tests run apart (scripts/binary-tests.ts), so
 * the release waits on none of them, and a pass stands for every commit with
 * the same test inputs, the stable its update tests start from among them. Exit 2 with `Release refused: <why>`, or 0.
 *
 *   bun scripts/release/binary-tested.ts <commit>
 */
import { resolve } from "node:path";
import { stableBase } from "../binary/stable-base";
import { testInputsKey } from "../binary/test-inputs";
import { allPassedAt } from "./binary-tests";

const [, , commit] = Bun.argv;
if (!commit) {
  console.error("Usage: bun scripts/release/binary-tested.ts <commit>");
  process.exit(2);
}
const checkout = resolve(import.meta.dir, "../..");
const inputs = await testInputsKey(
  checkout,
  commit,
  await stableBase(checkout, commit)
);
const passedOn = await allPassedAt(inputs);
if (!passedOn) {
  console.error(
    `Release refused: the binary's install, update and rollback tests have not passed on this commit. Run them (about 5 minutes), then ship again: bun scripts/binary-tests.ts --commit ${commit}`
  );
  process.exit(2);
}
console.log(`The binary's tests passed on these inputs, at ${passedOn}`);
