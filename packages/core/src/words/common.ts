/**
 * Words many places say alike: a retry, a save, a new session. Each is
 * spelled here once, and every component that says it, and every feature's
 * words that carry it under their own name (configureWords.tryAgain,
 * mcpWords.save, …, which the app reads through Words.generated.swift),
 * takes it from here.
 */
export const commonWords = {
  /** Asks again for what failed to be read or done. */
  tryAgain: "Try again",
  /** Try again while it asks. */
  tryingAgain: "Trying again…",
  /** Empties a search that found nothing: a no-results empty's way back. */
  clearSearch: "Clear search",
  /** Lifts a filter that left nothing: a no-results empty's way back. */
  clearFilter: "Clear filter",
  /** An editor's save, once what it edits exists. */
  saveChanges: "Save changes",
  /** Starts a session: the strip's +, the dialog's title. */
  newSession: "New session",
  /** Asks every source whether a newer version is out. */
  checkForUpdates: "Check for updates",
  /** Fetches a refused or stale copy again. */
  fetchAgain: "Fetch again",
  /** No machine has joined the fleet, where a page needs one. */
  noMachines: "No machines yet",
  /** The fleet is not read yet: the home's status line, a session's surface. */
  readingTheFleet: "Reading the fleet…",
  /** Copies a command to run in a terminal. */
  copyCommand: "Copy command",
  /** The session a thing came from, when its title isn't known. */
  itsSession: "Its session",
  /** A session, a task or a page waits on the person: the state word. */
  needsYou: "Needs you",
  /** A picture's open act (an option's, OptionShown): what opens large, by its name. */
  openNamed: (name: string) => `Open ${name}`,
  /** The house's picture viewer, at an option of a question still asked: the option's own press. */
  pickThis: "Pick this",
  /** A pick drawn compact (OptionCard): opens it full size, where it is decided. */
  openToDecide: "Open to decide",
  /** A row's or a head's ⋯, named for what it holds. */
  moreFor: (label: string) => `More for ${label}`,
  /** Copies a thing's own address: a tab's menu, a sheet's head, a pin's thread. */
  copyLink: "Copy link",
  /** Sends again what the hub never took: a message's, a comment's line. */
  sendAgain: "Send again",
  /**
   * A sign-in's button while one is under way: a fresh sign-in in a new
   * tab, the one under way dropped at the hub.
   */
  signInAgain: "Sign in again",
  /** Back, the chevron alone, named by where it goes (DESIGN.md, The Title Bars Follow Liquid Glass Rule). */
  backTo: (place: string) => `Back to ${place}`,
  /** Close, the close symbol alone: a sheet's, a card's, a column's. */
  close: "Close",
  /** Dives into a session from where it is glanced at: the peek, its card. */
  openSession: "Open session",
};
