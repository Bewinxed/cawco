/** What is said of a checkout's secret file that a folder cut from it goes without (agent secret-files.ts). */
import { pathWords } from "../path-words";

/** A secret file of the checkout `from` that was not copied: its name `leads` out of the checkout, it was not read (`unread`), it has another name elsewhere (`linked`), or something that is no folder stands on its way in the new folder, at `way`. */
export interface SecretLeft {
  file: string;
  from: string;
  /** It was kept of a folder since put away, that this one goes on from: nobody can put another in its place. */
  kept?: true;
  leads?: string;
  linked?: true;
  /** A session has worked in the checkout, or may have. */
  shared?: true;
  /** The credential store, or place of the host's, it is in: one in the checkout itself. */
  store?: string;
  /** What kept it from being read: a write under way, its permissions, its size, or that it is a link that leads back to itself. */
  unread?: "changed" | "closed" | "large" | "round";
  way?: string;
}

/** The largest a secret file is that a folder gets a copy of, in megabytes. */
export const SECRET_MOST_MB = 16;

const UNREAD: Record<NonNullable<SecretLeft["unread"]>, string> = {
  changed: "it was being written just then. Put the file itself there.",
  closed: "its permissions keep even its owner from reading it.",
  large: `it is larger than ${SECRET_MOST_MB} MB. Put the file itself there.`,
  round:
    "it is a link that leads round in a circle. Put the file itself there.",
};

export const secretWords = {
  left: ({
    file,
    from,
    kept,
    leads,
    linked,
    shared,
    store,
    unread,
    way,
  }: SecretLeft): string => {
    const lacks = `${pathWords(file)} of ${from} isn't in your folder`;
    if (way !== undefined) {
      return `${lacks}: ${pathWords(way)} is no folder there.`;
    }
    if (unread) {
      return `${lacks}: ${UNREAD[unread]}`;
    }
    if (store !== undefined) {
      return `${lacks}: it is in ${pathWords(store)}, which no workspace reads.`;
    }
    const why = linked
      ? "it is one file with another elsewhere"
      : `it leads to ${pathWords(leads ?? file)}, outside ${from}`;
    if (kept) {
      return `${lacks}: ${why}, and it can't be brought along.`;
    }
    const since = shared
      ? `, which is not followed because a session has worked in ${from}`
      : "";
    return `${lacks}: ${why}${since}. Put the file itself there.`;
  },
};
