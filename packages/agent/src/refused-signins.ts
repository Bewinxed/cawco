/**
 * The sign-ins on this machine their provider no longer takes: a refresh it
 * answered with no, or a token it refused. The store still holds one, so it
 * reads signed in to whoever only looks for it; the agent reports it signed
 * out (provider-accounts.ts `providerAccountReports`, codex-home.ts
 * `codexSignedInAccounts`), and the hub places nothing on it and holds or
 * moves the sessions that ran on it.
 *
 * Kept beside the file that holds the sign-in, as the very file that was
 * refused: a sign-in made again, or a refresh that went through, writes the
 * file anew, and is no longer the one refused. Codex's own file is known the
 * same way, never read.
 */
import { readFileSync, statSync } from "node:fs";
import { writeStateFileSync } from "@cawco/core/state-file";

const markOf = (file: string): string => `${file}.refused`;

/** The file at `path` as it stands: its inode, its size and when it was written; none when there is none. */
export const signInStamp = (path: string): string | undefined => {
  const found = statSync(path, { bigint: true, throwIfNoEntry: false });
  return found && `${found.ino}:${found.size}:${found.mtimeNs}`;
};

/** The sign-in `file` holds now was refused; or, refused at `at` (epoch ms), the one it held then, which one written since is not. */
export const markSignInRefused = (file: string, at?: number): void => {
  const written = statSync(file, { throwIfNoEntry: false })?.mtimeMs;
  if (at !== undefined && written !== undefined && written > at) {
    return;
  }
  const stamp = signInStamp(file);
  if (stamp !== undefined) {
    writeStateFileSync(markOf(file), stamp, { mode: 0o600 });
  }
};

/** Whether the sign-in `file` holds now is the one refused last. */
export const isSignInRefused = (file: string): boolean => {
  let refused: string;
  try {
    refused = readFileSync(markOf(file), "utf8");
  } catch {
    return false;
  }
  return refused === signInStamp(file);
};
