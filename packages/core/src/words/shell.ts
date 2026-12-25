/**
 * What the dashboard's frame says around every page: the theme switch, the
 * jump to a session, the error page, the empty fleet, a transcript catching
 * up, a fault's details. The dashboard renders them from here.
 */
export const shellWords = {
  /** The theme switch, named for the theme it stands in. */
  lightMode: "Light mode",
  darkMode: "Dark mode",
  systemMode: "Match device",
  /** The Font menu beside it: its button, and each font set by name. */
  font: "Font",
  fontSets: {
    source: "Source",
    plex: "IBM Plex",
    atkinson: "Atkinson Hyperlegible",
  },
  /** The ⌘K search's button. */
  jumpToSession: "Jump to session",
  /** The error page's title, a missing page or any other failure. */
  pageNotFound: "Page not found",
  somethingWentWrong: "Something went wrong",
  /** The search (⌘K): beside Caw in a desk's bar, beside Start session in a phone's sheet. */
  search: "Search",
  /** The app's place: the board of every machine's sessions. */
  fleet: "Fleet",
  /** The sessions page with no machine to run on. */
  noMachines: "Connect a machine to run sessions",
  noneOnline: "None of your machines are online",
  /** Under it: what a machine is for, then where to look once some dropped. */
  noMachinesLine:
    "Sessions run on your own machines. Install CawCo on one and it joins this fleet.",
  noneOnlineLine:
    "Sessions run on a machine that is online. See which ones dropped and why.",
  /** A transcript reading what it missed. */
  catchingUp: "Catching up…",
  /** A cut error's way to its whole text. */
  wholeError: "Show the whole error",
  /** A fault's folded words: what refused it, word for word. */
  showDetails: "Show details",
  hideDetails: "Hide details",
  /** Where a copy the browser refused can still be copied by hand. */
  fromShowDetails: "from Show details",
  /*
   * The connection band on a page built for an older wire than the hub's,
   * which hears and sends nothing more until it updates: the lead, then
   * Update now, or that it waits for the new version (pane-said.ts).
   */
  /** The lead: the page stopped reading the hub. */
  staleLead: "CawCo updated, so this page has stopped updating.",
  /** Loads the new build, from the band and a conversation's row alike. */
  updateNow: "Update now",
  /** What such a page was asked to send, and did not. */
  staleRefused: "This page is out of date. Update it, then try again.",
};
