/**
 * Which tab this is, and which of this browser's others are open: what a
 * draft store asks before it hands one tab's words to another
 * (kept-drafts.ts).
 *
 * A tab's name is in its own storage only from its page's leaving to its
 * return, so a reload keeps the name and a tab duplicated from an open one
 * finds none to copy. Who is open is asked of the tabs themselves, on a
 * channel: each says so as it starts and when asked, and says when it
 * leaves. Web Locks would say it outright, but exist only in a secure
 * context, and the dashboard is opened over plain http too
 * (platform/id.ts). A tab that crashed never said it left, so one last heard
 * of as open is asked again before it is taken for gone.
 */
import { on } from "svelte/events";
import { newId } from "#lib/platform/id.js";
import { store, stored, unstore } from "#lib/platform/storage.js";

/** How long a tab has to answer. Our call: it takes a few ms unless its page is busy. */
const ANSWER_MS = 150;
/** Named for the drafts that asked first, Configure's: a tab reloading into this build has its name there. */
const TAB_KEY = "cawco:editor-drafts-tab";
/** The name again, kept all along: a tab that starts with this one alone is a copy, or was closed by a crash. */
const WAS_KEY = "cawco:tab-was";
const CHANNEL = "cawco-tabs";

/**
 * `who`: which tabs are open; `here`: this one is; `gone`: it left; `took`:
 * a draft of `of`'s was taken, for a gone tab's; `turn`: a tab's word to
 * itself ({@link rest}).
 */
type Said =
  | { says: "gone" | "here" | "turn" | "who"; tab: string }
  | { of: string; says: "took"; tab: string };

let name = "";
let channel: BroadcastChannel | null = null;
/** The channel's other end in this same page, which `channel` hears. */
let echo: BroadcastChannel | null = null;
/** Those waiting for this tab's own `turn` to come round. */
const turns = new Set<() => void>();
/** The other tabs heard of as open. */
const others = new Set<string>();
/** The tabs asked as this one started have had their time to answer. */
let answered: Promise<void> = Promise.resolve();
let copy: Promise<boolean> = Promise.resolve(false);
const hearing = new Set<(tab: string) => void>();
const losing = new Set<() => void>();

/**
 * The time a tab has to answer, and every answer that came in it heard: a
 * page still drawing runs a timer that is due before the messages already
 * waiting, so the time ends once a word sent after it has come round.
 */
const rest = async (): Promise<void> => {
  await new Promise((resolve) => {
    setTimeout(resolve, ANSWER_MS);
  });
  await new Promise<void>((resolve) => {
    if (!echo) {
      resolve();
      return;
    }
    turns.add(resolve);
    echo.postMessage({ says: "turn", tab: tab() } satisfies Said);
  });
};

/** This tab's name, the same over a reload. */
export function tab(): string {
  name ||= newId();
  return name;
}

/** `one` was last heard of as open. */
export const isOpen = (one: string): boolean => others.has(one);

/** Whether `one` is gone, asked again where it was last heard of as open. */
export async function isGone(one: string): Promise<boolean> {
  if (!others.has(one)) {
    await answered;
    return !others.has(one);
  }
  const answer = new Promise<boolean>((resolve) => {
    const off = onHere((said) => {
      if (said === one) {
        off();
        resolve(false);
      }
    });
    rest().then(() => {
      off();
      resolve(true);
    });
  });
  say({ says: "who", tab: tab() });
  const left = await answer;
  if (left) {
    others.delete(one);
  }
  return left;
}

/** This tab was duplicated from one still open: what its storage holds of that tab's work is that tab's. */
export const isCopy = (): Promise<boolean> => copy;

/** Hears each tab that says it is open, by name; returns the stop. */
export function onHere(hear: (tab: string) => void): () => void {
  hearing.add(hear);
  return () => hearing.delete(hear);
}

/** Hears that another tab took a draft of this one's for a gone tab's: what it holds is written again. Returns the stop. */
export function onTaken(hear: () => void): () => void {
  losing.add(hear);
  return () => losing.delete(hear);
}

/** Tells `of` that this tab took its draft. */
export const sayTaken = (of: string): void =>
  say({ says: "took", of, tab: tab() });

function say(said: Said): void {
  channel?.postMessage(said);
}

function heard(said: Said): void {
  if (said.says === "gone") {
    others.delete(said.tab);
    return;
  }
  if (said.says === "turn") {
    if (said.tab === name) {
      for (const come of turns) {
        come();
      }
      turns.clear();
    }
    return;
  }
  others.add(said.tab);
  if (said.says === "here") {
    for (const hear of hearing) {
      hear(said.tab);
    }
  } else if (said.says === "who") {
    say({ says: "here", tab: tab() });
  } else if (said.says === "took" && said.of === name) {
    say({ says: "here", tab: tab() });
    for (const hear of losing) {
      hear();
    }
  }
}

/** This tab named and announced, and the others asked for; the app starts it first (start.ts `startApp`). Returns its stop. */
export function startTabs(): () => void {
  const kept = stored("session", TAB_KEY);
  const was = stored("session", WAS_KEY);
  name = kept ?? newId();
  const here = () => {
    unstore("session", TAB_KEY);
    store("session", WAS_KEY, tab());
  };
  here();
  const opened = new BroadcastChannel(CHANNEL);
  channel = opened;
  echo = new BroadcastChannel(CHANNEL);
  opened.onmessage = ({ data }: MessageEvent<Said>) => heard(data);
  say({ says: "here", tab: name });
  say({ says: "who", tab: name });
  answered = rest();
  copy =
    kept === null && was !== null
      ? isGone(was).then((gone) => !gone)
      : Promise.resolve(false);
  const leave = () => {
    store("session", TAB_KEY, tab());
    say({ says: "gone", tab: tab() });
  };
  const offHide = on(window, "pagehide", leave);
  // Back from the browser's page cache.
  const offShow = on(window, "pageshow", ({ persisted }) => {
    if (persisted) {
      here();
      say({ says: "here", tab: tab() });
    }
  });
  return () => {
    offHide();
    offShow();
    leave();
    opened.close();
    channel = null;
    echo?.close();
    echo = null;
  };
}
