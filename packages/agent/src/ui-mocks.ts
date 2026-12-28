/**
 * A tree's story files outside its project's git (core ui-mocks.ts), as this
 * machine reads what the tree changed of them since the hub gave it them
 * (core ui-mocks-record.ts): for a session's changes, `design_map`'s
 * unlanded work and what a closing clone holds. The hub puts them there and
 * takes them back (hub ui-mocks.ts), and is asked here to bring a workspace's
 * up to its code as that moves ({@link storiesFollow}).
 */
import { readWithin } from "@cawco/core/bounded";
import { CAWCO_ENV } from "@cawco/core/cawco-env";
import {
  type MockChange,
  mockChanges,
  readLook,
  UI_MOCKS_LOOK,
  UI_MOCKS_RECORD,
} from "@cawco/core/ui-mocks-record";
import { uiMocksWords } from "@cawco/core/words/ui-mocks";
import { hubClient, refusalText, unwrap } from "@cawco/hub/client";
import { toHttpBase } from "./discovery";
import { throughHubAway } from "./hub-away";
import { provenFetch } from "./hub-proof";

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

/** How long one ask of {@link storiesFollow} may take the hub, and how long the hub's being away is waited through. Ours: a `git` waits on both, so they stay under the 120 s a harness gives a command by default, and the wait is past the 30.5 s of the longest hub restart measured (hub-away.ts). */
const FOLLOW_MS = 45_000;

/**
 * Workspace `id`'s story files brought up to its code, which moved, by the
 * hub before this answers (hub ui-mocks.ts `offer`): what its session is to
 * hear of them, empty for nothing. Asking twice is asking once.
 */
export const storiesFollow = async (id: string): Promise<string> => {
  const hub = toHttpBase(process.env[CAWCO_ENV.hubUrl] ?? "");
  if (!hub) {
    return "";
  }
  try {
    const answer = await hubClient(hub, async (url, init) => {
      const heard = await throughHubAway(
        async () => {
          const tried = await readWithin(FOLLOW_MS, (signal) =>
            provenFetch(url, { ...init, signal })
          );
          if (tried.kind === "unanswered") {
            throw new Error(`no answer within ${FOLLOW_MS / 1000} s`);
          }
          return tried.value;
        },
        undefined,
        undefined,
        FOLLOW_MS
      );
      if ("away" in heard) {
        throw new Error(`the hub could not be reached (${heard.away})`);
      }
      return heard;
    })
      .api.workspaces({ id })
      ["story-files"].post();
    // A hub from before it was asked this, or one that has no such workspace.
    if (answer.status === 404) {
      return "";
    }
    const { words } = unwrap(
      answer,
      (refusal) => new Error(`${refusal.status}: ${refusalText(refusal)}`)
    );
    return words ?? "";
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    console.warn(`[ui-mocks] ${id}: its story files stay as they are: ${why}`);
    return uiMocksWords.unfollowed(why);
  }
};
