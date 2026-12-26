/**
 * The files the agent hands a harness for as long as a session runs, each
 * its user's alone: what a Claude Code process is launched with
 * (claude-launch-files.ts), OpenCode's session credentials
 * (harnesses/opencode-credentials.ts), the file each session outside a
 * workspace reads its credential from (session-credential.ts) and the host
 * key (mcp-host.ts).
 *
 * Each goes in the first of {@link sessionIdentityDirs} that takes it: the
 * runtime dir, which a reboot empties, or the one on disk while the runtime
 * dir is full or takes no write. A file is in one of them at a time, and
 * where a copy could not be taken away the newest is the one read.
 */
import {
  lstatSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { errnoCode, isGone } from "@cawco/core/absent";
import { makeFolderSync } from "@cawco/core/folders";
import { sessionIdentityDirs } from "@cawco/core/paths/cawco";
import { CREDENTIALS_DIR_NAME } from "@cawco/core/paths/roots";
import { CREDENTIAL_FILE_NAME } from "@cawco/core/paths/workspace";
import { writeStateFileSync } from "@cawco/core/state-file";
import { leftMountPoint, mountedAnywhere } from "./mount-table";
import { newestOf } from "./newest-file";

/** The system's codes for a place that takes no write now: no room, no share of it left, no right to. */
const TAKES_NONE: ReadonlySet<string | undefined> = new Set([
  "EACCES",
  "EDQUOT",
  "ENOSPC",
  "EPERM",
  "EROFS",
]);

/** Whether `error` says a place took no write, for want of room or of the right. */
export const takesNoWrite = (error: unknown): boolean =>
  TAKES_NONE.has(errnoCode(error));

/** Whether `error` says a file stands where a private place's folder goes: one a sandbox left and still holds ({@link keepPrivatePlaces}). */
const heldAsFile = (error: unknown): boolean =>
  errnoCode(error) === "EEXIST" || errnoCode(error) === "ENOTDIR";

/** Every place private file `name` may be, the one to use first. */
export const privatePlaces = (name: string): string[] =>
  sessionIdentityDirs().map((dir) => join(dir, name));

/** The empty file that holds a private place's folder there ({@link keepPrivatePlaces}). */
const KEEP = ".keep";

/**
 * Each of {@link sessionIdentityDirs} there, as a folder, before a workspace
 * is started: every workspace's boundary hides them, and a sandbox that hides
 * a path nothing is at leaves an empty file there (mount-table.ts
 * `leftMountPoint`). The one on disk is made for a runtime dir that is full,
 * so on most machines nothing had made it, and nightly 10715's agent ended
 * whenever a Claude session did, on a file where it read a folder. Such a
 * file is replaced, unless a sandbox holds it: removed under one, it would
 * take the sandbox's deny with it. One that can't be made is said, and stops
 * nothing: the other place takes the files.
 *
 * It is never empty ({@link KEEP}): a sandbox started while nothing was there
 * takes away what it finds at the path as it ends, a folder too when it holds
 * nothing (srt's `cleanupBwrapMountPoints` at 0.0.84), and the next one would
 * leave its file again.
 */
export const keepPrivatePlaces = (): void => {
  for (const dir of sessionIdentityDirs()) {
    try {
      const found = lstatSync(dir, { throwIfNoEntry: false });
      if (found && leftMountPoint(found) && !mountedAnywhere(dir)) {
        rmSync(dir);
      }
      makeFolderSync(dir, { mode: 0o700 });
      writeFileSync(join(dir, KEEP), "", { flag: "a", mode: 0o600 });
    } catch (error) {
      console.warn(
        `[agent] ${dir} could not be made a folder: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }
};

/** What the folder `dir` of a private place holds, by name; nothing when there is none, and one that can't be read is said in the log: no session's end waits on what is left to clear away. */
export const namesIn = (dir: string): string[] => {
  try {
    return readdirSync(dir);
  } catch (error) {
    if (!isGone(error)) {
      console.warn(
        `[agent] ${dir} could not be read: ${error instanceof Error ? error.message : String(error)}`
      );
    }
    return [];
  }
};

/** Private file `name` as it was last written; none when it never was. */
export const readPrivate = (name: string): string | undefined => {
  const file = newestOf(privatePlaces(name));
  return file === undefined ? undefined : readFileSync(file, "utf8");
};

/**
 * Writes private file `name`, whole and owner-only, in the first place that
 * takes it, and answers where. With none that does, it fails as the first
 * did.
 */
export const writePrivate = (name: string, data: string): string => {
  const places = privatePlaces(name);
  let refused: unknown;
  for (const file of places) {
    try {
      makeFolderSync(dirname(file), { mode: 0o700 });
      writeStateFileSync(file, data, { mode: 0o600 });
    } catch (error) {
      if (!(takesNoWrite(error) || heldAsFile(error))) {
        throw error;
      }
      refused ??= error;
      continue;
    }
    if (refused) {
      console.warn(
        `[agent] ${places[0]} took no write (${errnoCode(refused)}), so it is at ${file}`
      );
    }
    for (const other of places) {
      if (other !== file) {
        dropPrivate(other);
      }
    }
    return file;
  }
  throw refused;
};

/** Removes `file`, one of {@link privatePlaces}, or a folder of one whole; already gone is the end asked for, and one that can't be is said in the log. */
export const dropPrivate = (file: string): void => {
  try {
    rmSync(file, { recursive: true, force: true });
  } catch (error) {
    console.warn(
      `[agent] could not remove ${file}: ${error instanceof Error ? error.message : String(error)}`
    );
  }
};

/** Every file this agent wrote a session's credential in, a workspace's too. */
const credentialFiles = new Set<string>();

/** `file` holds a session's credential: it goes once the hub has revoked it ({@link dropRevokedCredentials}). */
export const holdsCredential = (file: string): void => {
  credentialFiles.add(file);
};

/** The files running processes read their credentials from, each with the revoked one it held when it would have gone. */
const readByProcess = new Map<string, string | undefined>();

/** A running process reads its credential from `file`: it stays till {@link processLetGo}, whatever is revoked meanwhile, as a new one may come into it. */
export const processReads = (file: string): void => {
  if (!readByProcess.has(file)) {
    readByProcess.set(file, undefined);
  }
};

/** The process that read `file` is gone, and the file with it when what it holds was revoked before. */
export const processLetGo = (file: string): void => {
  const revoked = readByProcess.get(file);
  readByProcess.delete(file);
  if (revoked !== undefined) {
    dropRevokedCredentials(new Set([revoked]));
  }
};

/** The credential file of each folder in `dir`; nothing when `dir` is not there. */
const filesIn = (dir: string): string[] =>
  namesIn(dir).map((name) => join(dir, name, CREDENTIAL_FILE_NAME));

/**
 * Removes each file of a session outside a workspace that holds none of
 * `granting`, every credential that may still grant something, and that no
 * running process reads: what an earlier agent left, whose credential the hub
 * had revoked by then. How many went.
 */
export const dropLeftCredentials = (granting: ReadonlySet<string>): number => {
  let gone = 0;
  for (const file of privatePlaces(CREDENTIALS_DIR_NAME).flatMap(filesIn)) {
    if (readByProcess.has(file)) {
      continue;
    }
    try {
      if (granting.has(readFileSync(file, "utf8"))) {
        continue;
      }
    } catch (error) {
      if (!isGone(error)) {
        console.warn(
          `[agent] ${file} could not be read, so it stays: ${error instanceof Error ? error.message : String(error)}`
        );
      }
      // A folder with no file in it yet may be about to get one.
      continue;
    }
    dropPrivate(dirname(file));
    gone += 1;
  }
  return gone;
};

/**
 * Removes each file that holds one of `revoked`, as the hub names them once a
 * session's process has ended: those this agent wrote, and those of sessions
 * outside a workspace that an earlier agent did. One written over since with
 * a credential that still grants stays, and so does one a running process
 * reads, until it ends ({@link processLetGo}). One an earlier agent wrote in a
 * workspace goes with that workspace, and grants nothing meanwhile.
 */
export const dropRevokedCredentials = (revoked: ReadonlySet<string>): void => {
  const files = new Set([
    ...credentialFiles,
    ...privatePlaces(CREDENTIALS_DIR_NAME).flatMap(filesIn),
  ]);
  for (const file of files) {
    try {
      const held = readFileSync(file, "utf8");
      if (!revoked.has(held)) {
        continue;
      }
      if (readByProcess.has(file)) {
        readByProcess.set(file, held);
      } else {
        dropPrivate(dirname(file));
        credentialFiles.delete(file);
      }
    } catch (error) {
      if (isGone(error)) {
        credentialFiles.delete(file);
      } else {
        console.warn(
          `[agent] ${file} could not be read for a revoked credential: ${error instanceof Error ? error.message : String(error)}`
        );
      }
    }
  }
};
