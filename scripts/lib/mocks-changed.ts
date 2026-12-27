/**
 * The mock files this checkout changed (check.ts's affected set): git says
 * nothing of them, being ignored, so each is read against what the tree was
 * given (core ui-mocks-record.ts); every one is changed in a tree the hub
 * gave none.
 */
import { SAFE_GIT_SHELL } from "../../packages/core/src/safe-git";
import {
  mockChanges,
  readLook,
  UI_MOCKS_LOOK,
  type UiMocksLook,
} from "../../packages/core/src/ui-mocks-record";
import { ROOT } from "./repo-files";

/** This checkout's mock files and the record it was given them with; undefined outside a repository. */
export const mocksLook = (): UiMocksLook | undefined => {
  const { exitCode, stderr, stdout } = Bun.spawnSync(
    ["sh", "-c", `${SAFE_GIT_SHELL}${UI_MOCKS_LOOK}`],
    { cwd: ROOT, env: process.env, stdout: "pipe", stderr: "pipe" }
  );
  if (exitCode !== 0) {
    throw new Error(`the mock files: ${stderr.toString().trim()}`);
  }
  return readLook(stdout.toString());
};

export const mocksChanged = (): string[] => {
  const look = mocksLook();
  return look ? mockChanges(look).map(({ path }) => path) : [];
};
