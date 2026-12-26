/**
 * The comments' words on the web (the artifact panel's surface brief, Placing a comment, The Comments
 * rail, A thread beside its pin, How comments reach the session).
 * The app keeps its own until its parity with the rail (words/artifacts.ts
 * holds the words both say). The dashboard renders them from here.
 */
import type { Changed, ChangedHow, ChangedThing } from "../changed-things";
import type { Unplaced } from "../comments/made-view";
import { commonWords } from "./common";
import { notSent } from "./held-sends";

/** Each kind of thing an update changes, as a person calls it. */
const THING_WORDS: Record<ChangedThing, string> = {
  whole: "Artifact",
  component: "Component",
  heading: "Heading",
  sentence: "Sentence",
  paragraph: "Paragraph",
  picture: "Picture",
  card: "Decision",
  shape: "Shape",
};

/** What an update did to it. */
const HOW_WORDS: Record<ChangedHow, string> = {
  new: "Added",
  updated: "Updated",
  gone: "Deleted",
};

export const commentWords = {
  /** A comment sent, refused by the hub: what came of it, said after the hub's sentence (`hubRefusal`). */
  notSentThen: "so nothing was sent. Send again.",
  /** A comment's Try again, refused by the hub (`hubRefusal`). */
  notGoneThen: "so the comment didn't go. Try again.",
  // The composer at the element.
  composeHint: { full: "What should change?", short: "What should change?" },
  comment: "Comment",
  /** The field of a task's comments. */
  taskHint: { full: "Add a comment", short: "Add a comment" },
  wholePage: "Whole page",
  /** A pin off the page, named by where it went: the rail row's title and the card's. */
  offPage: (away: Unplaced | undefined): string => {
    if (away?.why === "story") {
      return `Pinned in ${away.state}`;
    }
    if (away?.why === "hidden") {
      return "Element hidden";
    }
    if (away?.why !== "elsewhere") {
      return "Element gone";
    }
    const { scheme, width } = away.made;
    if (width === null) {
      return scheme === "page"
        ? "Pinned in another view"
        : `Pinned in the ${scheme} appearance`;
    }
    return scheme === "page"
      ? `Pinned at ${width} px wide`
      : `Pinned at ${width} px wide, ${scheme}`;
  },
  /** The card's line for a pin whose element is on the page but not drawn: the next step. */
  hiddenHere: "Show its element on the page to see the pin.",
  /** The card's line in a page preview for a pin made at another width or appearance, under the title that names them: the next step. On a design graph the card's Show the pin does it, and no line stands. */
  madeElsewhere: "Show the page that way to see the pin.",
  // The thread beside its pin.
  replyHint: { full: "Reply", short: "Reply" },
  reopenHint: { full: "Reply to reopen", short: "Reply to reopen" },
  reply: "Reply",
  resolve: "Resolve",
  reopen: "Reopen",
  copyLink: commonWords.copyLink,
  placeElsewhere: "Pin it somewhere else",
  /** The card's button on a design graph that sets its state, width and appearance to where a pin was made, so the pin stands on its element again. */
  showPin: "Show the pin",
  placeHere: "Tap the page where it goes.",
  deleteComment: "Delete comment",
  deleteTitle: (n: number) => `Delete comment ${n}?`,
  /** Asked under a reply he holds. */
  deleteReplyTitle: "Delete this reply?",
  deleting: "Deleting…",
  /** Delete's question answered no. */
  deleteCancel: "Cancel",
  /** The agent at work on a comment: its mark's live dot, said to a screen reader. */
  working: "The agent is working on it",
  /** Who wrote a reply the hub kept no writer of, on its speaker line. */
  agent: "Agent",
  // A thread's status line: who has the comment, never a speaker line.
  sentTo: "Sent to",
  /** The same, the hub having kept no word of which session heard it. */
  sent: "Sent",
  workingOnIt: "working on it",
  resolvedAgo: (age: string) =>
    age === "now" ? "Resolved just now" : `Resolved ${age} ago`,
  close: "Close",
  /** A pin's spot pressed: its thread opens. */
  openThread: (n: number) => `Open comment ${n}`,
  /** A comment's thread, named by its number: its card's and its sheet's label. */
  numbered: (n: number) => `Comment ${n}`,
  // The rail.
  comments: "Comments",
  searchComments: "Search comments",
  /** The search field's Clear: its words go, the field stays. */
  clearSearch: "Clear the search",
  /** The search's way out: the field folds back into its symbol. */
  /** Puts the rail's search away (its field back into Search), beside the field: never the field's own Clear. */
  cancelSearch: "Cancel",
  /** The rail's segments under its bar, read out: which comments it lists. */
  whichComments: "Which comments",
  /** The rail's Sort menu, read out: the order the rows come in. */
  order: "Order",
  /** The head's Comments, read out: the answers he hasn't read. */
  answersWaiting: (n: number) => `${n} new ${n === 1 ? "answer" : "answers"}`,
  sort: "Sort",
  newestFirst: "Newest first",
  topOfPageFirst: "Top of page first",
  onWholePage: "Comment on the whole page",
  closeComments: "Close comments",
  open: "Open",
  resolved: "Resolved",
  noneOpen: "No open comments",
  noneOpenClick: "Choose Comment, then click something on the page.",
  noneOpenTap: "Choose Comment, then tap something on the page.",
  noneResolved: "Nothing resolved yet",
  noMatch: (query: string) => `Nothing matches “${query}”`,
  attached: (n: number) => `${n} attached`,
  // Held comments (the owner, 2026-11-05): Hold beside the composer's send, Send all in the rail's bar.
  hold: "Hold",
  holdTitle: "Hold it, to send later with the others (⌥↩)",
  /** A held comment's row, and its pill's name: the agent hasn't heard it. */
  unsent: "Unsent",
  /** The rail's list of what he holds to send together. */
  held: "Held",
  /** Send all, read out. */
  sendHeldLabel: (n: number) =>
    `Send ${n} held ${n === 1 ? "comment" : "comments"}`,
  sendHeldCount: (n: number) => `Send ${n} ${n === 1 ? "comment" : "comments"}`,
  /** Send all's note field. */
  heldNoteHint: {
    full: "Add a note for the agent",
    short: "Add a note",
  },
  /** The head's Comments button, read out: what waits to be sent. */
  heldWaiting: (n: number) => `${n} unsent`,
  // The page's Send: its picks.
  send: "Send",
  sendCount: (n: number) => `Send ${n}`,
  // A comment whose delivery reached no one, and its way back.
  tryAgain: commonWords.tryAgain,
  retryComment: (n: number) => `Try comment ${n} again`,
  /** Why a mark only the page holds isn't sent, once its link has stood down past its grace: the hub can't be reached, never what closed the socket. */
  hubUnreached:
    "The hub can't be reached. It's kept on this device and goes once the hub is back.",
  /** A comment's Try again that didn't reach the hub within its bound. */
  notReachedHub:
    "This comment hasn't reached the hub, which can't be reached. It's kept on this device and goes once the hub is back.",
  /** A Send the dashboard makes whose open page didn't hand over its picks within `seconds`. */
  sendPageSilent: (seconds: number) =>
    notSent(
      `The page open here didn't hand over its picks within ${seconds} seconds (timeout). Your picks are kept on the page. Press Send again.`
    ),
  /** The page's Send, held while the hub couldn't be reached for `seconds`: the picks stay on the page and reach the hub once it is back. */
  sendHeld: (seconds: number) =>
    notSent(
      `The hub couldn't be reached for ${seconds} seconds. Your picks are kept on this page and reach the hub once it's back; press Send again then.`
    ),
  // Changed since you looked: the tag over the page, and what a screen reader hears.
  changedSince: (n: number) => `${n} changed since you looked`,
  /** The changes tag on its tour: where it stands, with its noun kept. */
  changeOf: (k: number, n: number) => `Change ${k} of ${n}`,
  previousChange: "Previous change",
  nextChange: "Next change",
  newAnswer: "New answer",
  // What changed for a comment: its thread's change lines, the rail's To check, the turn's chips.
  changed: "Changed",
  /** A change chip, read out and its tip: the kind of thing, what happened to it, and its words. One from before the hub said which: that it changed. */
  changeChip: (words: string, changed: Changed | null) =>
    changed
      ? `${THING_WORDS[changed.thing]} ${HOW_WORDS[changed.how].toLowerCase()}: ${words}`
      : `Changed: ${words}`,
  /** What happened to a changed thing: its chip's status, said. */
  changedHow: (how: ChangedHow) => HOW_WORDS[how],
  toCheck: "To check",
  /** A comment whose element an update changed and the agent never answered. */
  changedNoAnswer: "changed, no answer",
  answered: "answered",
  askAgain: "Ask again",
  askingAgain: "Asking again…",
  /** A change line's revision. */
  revision: (n: number) => `rev ${n}`,
  /** A change line's count of revisions that changed it since he looked. */
  times: (n: number) => `${n} times`,
  /** A change line's move: what it came after, then and now. */
  moved: (before: string, after: string) =>
    `moved from after ${before || "the start"} to after ${after || "the start"}`,
  /** A change line whose words run past its lines: opened in place, and folded again. */
  more: "More",
  less: "Less",
  /** The note over a pin's change lines when the oldest were let go past the most a thread keeps. */
  earlierLines: (count: number) =>
    `${count} earlier change ${count === 1 ? "line was" : "lines were"} let go; the oldest shown is not the first.`,
  /** A change line's thing put in: no before. */
  added: "added",
  /** The link to the hub lost: what the person's comments wait for. */
  hubAway: "Can't reach the hub",
  /** What waits unsent from before an update (core unsent-words.ts): one comment's, or all of an artifact's at once, deleted. */
  deleteOne: "Delete",
  deleteUnsent: (n: number) => `Delete ${n} unsent`,
  deleteUnsentTitle: (n: number) =>
    n === 1 ? "Delete what you didn't send?" : `Delete ${n} unsent comments?`,
  deleteUnsentBody: "This can't be undone.",
  /** A comment sent once what it was put on is gone from the page. */
  placeGone:
    "This comment's place is gone from the page, so it wasn't kept. Click the page again.",
  /** A link to another CawCo thing on a page opened with no dashboard round it, which holds no panel to open it in. */
  opensInDashboard:
    "It opens from CawCo's dashboard; this tab shows the page alone.",
  noneToCheck: "All looked at",
  noneToCheckHint: "What an update changes shows here until you look at it.",
} as const;
