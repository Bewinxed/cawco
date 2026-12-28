/**
 * What a session's transcript and its composer say: a message's actions,
 * an edit's controls, the send. The dashboard renders them from here.
 */
export const transcriptWords = {
  /** After a tool call's sentence, when it failed. */
  callFailed: "failed",
  /** After a tool call's sentence, when the person denied it at its ask. */
  callDenied: "denied",
  /** On a call a hook changed before it ran: the hook, null where its harness doesn't say which. */
  changedBy: (hook: string | null) => `Changed by ${hook ?? "a hook"}`,
  /** That hook's own field in the call's opened row, where its name stands whole. */
  changedByField: "Changed by",
  /** Over that call as it was before the change, in its opened row. */
  asMade: "As the agent made it",
  /** A record opened at (a find's match, a link to a moment) that is taking a while to be read back to. */
  seeking: "Going back to that moment…",
  /** The same, once the hub has read the conversation to its start and it is not there. */
  momentGone: "That moment isn't in this session any more.",
  /** The same, when the hub or its machine didn't answer, beside Try again: `why` is the read's own sentence. */
  momentUnread: (why: string) => `That moment couldn't be reached. ${why}.`,
  /** The same, held and drawn by nothing here. */
  momentNotShown: "That moment can't be shown here.",
  /** The note on an answer recorded from the person's words: `session` names the session that recorded it. */
  recordedBy: (session: string) => `Recorded by ${session}`,
  /** The toast when a stored composer draft was dropped to keep the stored drafts under their size cap: `what` names the draft by its first words. */
  draftDropped: (what: string) =>
    `Storage for unsent drafts was full, so the oldest draft was dropped: ${what}`,
  /** The toast when an unsaved Configure editor's edits were dropped for the same reason: `where` is the editor's path. */
  editorDraftDropped: (where: string) =>
    `Storage for unsaved edits was full, so the oldest unsaved edits were dropped: ${where}`,
  /** A tab's details card, and the tabs of a pane's group. */
  sessionDetails: "Session details",
  /**
   * A transcript started outside CawCo (in a terminal, the desktop app, an
   * IDE), open on its page and not yet written to: the line over its
   * composer.
   */
  startedOutside: "Started outside CawCo. A message resumes it here.",
  /** The transcript's line while its first message resumes it as a session of CawCo's. */
  resuming: "Resuming in CawCo…",
  /** Its details card, under the settings it resumes with: what they are. */
  resumesWith: "A message resumes it with these.",
  /** The same line while its machine reads what it ran with. */
  readingRun: "Reading what it ran with…",
  /** A model or effort chip for a value nothing it stored names: its harness takes its own. */
  ownDefault: "Default",
  ownDefaultWhy: (harness: string) =>
    `Nothing it stored names one, so ${harness} uses its own.`,
  /**
   * The account chip for a transcript kept under the machine's own sign-in
   * when that sign-in is no account of CawCo's: it names no account until
   * one is picked.
   */
  machineSignIn: "No account",
  /**
   * A first message refused before anything ran: the transcript's sign-in
   * is no account of CawCo's on its machine, and nothing picks one for it.
   * The card's title, then its line with the two ways on, `email` the
   * sign-in; and the line when its machine keeps no sign-in for it.
   */
  notResumed: "Not resumed",
  noAccount: (machine: string, email: string) =>
    `It ran as ${email}, which is no account of CawCo's on ${machine}. Move ${machine}'s sign-in into CawCo in Configure, or pick an account in this session's details.`,
  noSignIn: (machine: string) =>
    `${machine} keeps no sign-in for it. Pick an account in this session's details.`,
  /** A resume or a reading the machine did not answer in time ({@link didntAnswer}'s outcome). */
  resumeUnknown: "whether the session was resumed is not known",
  ranWithUnknown: "what it ran with is not known",
  /** A resume refused here: its harness has permission modes and its machine read none to resume it in. */
  noModeRead: (machine: string) =>
    `${machine} read no permission mode to resume it in. Try again.`,
  /**
   * The tab strip's name: its tabs are chats and projects alike. In a split
   * each strip says its group's number, the one Move to group names.
   */
  openTabs: (group: number, groups: number): string =>
    groups > 1 ? `Open tabs, group ${group}` : "Open tabs",
  /** A tab's menu: its place in the workspace's groups, for a chat's tab and a project's alike. */
  splitRight: "Split right",
  splitDown: "Split down",
  moveToGroup: (group: number): string => `Move to group ${group}`,
  closeTab: "Close",
  closeOthers: "Close others",
  /** The phone's switcher over every open conversation: the tab menu's item that opens it with a tap, and its list's name. */
  openConversations: "All open",
  /** The switcher's group of conversations in no project. */
  noProject: "No project",
  /** The transcript's landmark, as a screen reader names it. */
  transcript: "Session transcript",
  /** The recall wheel over what was sent: its name, a send that didn't go, its empty rows, and the draft's row. */
  recallList: "What you sent here",
  recallNotSent: "Not sent",
  recallNoMatch: "Nothing you sent here matches",
  recallNone: "Nothing sent here yet",
  recallDraft: "Your draft, type to search",
  /** A failed turn's title where the harness gave none of its own. */
  turnFailed: "Turn failed",
  /** The composer's send. */
  sendMessage: "Send message",
  /**
   * The composer's hint where its host names none: in full where the field
   * holds it on one line, else its first part (transcript/field-hint). It
   * names no one: the conversation he is in already says who he talks to.
   */
  composerPlaceholder: {
    full: "Type / for commands, @ to mention",
    short: "Type / for commands",
  },
  /** The composer's field, read out where its host names it nothing else. */
  composerLabel: "Message",
  /** A message's actions, on its speaker line. */
  copyMessage: "Copy message",
  editMessage: "Edit message",
  forkFromHere: "Fork from here",
  /** A touch screen's handle to them, and the sheet it opens with its rows. */
  messageActions: "Message actions",
  messageSheet: "Message",
  copyRow: "Copy",
  editRow: "Edit",
  /** A queued message's way back, at rest in its well. */
  editInPlace: "Edit in place",
  removeFromQueue: "Remove from queue",
  /** An answer that still waits: it is taken back, and its question stands again. */
  changeAnswer: "Change answer",
  /** An answer that ended unsent, before why. */
  answerNotSent: "Couldn't send that answer.",
  /** A failed send's way back, at rest in its well. */
  retrySend: "Retry",
  editFailed: "Edit",
  removeFailed: "Remove",
  /** An edit's controls. */
  cancelEdit: "Cancel edit",
  sendEdited: "Send edited message",
  /** What sending one costs, before the press. */
  editCost: "Replaces everything after it",
  /** Its pictures are read back from the hub first. */
  editReading: "Its pictures are still loading. Send once they show.",
  /** Its pictures couldn't be read. */
  editUnread:
    "Couldn't load a picture it carried: the hub didn't give it. Cancel and edit again once the hub answers, or attach it here.",
  /** Files the hub holds no copy of to send again, by name. */
  editFilesGone: (names: string[]) =>
    `CawCo has no copy of ${names.join(", ")} to send again. Attach ${names.length === 1 ? "it" : "them"} here if the message needs ${names.length === 1 ? "it" : "them"}.`,
  /** A send the hub refused, with what it said. */
  notSent: "Couldn't send that message.",
  /** A stored session's menu: its words carried into a new session. */
  continueInNew: "Continue in new session…",
  /** An agent's block in its reply (InlineBlock, tsk-330): its act, floating over it. */
  keepAsArtifact: "Keep as artifact",
  /** On a block a later version under its name replaced: the way to that version. */
  jumpToLatestVersion: "Jump to latest version",
  /** On a block moved into an artifact: the way to it, by its title. */
  openArtifact: (title: string): string => `Open ${title}`,
  /** Under a block naming components the block library lacks: what was left out. */
  blockDropped: (names: readonly string[]): string =>
    `This block uses ${names.join(", ")}, which CawCo's blocks don't have, so ${names.length > 1 ? "they're" : "it's"} left out.`,
  /** A block kept as an artifact: what the panel's head asks of the person. */
  keptBlockAsk: (title: string): string =>
    `Pin anything in ${title} that reads wrong`,
  /** A kept block refused for its size, in KiB, and the most a block holds. */
  blockTooLarge: (kib: number, most: number): string =>
    `The block is ${kib} KiB; a block holds ${most} KiB at most. Split it.`,
  /** A kept block refused for OpenUI Cloud markers in its program. */
  blockCloudMarkers:
    "The block carries OpenUI Cloud markers: a block is a program alone, and runs no scripts.",
  /** A kept block refused for an action in its program, by the action's name. */
  blockAction: (action: string): string =>
    `@${action} is an action: a block runs none.`,
  /** A kept block refused for a URL in its words (hub decision-program.ts), the URL's start quoted. */
  blockUrlRefused: (url: string): string =>
    `“${url}” is a URL: a block reaches no network. Show a file with Image, Video or Audio, or write what it shows into the block.`,
  /** A kept block refused for a file its Image, Video or Audio can't name (core `blockFile`): empty, a web address, or climbing out with `..`. */
  blockFileRefused: (file: string): string =>
    `“${file}” names no file a block can show: give an absolute path on your machine, or a path in the project's folder.`,
  /** A kept block refused for a path in the project's folder, written by a session in no project. */
  blockFileNoProject: (file: string): string =>
    `“${file}” is a path in a project's folder, and this session is in no project: give its absolute path on your machine.`,
  /** Where a block's picture, clip or sound would stand when it names no file a block can show. */
  blockFileUnshown: (file: string): string =>
    `“${file}” isn't a file this block can show.`,
  /** Where a block's picture would stand when it didn't load. */
  blockPictureFailed: (alt: string): string => `${alt} didn't load.`,
  /** A block's picture, pressed: it opens full size. */
  blockPictureOpen: (alt: string): string => `Open ${alt} full size`,
  /** A replaced block's clip, still: what it was. */
  blockVideoStill: "Video",
  /** A replaced block's sound, still: what it was. */
  blockAudioStill: "Sound",
  /** A block's slideshow: the slide it shows, of how many. */
  blockSlideCount: (at: number, of: number): string => `${at} of ${of}`,
  blockSlidePrevious: "Previous slide",
  blockSlideNext: "Next slide",
  /** A block's slideshow, as a reader is told it. */
  blockSlides: (of: number): string => `Slideshow, ${of} slides`,
  /** A block's Preview naming no page artifact of its conversation. */
  blockPageMissing: (name: string): string =>
    `No page named “${name}” in this conversation.`,
  /** A block's Preview whose page didn't open, the hub's words after. */
  blockPageFailed: (name: string, why: string): string =>
    `${name} didn't open: ${why}`,
  /** A block's Preview's frame, as a reader is told it. */
  blockPageFrame: (title: string): string => `Page: ${title}`,
  /** A block's Pick its id can't keep (core `DECISION_ID`), as its agent reads it. */
  blockPickId: (id: string): string =>
    `its id “${id}” is not lowercase letters, digits and dashes.`,
  /** A block's Pick with no question, as its agent reads it. */
  blockPickNoQuestion: "it asks no question.",
  /** A block's Pick with fewer than two options, as its agent reads it. */
  blockPickFewOptions: "it needs two or more Options.",
  /** A block's Pick two of whose options share a label, as its agent reads it. */
  blockPickSameLabel: (label: string): string =>
    `two of its Options are labelled “${label}”: the answer reaches you by the label, so each needs its own.`,
  /** A block's Pick one of whose options has no label, as its agent reads it. */
  blockPickNoLabel:
    "an Option has no label: the answer reaches you by the label.",
  /** A block's Pick recommending more than one option, as its agent reads it. */
  blockPickRecommended: "it recommends more than one Option; give one.",
  /** A block's Pick that says nothing of what waits on it, as its agent reads it. */
  blockPickWaiting:
    "it says what waits on the answer: `stopped` (what your work holds until it), `goesOn` (what you carry on with), or both.",
  /** A block's Pick with no kind, or one it doesn't know, as its agent reads it. */
  blockPickKind: (kinds: string): string =>
    `it names its kind, the 7th argument, one of ${kinds}: "look" when the choice is how something looks, moves or sounds.`,
  /** A block's Pick that recommends an option with no reason, as its agent reads it. */
  blockPickWhy:
    "it recommends an Option without `why`: give the one reason, and in `doubt` what would change it.",
  /** What a session is told of a Pick in its reply that the hub could not ask (hub block-picks.ts), the reason after. */
  blockPickRefused: (block: string, pick: string, why: string): string =>
    `The Pick “${pick}” in your block “${block}” was not asked: ${why} Write the block again under the same name with the Pick fixed.`,
  /** What a session is told of its block's open question that its newest version of the block no longer holds. */
  blockPickGone: "its block's newest version no longer holds its Pick",
  /** A block's Pick answered from the phone or Mac app, by the device's name. */
  blockPickAnsweredOn: (device: string): string => `Answered on ${device}`,
  /** A block's Pick answered from an app the hub knows no name of. */
  blockPickAnsweredInApp: "Answered in the app",
  /** A block's Pick answered by another session (a delegate's parent), by its name. */
  blockPickAnsweredBy: (session: string): string => `Answered by ${session}`,
  /** A block's Pick answered by a session the hub knows no name of. */
  blockPickAnsweredBySession: "Answered by another session",
  /** A block's Pick recorded from his words elsewhere, by the session that recorded them. */
  blockPickRecordedBy: (session: string): string =>
    `Recorded by ${session} from your words`,
  /** A block's Pick recorded from his words, by a session the hub knows no name of. */
  blockPickAnsweredInWords: "Answered in your words",
  /** A block's Pick answered in the agent's own interface. */
  blockPickAnsweredInHarness: "Answered in the agent's own interface",
  /** A block's Pick answered in words no option has (Other, or recorded from his message): what he said, quoted. */
  blockPickOwnWords: (words: string): string => `You said “${words}”`,
  /** A block's Pick he put down without an answer. */
  blockPickDismissed: "Dismissed",
  /** A block's Pick that no longer waits on him: its agent took it back, or its session ended. */
  blockPickWithdrawn: "No longer asked",
  /** A press on a block's Pick whose question is no longer open. */
  blockPickClosed: "This question is closed.",
  /** A block's Pick whose answer the hub didn't take, its reason unsaid. */
  blockPickNotSent: "Your answer wasn't sent.",
  /** A block's Pick whose answer the hub didn't take, with its reason. */
  blockPickRefusedAnswer: (why: string): string =>
    `Your answer wasn't sent: ${why}`,
  /** A block's Preview: the press that opens its page or design in the panel. */
  blockOpenInPanel: "Open in panel",
  /** A block's Preview that didn't open in the panel, the hub's words after. */
  blockOpenFailed: (title: string, why: string): string =>
    `${title} didn't open: ${why}`,
  /** A block's Preview naming no page or design of its conversation. */
  blockArtifactMissing: (name: string): string =>
    `No page or design named “${name}” in this conversation.`,
  /** A replaced block's page or design that no picture was kept of for this version, by its name. */
  blockNoStill: (title: string): string =>
    `No picture of ${title} was kept for this version`,
  /** A kept block refused for markup in its words, the markup's start quoted. */
  blockMarkupRefused: (markup: string): string =>
    `“${markup}” holds markup: a block's words are plain.`,
};
