import { commonWords } from "./common";

/**
 * What Configure › Delegate types says (routes/config/delegate-types and
 * its editor, DelegateTypeEditor.svelte), and the refusals a type's fields
 * meet before the hub (`delegateTypeProblem`). For the dashboard and the
 * native app alike.
 *
 * `bun run words` writes these into the app as `Words.DelegateTypes`
 * (CawCoCore/Words.generated.swift), and `words:check` fails the typecheck
 * chain when that file is stale. So a word is changed here or nowhere.
 */
export const delegateTypesWords = {
  /** The list. */
  list: "Delegate types",
  add: "New delegate type",
  emptyTitle: "No delegate types yet",
  emptyLine:
    "Sessions use these presets to start delegates with a set harness, model, and tools.",
  remove: "Delete delegate type",
  /** The fleet's group; each project's own types follow under its name. */
  fleet: "The fleet",
  projectList: (project: string) => `${project}'s delegate types`,
  /** A project type with a fleet type's name: its sessions pick the project's. */
  shadows: (name: string) => `shadows the fleet's ${name}`,
  /** A file under `delegates/` that made no type, in the hub's words. */
  fileProblem: (path: string, problem: string) => `${path}: ${problem}`,
  /** A row's line after its description: how it runs, and every narrowing. */
  effortOf: (effort: string) => `${effort} effort`,
  skillCount: (count: number) => `${count} skill${count === 1 ? "" : "s"}`,
  deniedCount: (count: number) =>
    `${count} tool${count === 1 ? "" : "s"} denied`,
  /** What its sessions may start, on the row's line: every type, or the ones named (`names`, joined). */
  mayStartAny: "may start any type",
  mayStartShort: (names: string) => `may start ${names}`,
  /** The account its sessions start on, on the row's line, by the name CawCo gives it. */
  prefersAccount: (account: string) => `account ${account}`,
  /** A type saved naming an account the fleet doesn't have (`account`: the id given). */
  noAccount: (account: string) => `There is no account ${account}.`,

  /** The editor. */
  what: "delegate type",
  create: "Create delegate type",
  save: commonWords.saveChanges,
  newTitle: "New delegate type",
  nameLabel: "Delegate type name",
  namePlaceholder: "explore",
  nameKept:
    "The name is the key a running call already asks for by; renaming means creating a new type.",
  nameRule:
    "Lowercase letters, digits and hyphens: the exact string a delegate call's type param names.",
  duplicate:
    "Another delegate type already has that name. Two types called the same thing are two a calling agent cannot tell apart.",
  newSessions:
    "Changes apply to new sessions only. Running sessions keep the type list they started with.",
  description: "Description",
  descriptionHint:
    "What the calling model reads to decide whether this is the type to route to. It is a routing signal for the model, not a note for you.",
  descriptionPlaceholder:
    "Read-only codebase exploration and fan-out search; returns conclusions, not file dumps.",
  runsOn: "What it runs on",
  runsOnNote:
    "The harness and model the delegate spawns on, and how hard it should think.",
  harness: "Harness",
  model: "Model",
  effort: "Effort",
  unset: "Unset",
  alwaysFresh: "Always start fresh",
  alwaysFreshHint:
    "For reviews and checks: callers aren't pointed to a session that already has the files.",
  reach: "What it can reach",
  reachNote:
    "Comma-separated. Skills and tools denied are optional narrowings; left empty, the delegate has the harness's ordinary defaults.",
  skills: "Skills",
  skillsPlaceholder: "svelte-foundations:coding, interface-craft",
  denied: "Tools denied",
  deniedPlaceholder: "Write, Edit, NotebookEdit",
  /** The label of the replacement input beside one denied tool. */
  useInsteadOf: (tool: string) => `Instead of ${tool}`,
  startingSkills: "Skills its sessions start with",
  startingSkillsPlaceholder: "svelte-foundations:coding, frontend-design",
  startingSetHint:
    "Leave both empty and its sessions start with every installed skill and server. CawCo's own are always in.",
  startingServers: "Servers its sessions start with",
  startingServersPlaceholder: "context7, chrome-devtools",
  mayStart: "Types it may start",
  mayStartPlaceholder: "browser, research",
  mayStartHint:
    "The delegate types its sessions may hand work to, or any for every type. Empty: it does the work itself and starts none.",

  /** What a type's fields are refused for before the hub sees them. */
  problemName:
    "a delegate type needs a name: lowercase letters, digits and hyphens only, and not “any”",
  problemMayStartAny:
    "“any” already means every type: list it alone, or name the types",
  problemMayStartName: (name: string) =>
    `“${name}” in Types it may start is not a type name: lowercase letters, digits and hyphens`,
  problemDescription:
    "a delegate type needs a description, since it is the whole of how the calling model routes to it",
  problemModel: "a delegate type needs a model",
  problemHarness: (harness: string) =>
    `“${harness}” is not a harness a delegate type can run on`,
  problemStartingSetBlank: "a skill or server in a starting set can't be blank",
  problemStartingSetName: (name: string) =>
    `“${name}” is two skills or servers run together: separate them with a comma`,
  /** A project type file's `starting_set:` with a value on its own line, or nothing under it. */
  problemStartingSetForm:
    "starting_set lists its skills and servers on indented lines under it, like “  skills: [grill]” and “  servers: [exa]”",
  problemInsteadNotDenied: (tool: string) =>
    `“${tool}” has a replacement but is not denied`,
  problemInsteadBlank: (tool: string) =>
    `the replacement for “${tool}” is blank`,
  /** A project type file's `use_instead:` pair that is not `denied: replacement`. */
  problemUseInsteadPair: (pair: string) =>
    `use_instead takes “tool: replacement” pairs, not “${pair}”`,
  problemTrimmerRole:
    "role trimmer is the unused skills and servers routine's: the hub starts that run itself, and it denies shell, edit and web tools",
};
