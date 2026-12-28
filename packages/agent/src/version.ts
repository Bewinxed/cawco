/**
 * What stands at a path, by what it is and never by when: its kind, its
 * permission bits, and the SHA-256 of what it says, a file's bytes or a
 * link's target. Two are the same when the text is. A link has no permissions
 * of its own (symlink(7)). An access list, an attribute (a Finder tag among
 * them), an owner or a time is no part of it: a file of which only those
 * changed is the same to whoever compares it.
 */

export type Version = string;

/** Nothing is there. */
export const GONE: Version = "gone";

/** It is there, and neither a file, a link nor a folder: a socket, a pipe, a device. */
export const OTHER: Version = "other";

/** What a file or link said, by the hash of it. */
export const versionOf = (
  kind: "file" | "link",
  mode: number,
  id: string
): Version =>
  kind === "link" ? `link ${id}` : `file ${mode.toString(8)} ${id}`;

export const folderVersion = (mode: number): Version =>
  `folder ${mode.toString(8)}`;

/** What a landing makes of `version` where it puts it: a file that may run with its owner's or its group's rights is given none of those (own-tree.ts). */
export const landedAs = (version: Version): Version => {
  const [kind, mode = "", id] = version.split(" ");
  return kind === "file" ? `file ${mode.slice(-3)} ${id}` : version;
};

const PARTS =
  /^(?:(?<file>file) (?<fileMode>[0-7]+) [0-9a-f]{64}|link [0-9a-f]{64}|folder (?<folderMode>[0-7]+)|gone|other|tree [0-9a-f]{64})$/u;

/** Whether `text` is a version as this module writes one: a record of a build before it holds stamps of another make. */
export const isVersion = (text: string): boolean => PARTS.test(text);

/** The permission bits of the file `version` is of; undefined for anything else. */
export const fileModeOf = (version: Version): number | undefined => {
  const mode = PARTS.exec(version)?.groups?.fileMode;
  return mode === undefined ? undefined : Number.parseInt(mode, 8);
};

/** The permission bits of the folder `version` is of; undefined for anything else. */
export const folderModeOf = (
  version: Version | undefined
): number | undefined => {
  const mode = PARTS.exec(version ?? "")?.groups?.folderMode;
  return mode === undefined ? undefined : Number.parseInt(mode, 8);
};

/** Whether two versions of a file, or of a link, say the same, whatever permissions each has. */
export const saysAs = (one: Version, other: Version): boolean =>
  one === other ||
  (one.startsWith("file ") &&
    other.startsWith("file ") &&
    one.slice(one.lastIndexOf(" ")) === other.slice(other.lastIndexOf(" ")));
