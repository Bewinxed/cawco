/**
 * A tree's story files outside its project's git (core ui-mocks.ts), as this
 * machine reads what the tree changed of them since the hub gave it them
 * (core ui-mocks-record.ts): for a session's changes, `design_map`'s
 * unlanded work and what a closing clone holds. The hub puts them there and
 * takes them back (hub ui-mocks.ts).
 */
import {
  type MockChange,
  mockChanges,
  readLook,
  UI_MOCKS_LOOK,
  UI_MOCKS_RECORD,
} from "@cawco/core/ui-mocks-record";

/** A shell line run in the tree, git in it the safe one, wherever the tree may be read. */
type Shell = (
  line: string
) => Promise<{ exitCode: number; stderr: string; stdout: string }>;

/** Each story file the tree `shell` runs in changed; none in a folder of no repository. */
export const mocksChanged = async (shell: Shell): Promise<MockChange[]> => {
  const { exitCode, stderr, stdout } = await shell(UI_MOCKS_LOOK);
  if (exitCode !== 0) {
    throw new Error(
      `story files that could not be read: ${stderr.trim() || `exit ${exitCode}`}`
    );
  }
  const look = readLook(stdout);
  return look ? mockChanges(look) : [];
};

/** {@link mocksChanged} for whoever shows a tree's changes: none, and nothing read, where the hub gave it no record. A folder by their name there is the project's own. */
export const mocksShown = (shell: Shell): Promise<MockChange[]> =>
  mocksChanged((line) =>
    shell(
      `[ -f "$(git rev-parse --show-toplevel 2>/dev/null)/${UI_MOCKS_RECORD}" ] || exit 0\n${line}`
    )
  );
