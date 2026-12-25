/** What a workspace's sessions are told with their next command. */
import { appendFile } from "node:fs/promises";
import { noticeOf } from "./state";

/** Queues `line` for workspace `id`'s next session command (state.ts `noticeOf`), and says it in the log. */
export const tell = async (id: string, line: string): Promise<void> => {
  console.info(`[workspace] ${id}: ${line}`);
  await appendFile(noticeOf(id), `cawco: ${line}\n`, { mode: 0o600 });
};
