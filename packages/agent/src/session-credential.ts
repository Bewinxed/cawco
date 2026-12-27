/**
 * The file a session's tools read its credential from, and the one place that
 * names it to them: `cawco tool` and git's credential helper read it at each
 * call (cli session-credential.ts), so a credential replaced while the
 * session runs is the one they send next.
 *
 * One folder per process of a session, holding that file and nothing else, so
 * the folder can be shown whole to that session alone; a replacement is a
 * rename inside it. It is named by an HMAC under the machine's host key
 * ({@link nameOf}): the same through a replacement and an agent's restart, and
 * gone once the hub has revoked what it holds, which it does as the process
 * ends (private-files.ts `dropRevokedCredentials`).
 *  - In a workspace it lies in the read-only part of that workspace's state
 *    dir, which its own boundary alone shows. The folder over them is its
 *    owner's to search and write, not to list, and nothing inside the boundary
 *    changes its mode, so a command finds the file it was told of.
 *  - Outside one it is a private file of the agent's (private-files.ts),
 *    which its user reads and no workspace does.
 *
 * THE OLD WAY is for the releases that know no such file, 0.1.23 and earlier.
 * 0.1.24, the first that knows it, keeps the old way; the next stable release
 * after 0.1.24 takes it out. A machine can skip 0.1.24, so that release keeps
 * what finds a running session on the old way and moves it off: the CLI's and
 * {@link startedCredential}'s read of its variable, and session.ts
 * `#askCredentialRelaunch` with the hub's answer to it. Without them a Codex
 * session fails as it is taken back, and any other's CawCo tools fail until
 * its next start. Only here does it say when: each part of the old way, in
 * every package, is marked with those three words. While this build is on
 * trial a build without the file may come back to the sessions it started, so
 * it starts them as that one does (on-trial.ts); a session on the old way is
 * moved off it at a turn's end.
 */
import { createHmac } from "node:crypto";
import { readFileSync, renameSync } from "node:fs";
import { dirname, join } from "node:path";
import { CAWCO_ENV } from "@cawco/core/cawco-env";
import { keepFolderMode, makeFolderSync } from "@cawco/core/folders";
import { CREDENTIALS_DIR_NAME } from "@cawco/core/paths/roots";
import {
  CREDENTIAL_FILE_NAME,
  workspaceCredentialsDir,
} from "@cawco/core/paths/workspace";
import { processArgs } from "@cawco/core/process-identity";
import { writeStateFileSync } from "@cawco/core/state-file";
import { startedWith } from "./harnesses/command-env";
import { hostKey } from "./host-key";
import { newestOf } from "./newest-file";
import { onTrial } from "./on-trial";
import {
  dropPrivate,
  holdsCredential,
  privatePlaces,
  processLetGo,
  processReads,
  writePrivate,
} from "./private-files";

/** A process of a session, and the workspace whose boundary its commands run in. */
export interface CredentialHolder {
  readonly generation: string;
  readonly instanceId: string;
  readonly workspace?: string;
}

const nameOf = ({ instanceId, generation }: CredentialHolder): string =>
  createHmac("sha256", hostKey())
    .update(`cawco session credential\0${instanceId}\0${generation}`)
    .digest("hex");

/** Every place `holder`'s file may be, the one to use first. */
const placesOf = (holder: CredentialHolder): string[] => {
  const own = join(nameOf(holder), CREDENTIAL_FILE_NAME);
  return holder.workspace === undefined
    ? privatePlaces(join(CREDENTIALS_DIR_NAME, own))
    : [join(workspaceCredentialsDir(holder.workspace), own)];
};

/** Writes a new process's `credential` as `holder`'s, whole and owner-only, and answers where. */
const writeFirst = (holder: CredentialHolder, credential: string): string => {
  if (holder.workspace === undefined) {
    return writePrivate(
      join(CREDENTIALS_DIR_NAME, nameOf(holder), CREDENTIAL_FILE_NAME),
      credential
    );
  }
  const all = workspaceCredentialsDir(holder.workspace);
  makeFolderSync(all);
  keepFolderMode(all);
  const file = join(all, nameOf(holder), CREDENTIAL_FILE_NAME);
  writeStateFileSync(file, credential, { mode: 0o600 });
  return file;
};

/** `holder`'s process is about to start: a file an earlier start of it left goes, so what it is told is this start's. */
export const freshCredential = (holder: CredentialHolder): void => {
  for (const file of placesOf(holder)) {
    dropPrivate(dirname(file));
  }
};

