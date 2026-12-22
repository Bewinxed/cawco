/**
 * The words of Caw's settings panel (the dashboard's caw-settings/, opened
 * from the project head's `⋯ › Caw settings…`) and of the fleet's
 * Configure › Caw's triggers: Caw awake or asleep and the switch on him,
 * whether Caw may change these settings, what his chat runs as, and what
 * each kind of trigger runs as.
 */
export const cawSettingsWords = {
  /** The panel's name, for a screen reader and the phone sheet's title. */
  panel: (project: string) => `Caw settings for ${project || "this project"}`,
  /** The switch's word while he is on. */
  awake: "Awake",
  /** The switch's word while he is off. */
  asleep: "Asleep",
  /** The switch's words while he is on. */
  switchOn: "Caw is awake",
  /** The switch's words while he is off. */
  switchOff: "Caw is asleep",
  /** The hub has not said whether he is on yet. */
  reading: "Reading…",
  /** The triggers could not be read: the hub's own sentence, with no closing stop. */
  unread: (why: string) => `${why}. The triggers can't be shown yet.`,
  /** The hub is out of reach: what shows is what it said last, and the controls are sunk. */
  hubAway:
    "The hub isn't answering, so these are its last settings and can't be changed yet.",
  /** His chat's settings: the heading. */
  chat: "Your chat with Caw",
  /**
   * Whether Caw's sessions may change what his chat and each kind of
   * trigger run as (hub project-settings.ts `set_caw`, `set_trigger`,
   * `set_account`, `set_account_at_limit`): the switch's label.
   */
  changes: "Allow Caw to change these settings",
  /** What stands when the switch's change was refused. */
  changesUnchanged: (on: boolean) =>
    on
      ? "Caw can still change these settings"
      : "Caw still can't change these settings",
  triggers: "Triggers",
  // triggersMean: cut. The line under the heading comes off the panel.
  /** A trigger row's fields, as a reset names them. */
  fields: { account: "account", model: "harness and model", mode: "mode" },
  /** A field's reset on a project's row: back to what it inherits. */
  reset: (field: string) => `Use the inherited ${field}`,
  /** A field's reset on the fleet's row: back to each project's own. */
  resetFleet: (field: string) => `Leave the ${field} to each project`,
  /** An inherited picker's tooltip: where its value comes from. */
  inheritedFrom: (source: string) => `Inherited from ${source}`,
  /** A field of a kind's own that is unset: its chip says where its value comes from. */
  from: {
    caw: "your chat",
    fleet: "fleet",
    area: "its area",
    chosen: "your last choice",
    eachCaw: "each project",
    default: "default",
  },
  /** His harness while nobody has chosen one: its tooltip. */
  chatHarnessDefault: "The agent that can run here, until you choose one",
  /** His chat's mode while nobody has chosen one: its tooltip. */
  chatModeDefault: "Used until you choose one",
  /** His chat's mode is the one last chosen for its agent on that machine: its tooltip. */
  chatModeChosen: "Your last choice for this agent",
  /** A trigger kind's mode nothing sets: its tooltip. */
  triggerModeDefault: "Default for triggers",
  /**
   * The hub refused a change: why, in the hub's own sentence with its status
   * and no closing stop (hub-read.ts `hubSaid`), then what stands, then the
   * next step.
   */
  refused: (what: string, why: string) => `${why}. ${what}. Try again.`,
  /** What stands when turning him off was refused. */
  stillAwake: "Caw is still awake",
  /** What stands when waking him was refused. */
  stillAsleep: "Caw is still asleep",
  /** What stands when his chat's change was refused. */
  chatUnchanged: "Your chat with Caw kept its settings",
  /** What stands when a kind's change was refused; every kind's name is a plural. */
  kindUnchanged: (kind: string) => `${kind} kept their settings`,
} as const;

/** Each kind of trigger: its name and what reaches it. */
export const triggerKindWords = {
  comments: {
    name: "Comments",
    what: "Your comments on tasks and pins on pages",
  },
  "routine-results": {
    name: "Routine runs",
  },
  "task-moves": {
    name: "Task moves",
  },
  "inbound-events": {
    name: "Fleet watch runs",
  },
} as const;
