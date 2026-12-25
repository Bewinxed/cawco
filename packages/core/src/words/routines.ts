/**
 * What a project's Routines page says (views/ViewRoutines.svelte and the
 * routines/ parts it draws): its three blocks, the routines ledger, a
 * routine's detail, the event sources, the approved actions, and the
 * schedule and times in words. For the dashboard and the native app alike.
 *
 * `bun run words` writes these into the app as `Words.Routines`
 * (CawCoCore/Words.generated.swift), and `words:check` fails the typecheck
 * chain when that file is stale. So a word is changed here or nowhere.
 */

import type { RoutineVerdict } from "../routine-kinds";
export const routinesWords = {
  /** The strip's tab, and the page's first block. */
  tab: "Routines",
  sources: "Event sources",
  actions: "Approved actions",
  /** A block's needs-you mark, in words. */
  failing: (count: number) => `${count} failing`,
  waiting: (count: number) => `${count} waiting on you`,
  /** The routine form's name, read out (the app: its composer to Caw). */
  newRoutine: "New routine",
  /** The Routines block's way to Caw: the composer over the ledger. */
  askCaw: "Ask Caw",
  /** The Routines block's way by hand: the routine form over the ledger. */
  createRoutine: "Create routine",
  creating: "Creating…",

  // The routine form: what POST /api/routines takes, by hand.
  nameLabel: "Name",
  namePlaceholder: "Triage new issues",
  needsName: "Name it in 3 to 6 plain words.",
  promptLabel: "What each run does",
  promptPlaceholder:
    "Read the issues opened since the last run, label each one, and say which need me.",
  needsPrompt: "Say what each run does.",
  whenLabel: "When",
  /** When's choices (routines/when.ts `Repeat`). */
  repeats: {
    hour: "Every hour",
    day: "Every day",
    weekdays: "Every weekday",
    week: "Every week",
    custom: "Custom",
  },
  dayLabel: "On",
  timeLabel: "At",
  needsTime: "Choose a time of day.",
  customLabel: "Custom schedule",
  customPlaceholder: "0 9 * * 1-5",
  customHint:
    "Five values: minute, hour, day of the month, month, day of the week. 0 9 * * 1-5 means weekdays at 09:00.",
  /** A blank custom schedule: what to write, the five values named in order (it stands where the hint did). */
  needsCustom:
    "Write five values separated by spaces: minute, hour, day of the month, month, day of the week. 0 9 * * 1-5 means weekdays at 09:00.",
  /** A custom schedule the hub can't read: the form's own sentence, naming the five values in order, since it stands where the hint did; the hub's words are for agents. */
  customUnread:
    "This schedule can't be read. Write five values separated by spaces: minute, hour, day of the month, month, day of the week. 0 9 * * 1-5 means weekdays at 09:00. Or choose a schedule under When.",
  zoneLabel: "Time zone",
  zoneUnread: "The hub can't read schedules in this time zone. Choose another.",
  /** A create refused for its schedule. */
  scheduleUnread: "Its schedule can't be read.",
  /** What each run of a routine made by hand starts (hub routines.ts `RoutineTarget`). */
  runsLabel: "Each run starts",
  /** What a run can start, as the form offers it. */
  runs: {
    delegate: "A delegate",
    orchestrator: "An orchestrator",
    tasks: "File tasks",
  },
  /** What each one is, under the choice. */
  runsHint: {
    delegate:
      "A fresh delegate in its own workspace does the work and reports the outcome.",
    orchestrator:
      "A fresh session in a workspace of its own delegates the work, reads its delegates' reports and reports the outcome. It keeps running if the session that made it stops.",
    tasks:
      "No session starts. Each line a command prints is filed as a task, unless its task is still open.",
  },
  /** The command a run of a routine that files tasks runs, and what it should print. */
  commandLabel: "Command",
  commandPlaceholder: "~/bin/cve-scan --new",
  commandHint:
    "Print one task a line: its title, or JSON with a title and, if you like, a description, labels and a key.",
  needsCommand: "Write the command to run.",
  machinesLabel: "Runs on",
  needsMachine: "Choose at least one machine.",
  typeLabel: "Delegate type",
  /** No type named: each run's is the hub's pick. */
  typeHubPick: "The hub's pick for each run",
  /** A refused read of the project's types: the hub's pick still stands. */
  typesUnread: (problem: string) =>
    `The project's delegate types couldn't be read: ${problem} Runs take the hub's pick.`,
  /** Under When: its next run, on your clock. */
  nextRunAt: (when: string) => `next run ${when}`,
  /** A schedule with no run in the next week. */
  noRunThisWeek: "no run in the next week",
  /** Over Create: what making it does at once. */
  testRun:
    "Creating it runs it once straight away, as a test. Its result shows in its row on this page, and the run spends like any delegate run.",
  /** Over Create, for a routine that files tasks: its test files for real. */
  testRunFiles:
    "Creating it runs the command once straight away, and what it prints is filed on the board.",
  /** After {@link testRunFiles}, in a project that sends its tasks to `tracker` (`GitHub Issues`, `Linear`). */
  filesStay: (tracker: string) => `None of it is sent to ${tracker}.`,
  /** A refused create, and what to do: try again, or the field to change. */
  createFailed: (problem: string, fix: string) =>
    `The routine wasn't created. ${problem} ${fix}`,
  fixTryAgain: "Everything you wrote is still here; try again.",
  fixWhen: "Change when it runs, then create it again.",
  fixType: "Choose another delegate type, then create it again.",
  fixName: "Change its name, then create it again.",
  fixPrompt: "Change what each run does, then create it again.",
  fixCommand: "Change the command or its machines, then create it again.",
  /** The Event sources block's badge: events arrive as they happen, or only when polled. */
  relayLive: "Relay live",
  relayOff: "Relay off",
  polledOnly: "Only polled events arrive",

  // The ledgers' heads.
  columnState: "State",
  columnRoutine: "Routine",
  columnLastRun: "Last run",
  columnNextRun: "Next run",
  columnActions: "Actions",
  columnService: "Service",
  columnSource: "Source",
  columnLastRead: "Last read",
  columnAction: "Action",
  columnStatus: "Status",
  columnWhen: "When",
  columnOutcome: "Outcome",
  columnTook: "Took",
  columnResult: "Result",

  /** A routine's lead glyph, said: whether it runs, and how. */
  leadOn: "On, on a schedule",
  leadEvent: "On, on a schedule and when an event comes",
  leadPaused: "Paused",
  leadExpiring: "On, turning itself off",
  /** An agent's routine turning itself off, after its schedule. */
  offIn: (days: number) => `Off in ${days} ${days === 1 ? "day" : "days"}`,
  /** The schedule's hover: the exact next run, and each event that also runs it. */
  next: (exact: string) => `next ${exact}`,
  alsoWhen: (event: string) => `also when ${event}`,
  /** A route's event in words: its source's kinds, or events. */
  events: "events",
  onBranch: (branch: string) => `on ${branch}`,
  byAuthor: (author: string) => `by ${author}`,
  /** On a narrow ledger, Last and Next fold into the schedule's line. */
  lastShort: "Last",
  nextShort: "Next",

  // How a run went (RunStatus's words), and the Last and Next cells.
  never: "Never",
  notRunYet: "Not run yet",
  running: "Running",
  runningSince: (at: string) => `Running since ${at}`,
  queued: "Queued",
  skipped: "Skipped",
  failed: "Failed",
  stopped: "Stopped",
  silent: "Nothing to report",
  delivered: "Delivered",
  /** A run that filed tasks. */
  filed: (count: number) => `Filed ${count} ${count === 1 ? "task" : "tasks"}`,
  /** Under a run's tasks: reads the next page of them. */
  moreFiled: (count: number) =>
    `Show ${count} more ${count === 1 ? "task" : "tasks"}`,
  paused: "Paused",
  /** A run's word and its exact time, for a hover. */
  wordAt: (word: string, at: string) => `${word} at ${at}`,

  // A routine's ⋯.
  runNow: "Run now",
  pause: "Pause",
  resume: "Resume",
  keep: "Keep",
  remove: "Delete routine…",
  removeAsk: (name: string) =>
    `Delete ${name}? It won't run again. Its past runs stay on its task.`,
  /** Ahead of the open tasks that wait on a routine being deleted, each named after it. */
  removeWaiting: (count: number) =>
    count === 1
      ? "1 task waiting on it won't start:"
      : `${count} tasks waiting on it won't start:`,
  removeConfirm: "Delete routine",
  /** The ask's own name, read out. */
  removeLabel: (name: string) => `Delete ${name}`,
  removing: "Deleting…",
  cancel: "Cancel",
  /**
   * An act on a routine the hub refused, said under its row until the
   * reader acts on it: what did not happen, then the hub's own sentence
   * (its why and its way on).
   */
  refusedRun: (name: string, why: string) => `${name} did not run. ${why}`,
  refusedPause: (name: string, why: string) => `${name} was not paused. ${why}`,
  refusedResume: (name: string, why: string) =>
    `${name} was not resumed. ${why}`,
  refusedKeep: (name: string, why: string) => `${name} was not kept. ${why}`,
  refusedRemove: (name: string, why: string) =>
    `${name} was not deleted. ${why}`,

  // The empty Routines block.
  empty: "No routines yet",
  /** What the empty page is for: its line whether or not Caw can start. */
  emptyWhat: (project: string) =>
    `Caw runs work for ${project} on a schedule, or when something happens.`,
  /** Caw can start: what the page is for, then what to tell him over his composer. */
  emptyCaw: (project: string) =>
    `Caw runs work for ${project} on a schedule, or when something happens. Say what, and when.`,
  /**
   * The app's empty page while Caw can't start (RoutinesPane.swift): what
   * the page is, then his reason as he gives it, a whole sentence saying why
   * and what to do (CAW_NO_MACHINE, his view's `problem`), never restated.
   * The dashboard stands `emptyWhat` over his reason's own line instead.
   */
  emptyOff: (problem: string) => `Caw makes routines. ${problem}`,
  /** His reason while none was given: the same sentence, his machine away. */
  away: "His machine is away, so he can't start. Bring it online and he can.",
  suggestionsLabel: "Suggested routines",
  noSources:
    "No event sources yet. Caw connects one when a routine should start on an event, like a merged pull request.",
  // The empty Event sources block (the Empty recipe: title, line, one action).
  noSourcesTitle: "No event sources yet",
  noSourcesLine:
    "Caw connects one when a routine should start on an event, like a merged pull request.",
  connectSource: "Ask Caw for a source",
  /** What the action puts in Caw's composer, unsent. */
  connectSourceAsk:
    "Connect an event source so a routine can start when something happens, like a merged pull request.",
  noActions:
    "Nothing yet. Caw asks you before a routine posts, emails or closes anything, and what you decide is kept here.",

  // An event source's Last read.
  noEvents: "No events yet",
  notReadYet: "Not read yet",
  read: "Read",
  /** How often a poll reads. */
  readByHub: "Read by the hub",
  everyMinute: "Read every minute",
  everyMinutes: (minutes: number) => `Read every ${minutes} minutes`,
  hourly: "Read hourly",
  everyHours: (hours: number) => `Read every ${hours} hours`,
  /** The repository's GitHub poller, before it knows its repository. */
  theRepository: "The repository",

  // The page unread.
  unavailable: "Routines are not available",
  unavailableLine: (project: string, problem: string) =>
    `Couldn't read routines for ${project}. ${problem}`,
  retry: "Retry",

  // A routine opened in place.
  recentRuns: "Recent runs",
  more: "More",
  /** Under the approved actions ledger: reads the next page of the project's older actions. */
  moreActions: (count: number) =>
    `Show ${count} more ${count === 1 ? "action" : "actions"}`,
  moreRuns: (count: number) =>
    `Show ${count} more ${count === 1 ? "run" : "runs"}`,
  less: "Less",
  readRun: "Read the run",
  /** How long a run ran: under a minute, minutes, hours and minutes. */
  tookUnder: "<1m",
  tookMinutes: (minutes: number) => `${minutes}m`,
  tookHours: (hours: number, minutes: number) => `${hours}h ${minutes}m`,

  // An approved action's status, and where it came from.
  actionWaiting: "Waiting on you",
  actionApproved: "Approved",
  actionRunning: "Running",
  actionRan: "Ran",
  actionFailed: "Failed",
  actionUnknown: "Outcome unknown",
  actionDenied: "Denied",
  actionCancelled: "Cancelled",
  from: (who: string) => `From ${who}`,

  // Caw's suggestion of the unused skills and servers routine, the Routines
  // ledger's last row, or the empty page's last chip (hub unused-trim.ts).
  trimName: "Unused skills and servers",
  /** The chip after its name, saying the row is Caw's offer, not a routine yet. */
  trimSuggested: "Suggested",
  trimReason:
    "Each Monday, counts what this project's sessions call and proposes unlisting what nobody has called in 30 days.",
  trimLabel: "Suggested routine",
  trimTurnOn: "Turn on",
  trimNotNow: "Not now",
  /**
   * The empty Routines page's last chip while Caw suggests the routine: a
   * press puts it in his composer, unsent, and he turns it on when it goes.
   */
  trimAsk:
    "Turn on Unused skills and servers: each Monday, propose unlisting what nobody calls",
  refusedTrimOn: (why: string) => `The routine wasn't turned on. ${why}`,
  refusedTrimNotNow: (why: string) => `The suggestion is still here. ${why}`,

  // A change to a starting set, on its approval: what joins it and what
  // leaves it, each a table (core permission-presentation.ts `setTables`).
  setKinds: (skills: number, servers: number) =>
    `${skills > 0 ? `${skills} ${skills === 1 ? "skill" : "skills"}` : ""}${skills > 0 && servers > 0 ? " and " : ""}${servers > 0 ? `${servers} ${servers === 1 ? "server" : "servers"}` : ""}`,
  unlistSummary: (count: number, set: string) =>
    `Unlist ${count} ${count === 1 ? "item" : "items"} from ${set}`,
  unlistDetail: (kinds: string, one: boolean) =>
    `${kinds} ${one ? "leaves" : "leave"} it. Each stays installed.`,
  listSummary: (count: number, set: string) =>
    `List ${count} ${count === 1 ? "item" : "items"} in ${set}`,
  listDetail: (kinds: string, one: boolean) =>
    `${kinds} ${one ? "joins" : "join"} it.`,
  newSetDetail: (kinds: string) =>
    `A new set of ${kinds}. Its sessions start with these and CawCo's own; everything else stays installed.`,
  changeSetSummary: (joins: number, leaves: number, set: string) =>
    `Change ${set}: ${joins} ${joins === 1 ? "joins" : "join"}, ${leaves} ${leaves === 1 ? "leaves" : "leave"}`,
  changeSetDetail: (joining: string, leaving: string) =>
    `Joining: ${joining}. Leaving: ${leaving}, each still installed.`,
  /** A starting set, as a trim's approval names it. */
  projectSet: (project: string) => `${project}'s starting set`,
  typeSet: (type: string) => `the ${type} type's starting set`,
  unlistedCaption: "What leaves the set",
  listedCaption: (days: number) =>
    `What joins the set, by the fleet's calls in the last ${days} days`,
  columnItem: "Skill or server",
  columnLastCall: "Last call",
  columnSessions: "Sessions",
  kindSkill: "Skill",
  kindServer: "Server",
  noCallIn: (days: number) => `None in ${days} days`,

  // Configure › Skills: the fleet's switch for the routine.
  fleetTrimLabel: "Find unused skills and servers in every project",
  fleetTrimHint:
    "Turns the weekly routine on in each project, and adds a fleet-wide run that proposes turning off what every machine has installed and no project called. Nothing changes until you approve.",
  refusedFleetTrim: (why: string) => `The switch didn't change. ${why}`,

  /** How long ago (rules.ts `since`): under a minute, then minutes, hours, days. */
  justNow: "just now",
  ago: (span: string) => `${span} ago`,
  neverAt: "never",

  // A schedule in words, on the reader's clock (schedule.ts).
  daily: "Daily",
  weekdays: "Weekdays",
  weekends: "Weekends",
  /** Sunday first, as a cron counts them. */
  dayNames: [
    "Sundays",
    "Mondays",
    "Tuesdays",
    "Wednesdays",
    "Thursdays",
    "Fridays",
    "Saturdays",
  ],
  daysAt: (days: string, time: string) => `${days} at ${time}`,
  hourlyAt: (minute: string) => `Hourly at :${minute}`,
  /** The schedule in its own zone, for a hover: `Daily at 06:30 New York time`. */
  zoneTime: (words: string, place: string) => `${words} ${place} time`,
  placeTime: (place: string) => `${place} time`,
  /** A time near now, said near. */
  today: (time: string) => `Today ${time}`,
  tomorrow: (time: string) => `Tomorrow ${time}`,
  yesterday: (time: string) => `Yesterday ${time}`,
};