/**
 * `holder`'s process runs, launched or taken back: what it reads its
 * credential from stays while it does (private-files.ts `processReads`), until
 * {@link letCredentialGo}.
 */
export const holdCredential = (holder: CredentialHolder): void => {
  if (holder.workspace !== undefined) {
    try {
      keepFolderMode(workspaceCredentialsDir(holder.workspace));
    } catch (error) {
      // Its session goes on: this is said, and tried again at the next start.
      console.warn(
        `[agent] ${holder.instanceId}: its workspace's credentials folder could not be given its mode: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }
  for (const file of placesOf(holder)) {
    processReads(file);
  }
};

/** `holder`'s process is gone, or never came to be: its file goes once what it holds is revoked. */
export const letCredentialGo = (holder: CredentialHolder): void => {
  for (const file of placesOf(holder)) {
    processLetGo(file);
  }
};

/**
 * `install`, which gives `holder`'s running process `credential` in place of
 * the one it has, with its file, which nothing else writes once a process was
 * told of it. The hub takes the new one from its minting, and the old one
 * until it acknowledges the new: so the file has the new one before the
 * process is asked, and no command meets a revoked one. Both are written whole
 * beside the file first: one that takes no write refuses the replacement with
 * nothing changed, and either way the change is a rename, which needs no
 * room. Refused, the old one is put back.
 */
export const replaceCredential = async <Answer>(
  holder: CredentialHolder,
  credential: string,
  install: () => Promise<Answer>
): Promise<Answer> => {
  const told = newestOf(placesOf(holder));
  if (told === undefined) {
    return await install();
  }
  const next = `${told}.next`;
  const before = `${told}.before`;
  try {
    writeStateFileSync(before, readFileSync(told, "utf8"), { mode: 0o600 });
    writeStateFileSync(next, credential, { mode: 0o600 });
    renameSync(next, told);
  } catch (error) {
    dropPrivate(next);
    dropPrivate(before);
    throw new Error(
      `the new credential could not be written where the session's commands read it, so they keep the one they have: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error }
    );
  }
  try {
    const answer = await install();
    dropPrivate(before);
    return answer;
  } catch (error) {
    renameSync(before, told);
    throw error;
  }
};

/**
 * What `holder`'s commands are told of `credential`, the one it has: the file
 * it is in, written the first time it is asked, or, while this build is on
 * trial, THE OLD WAY's variable. A process that was told of a file already
 * keeps it, on trial or not.
 */
export const credentialEnv = (
  holder: CredentialHolder,
  credential: string
): Record<string, string> => {
  const told = newestOf(placesOf(holder));
  if (told === undefined && onTrial()) {
    return { [CAWCO_ENV.sessionCredential]: credential };
  }
  const file = told ?? writeFirst(holder, credential);
  holdsCredential(file);
  return { [CAWCO_ENV.sessionCredentialFile]: file };
};

/**
 * The credential process `pid` was started with for session `instanceId`, on
 * THE OLD WAY too: where an agent that takes the process back finds it. None
 * for a process started for any other session, nor where its file is gone or
 * can't be read.
 */
export const startedCredential = async (
  pid: number,
  instanceId: string
): Promise<string | undefined> => {
  const held = await startedWith(pid);
  if (held(CAWCO_ENV.instanceId) !== instanceId) {
    return undefined;
  }
  const file = held(CAWCO_ENV.sessionCredentialFile);
  if (file === undefined) {
    return held(CAWCO_ENV.sessionCredential);
  }
  try {
    return readFileSync(file, "utf8").trim() || undefined;
  } catch (error) {
    console.warn(
      `[agent] ${instanceId}: its credential could not be read back: ${error instanceof Error ? error.message : String(error)}`
    );
    return undefined;
  }
};

/**
 * Which way process `pid`, a session's own, was started: `old`, THE OLD WAY,
 * when its environment names no file, and `unread` when that can't be read.
 */
export const startedWay = async (
  pid: number
): Promise<"new" | "old" | "unread"> => {
  const env = (await processArgs(pid))?.env;
  if (!env?.length) {
    return "unread";
  }
  return env.some((one) =>
    one.startsWith(`${CAWCO_ENV.sessionCredentialFile}=`)
  )
    ? "new"
    : "old";
};
