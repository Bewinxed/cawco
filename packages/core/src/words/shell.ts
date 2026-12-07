/**
 * What the dashboard's frame says around every page: the theme switch, the
 * jump to a session, the error page, the empty fleet, a transcript catching
 * up, a fault's details. The dashboard renders them from here.
 */
export const shellWords = {
  /** The theme switch, named for the theme it stands in. */
  lightMode: "Light mode",
  darkMode: "Dark mode",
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
  /** The phone sheet's search, by what it finds. */
  searchAll: "Search sessions, projects, machines",
  /** The app's places: the board of every machine's sessions, and the files of the conversation on screen. */
  fleet: "Fleet",
  files: "Files",
  /** The Files row's name with its count. */
  filesCounted: (count: number) => `Files, ${count}`,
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
   * which reads nothing more until the update toast's reload: the lead, then
   * how it catches up.
   */
  /** The lead: the page stopped reading the hub. */
  staleLead: "CawCo updated, so this page has stopped updating.",
  /** The update toast offers the new build: its Update now catches the page up. */
  staleOffered: "Update now to catch up.",
  /** The dashboard's server doesn't run the new build yet: a reload would load this one. */
  staleBuild: "It can update once the dashboard serves the new build.",
};
