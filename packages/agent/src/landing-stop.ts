/**
 * What an error that stops a landing in a person's folder (folder-landing.ts)
 * is, told from what the system answered: whether another try helps, and who
 * can put it right, is in the words for each (core words/folder-conflict.ts
 * `stopped`). One the system's answer doesn't tell is said in its own words,
 * and known on the next landing by where it stopped.
 */
import { errnoCode, isGone } from "@cawco/core/absent";
import type { LandingStopSort } from "@cawco/core/words/folder-conflict";
import { systemPart } from "./disk-full";
import { NotOwn } from "./own-tree";
import { errorText } from "./session-log";
import { isChanging } from "./steady";

/** What each answer of the system is, whatever it was asked. */
const BY_CODE: Readonly<Record<string, LandingStopSort>> = {
  EACCES: "closed",
  EBUSY: "used",
  EDQUOT: "quota",
  EFBIG: "large",
  EILSEQ: "name",
  EIO: "fails",
  EMFILE: "open",
  ENAMETOOLONG: "long",
  ENFILE: "open",
  ENOSPC: "full",
  EPERM: "closed",
  EROFS: "readOnly",
  ETXTBSY: "used",
};

/** Those that are the disk's own, whichever file met them. */
const OF_DISK: ReadonlySet<LandingStopSort> = new Set([
  "fails",
  "full",
  "quota",
  "readOnly",
]);

/** A name that disks made for Windows refuse, with EINVAL. */
const FOREIGN_NAME = /["*:<>?\\|]|[ .](?:\/|$)/u;

/** Where the system's words go on with the call that failed, and the places it named. */
const CALL = /, [a-z]+(?: |$)/u;
/** The system's answer in words that name a file before it (carry.ts `copyWithLinks`). */
const ANSWER = /: (E[A-Z0-9]+): /u;

/** What `error` is, met at `path`, `own` as {@link stopAt} has it. */
const sortOf = (
  error: unknown,
  path: string,
  own: "closed" | "link" | undefined
): LandingStopSort => {
  if (error instanceof NotOwn && error.why === "open") {
    return "used";
  }
  if (isChanging(error)) {
    return "writing";
  }
  if (error instanceof NotOwn || isGone(error)) {
    return "went";
  }
  const code = errnoCode(error) ?? "";
  // readlink(2) of what is no link any more.
  if (
    code === "EINVAL" &&
    error instanceof Error &&
    "syscall" in error &&
    error.syscall === "readlink"
  ) {
    return "went";
  }
  if (code === "EPERM" && own === "link") {
    return "link";
  }
  if (code === "EACCES" && own === "closed") {
    return "ownClosed";
  }
  if (code === "EINVAL" && FOREIGN_NAME.test(path)) {
    return "name";
  }
  return BY_CODE[code] ?? "other";
};

/** An error that stopped a landing, as its sort and in the system's words. */
interface Told {
  said: string;
  sort: LandingStopSort;
}

/** What stopped a landing at `path`, `own` what the delegate's entry there is that may have done it: without the place on the host that the call named. */
export const stopAt = (
  thrown: unknown,
  path: string,
  own: "closed" | "link" | undefined
): Told => {
  const error = systemPart(thrown);
  const text = errorText(error);
  const code = errnoCode(error);
  const [what = text] = text.split(CALL);
  return {
    said: code === undefined || what.startsWith(code) ? what : code,
    sort: sortOf(error, path, own),
  };
};

/** What kept a folder's own versions from being saved: the disk, or whatever the words, which name the file, say. */
export const stopSaving = (thrown: unknown): Told => {
  const error = systemPart(thrown);
  const text = errorText(error);
  const code = errnoCode(error);
  const sort = BY_CODE[code ?? ANSWER.exec(text)?.[1] ?? ""] ?? "other";
  const [what = text] = code === undefined ? [text] : text.split(CALL);
  return OF_DISK.has(sort)
    ? { said: what, sort }
    : { said: text, sort: "other" };
};
