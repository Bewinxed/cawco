/**
 * The sidebar's words, for the dashboard and the native app alike.
 *
 * The dashboard imports this module; `bun run words` writes it into the app
 * as `Words.Sidebar` (CawCoCore/Words.generated.swift), and `words:check`
 * fails the typecheck chain when that file is stale. So a word is changed
 * here or nowhere.
 */
export const sidebarWords = {
  /** A session renamed, refused by the hub: what came of it, said after the hub's sentence (`hubRefusal`). */
  notRenamedThen: "so it was not renamed.",
  /** A session's Stop or Discard with no word from the hub: what is known of it (`hubRefusal`). */
  notKnownStoppedThen: "so whether it stopped is not known. Try again.",
  /** A scratch session kept, refused by the hub: what came of it (`hubRefusal`). */
  notKeptThen: "so it was not kept.",
  /** A session removed, refused by the hub: what came of it (`hubRefusal`). */
  sessionNotRemovedThen: "so the session was not removed. Try again.",
  /** A workspace's held files unread, the hub refusing: what came of it (`hubRefusal`). */
  heldUnreadThen: "so what the workspace holds is unread.",
  /** A workspace archived, refused by the hub: what came of it (`hubRefusal`). */
  notArchivedThen: "so the workspace was not archived. Try again.",
  /**
   * The archive confirm's line (dashboard LiveSessionMenu) when what the
   * workspace serves still waits on the person, `names` each artifact's
   * name: confirming archives it anyway. The one name is read as the list
   * of one (`join`), the subset the Swift words take (scripts/words-swift.ts).
   */
  archiveStillWaiting: (names: readonly string[]) =>
    names.length === 1
      ? `${names.join(", ")} still waits on you and goes with it.`
      : `${names.join(", ")} still wait on you and go with it.`,
  /** A session row's menu item for its workspace of its own, and its confirm's button (dashboard LiveSessionMenu). */
  archiveWorkspace: "Archive workspace",
  /** The archive confirm's button while it runs. */
  archiveWorkspacePending: "Archiving…",
  /** The archive confirm's title, when the workspace holds nothing that is nowhere else. */
  archiveWorkspaceTitle: "Archive this workspace?",
  /** The archive confirm's first line for a workspace whose record `file` is damaged. */
  archiveWorkspaceDamaged: (file: string) =>
    `Its record ${file} is damaged, so it cannot run.`,
  /** The archive confirm's line naming what goes, on the machine `where`. */
  archiveWorkspaceGoes: (where: string) =>
    `Archiving deletes its private copy, its boundary and its records on ${where}, for good. Your folder stays as it is, and every other workspace runs as before.`,
  /** The same for a session that worked on the machine itself, with no private copy. */
  archiveHostGoes: (where: string) =>
    `Archiving deletes its scratch folder on ${where}. Anything in the outputs folder there is saved first. The folder it worked in stays as it is.`,
  /** The archive confirm's title, when the workspace holds work that is nowhere else. */
  archiveHeldTitle: "This workspace holds work that is nowhere else",
  /** What the workspace's private copy of `path` on `machine` holds, `holds` and `size` its machine's words. */
  archiveHeldWhat: (
    path: string,
    machine: string,
    holds: string,
    size: string
  ) =>
    `Its private copy of ${path} on ${machine} holds ${holds}, ${size} in all.`,
  /** What Save and archive does with that. */
  archiveHeldSave: "It comes back if the session continues.",
  /** That line for a folder workspace whose `machine` runs a CawCo too old to bring it back. */
  archiveHeldUpdateFirst: (machine: string) =>
    `It is saved, but can only come back once CawCo on ${machine} is updated.`,
  /** The held confirm's two buttons and the one running. */
  archiveHeldKeep: "Keep",
  archiveHeldConfirm: "Save and archive",
  archiveHeldPending: "Saving…",
  /** After an archive whose workspace no longer had all the work it was known to hold: the hub's words say what (core words/work.ts `missing`). */
  archivedMissing: "Archived, but some of its work is missing",
  /** After an archive whose workspace had outputs nobody was handed: the hub's words say where they are (core words/work.ts `outputsSaved`). */
  archivedOutputs: "Archived, with files left in its outputs",
  /** What deleting or discarding a session does to the folder it worked in on `machine`: it goes, holding nothing the repository lacks. */
  folderGoes: (path: string, machine: string) =>
    `Its folder ${path} on ${machine} is deleted too.`,
  /** Added to it when only the folder's git history names some commits: they are saved first. */
  folderDropped: "Commits only its reflog has are saved in ~/.cawco/carries.",
  /** The same, for one holding work that is nowhere else: `holds` its machine's words. */
  folderStays: (path: string, machine: string, holds: string) =>
    `Its folder ${path} stays on ${machine}, because it holds work that is nowhere else: ${holds}.`,
  /** The same, for one that holds nothing but where `programs`, by name, go on running. */
  folderInUse: (path: string, machine: string, programs: string) =>
    `Its folder ${path} on ${machine} is deleted too, but not while a program runs in it: ${programs}.`,
  /** The same, when its machine didn't say what the folder holds. */
  folderUnread: (path: string, machine: string) =>
    `Its folder ${path} on ${machine} is deleted too, unless it holds work that is nowhere else.`,
  /** The projects list is empty and no machine runs CawCo yet. */
  noProjectsNoMachines:
    "No projects yet. Start one with New project. Once CawCo runs on a machine, its checkouts group here too.",
  /** The projects list is empty while machines are joined. */
  noProjects: "No projects yet. Name a checkout to group its sessions.",
  /** The phone's and narrow window's burger, which opens the sidebar over the page. */
  openNavigation: "Open navigation",
  /** The sessions' sort: its button, named with the order it holds, and the order by last activity. */
  sortSessions: (order: string) => `Sort sessions, currently ${order}`,
  lastActivity: "Last activity",
  /** A project's count in Projects, as the switch that unfolds its running sessions under its row. */
  showRunning: (project: string) => `Show ${project}'s running sessions`,
  hideRunning: (project: string) => `Hide ${project}'s running sessions`,
  /** A project group's mark in Recent: the switch that unfolds the sessions listed under it. */
  showSessions: (project: string) => `Show ${project}'s sessions`,
  hideSessions: (project: string) => `Hide ${project}'s sessions`,
  /** The sidebar's one list of the sessions the person started or wrote in. */
  recent: "Recent",
  /** Recent with nothing in it. */
  recentNone: "Sessions you start or write to land here.",
  /** The groupings menu on Recent, on its Older and on Projects: its button's name. */
  groupSessions: "Group sessions",
  groupOlder: "Group older sessions",
  groupProjects: "Group projects",
  /** The groupings menu's columns: the first level, then each one under it. */
  groupBy: "Group by",
  thenBy: "Then by",
  /** What a level groups by. */
  byDay: "Day",
  byProject: "Project",
  byTime: "Time",
  byArea: "Area",
  byMachine: "Machine",
  /** The filter menu beside the groupings on Recent: its button's name, its heading, and its two switches. */
  filterSessions: "Filter sessions",
  filterShow: "Show",
  showDelegates: "Delegates",
  showUnattended: "Automatic sessions",
  /** The mark on a session the hub or Caw started on their own: what started it, for screen readers. */
  startedByEvent: "Started by an event",
  startedByTask: "Started by a task",
  startedByRoutine: "Started by a routine",
  /** The day groups: a session falls in the day the person last wrote to it or started it. */
  today: "Today",
  yesterday: "Yesterday",
  threeDays: "Past 3 days",
  older: "Older",
  /** Older's groups by time, by when a session was last active: these two, then calendar months. */
  pastWeek: "Past week",
  weekBefore: "Week before",
  /** Older's last row: its sessions last active over a week ago. */
  overWeek: (count: number) => `${count} over a week old`,
  /** What a folded group holds, for screen readers: its sessions, those waiting on the person, those that failed. */
  holdsSessions: (count: number) =>
    count === 1 ? "1 session" : `${count} sessions`,
  holdsNeeds: (count: number) =>
    count === 1 ? "1 needs you" : `${count} need you`,
  holdsFailed: (count: number) => `${count} failed`,
  /** The group of sessions in no project, and of projects in no area. */
  noProject: "No project",
  noArea: "No area",
  /** A session whose turn ended with nothing left to start it again: the person's move. */
  yourTurn: "Your turn",
  /** The top bar's button that puts the sidebar away on a desk, and brings it back. */
  hideSidebar: "Hide sidebar",
  showSidebar: "Show sidebar",
};