/**
 * What the routine tools answer a session (hub routines.ts), beside the
 * page's words: agent-facing, so none of them reach the app.
 */
/** What follows a run's answer, by its keep, stop or ask. */
const ANSWERED_NEXT: Record<RoutineVerdict, string> = {
  keep: "It runs again on its trigger.",
  stop: "Its task moves to done once the run ends.",
  ask: "It waits for the owner's answer.",
};

export const routineToolWords = {
  /** `event_route_list`'s heading over its events, when the project has more than it lists. */
  eventsCut: (older: number, skip: number): string =>
    `Inbound events, newest first; ${older} older: call again with skip ${skip} to read on:`,
  /** `action_list`'s heading, when the project has more actions than it lists. */
  actionsCut: (older: number, skip: number): string =>
    `Actions, newest first; ${older} older: call again with skip ${skip} to read on. action_cancel takes the handle of one listed:`,
  /** An event route's regex, beside it: how much of each event it reads. */
  regexReads: (kib: number): string =>
    `(reads the first ${kib} KiB of an event)`,
  /** A delivered output cut to fit a project note: its end, with the run's session link when it ran one. */
  noteCut: (session?: string): string =>
    `\n\n… (cut; the whole is in the run's conversation${session ? `: ${session}` : ""})`,
  /** The unused skills and servers routine's target is the hub's too. */
  trimStays:
    "The unused skills and servers routine is the hub's: its target stays trim.",
  /** A routine with no schedule, as its schedule reads: its event routes start it. */
  onEvents: "When an event route sends it one",
  /**
   * Why a routine whose task is in a done or dropped stage (`stage`), or no
   * longer on the board (null), is off: nothing starts it until its task
   * moves back out, and then it runs from that moment on.
   */
  endedWith: (stage: string | null): string =>
    stage
      ? `Its task is in ${stage}, so it has ended. Move the task out of ${stage} to turn it back on.`
      : "Its task is no longer on the board, so it has ended.",
  /** A run's line on its routine's thread, by its slot as it reads ("Run at 09:00"). */
  runNote: (slot: string): string => `Run at ${slot}`,
  /** A run that failed twice: its line on the thread. */
  runFailedTwiceNote: (slot: string): string =>
    `Run at ${slot} failed twice. It needs you`,
  /** A session made the routine: the line on its thread; `who` is "Caw", "A delegate" or "A session". */
  madeNote: (who: string): string => `${who} set up this routine`,
  /** A session's routine that turns itself off unless kept: the day it does, on its thread and in its push. */
  madeExpires: (date: string): string =>
    `Turns off on ${date} unless you keep it: Keep is in its menu in Routines.`,
  /** A run said stop: its line on the routine's thread. */
  stoppedNote: (slot: string): string =>
    `Run at ${slot} met its stop condition, so the routine ended`,
  /** A run asked the owner: its line on the routine's thread, over the question. */
  askedNote: (slot: string): string => `Run at ${slot} asks you something`,
  /** A session moved a routine to done and is none of its runs. */
  doneNotRun: (taskId: string): string =>
    `${taskId} is a routine: only one of its runs (with task_result routine stop) or the owner moves it to done. To end it, move it to a dropped stage; to pause it, task_update with enabled false.`,
  /** A session's routine's notice: its stop condition, and its deadline. */
  madeStop: (stop: string, until: string | null): string =>
    `Stops when ${stop}${until ? `. Needs you if not by ${until}` : ""}`,
  /** `task_start` on a routine: its run by hand, as it was filed. */
  ranNow: (taskId: string, state: string, reason: string | null): string =>
    state === "skipped" || state === "queued"
      ? `${taskId} is a routine: its run now was ${state}${reason ? `: ${reason}` : "."}`
      : `${taskId} is a routine: it runs once now, as its trigger would run it. Its result comes as its runs' do.`,
  /** `task_result` on a routine's run: its answer, kept. */
  answered: (runId: string, verdict: RoutineVerdict): string =>
    `Run ${runId}: answered ${verdict}. ${ANSWERED_NEXT[verdict]}`,
  /** The unused skills and servers routine's task, as its description reads. */
  trimSaid:
    "Each Monday, proposes unlisting the skills and servers no session called in 30 days; nothing changes until you approve.",
};
