/**
 * What a project's rules say (hub memory.ts, memory-lessons.ts): the line
 * AGENTS.md opens with, what a session reads over the rules it launches
 * with, and what `memory_rule` says and answers. The person reads the
 * index's head; agents read the rest.
 */
export const projectRulesWords = {
  /** The index's line under its title, for the person who opens it. */
  indexIntro: "Rules change only when you ask.",
  /** A skill's lessons file's title and the line under it, as memory_rule writes a new one. */
  lessonsTitle: (skill: string) => `Lessons for ${skill}`,
  lessonsIntro: (skill: string) =>
    `Read before running \`${skill}\`. Rules change only when you ask.`,
  /** The index's pointer to a skill's lessons. */
  skillPointer: (skill: string, path: string) =>
    `- Before \`${skill}\`: read ${path} with folder_read.`,
  /** The instruction a session launches with: its project's index, under this. */
  indexInstruction: (index: string) =>
    `## This project's rules\n\nWhat the person asked of agents working in this project. Each holds until the person changes it.\n\n${index.trim()}`,
  /** What the index's instruction is named in a session's instructions. */
  indexInstructionPath: "project memory: AGENTS.md",
  /** A brief's files its task names, over them. */
  briefContext: (files: string) =>
    `## Files this task names\n\nFrom the project's folder, as the task's context names them.\n\n${files}`,

  /** `memory_rule`'s description. */
  ruleTool:
    "Adds, rewords, moves, or removes project rules in AGENTS.md or a skill's lessons in one commit. Use when the owner asks to change a rule or sends a review. Rules a tool can enforce (banned patterns, required names, required files) belong in a lint rule, hook, or hub check instead.",
  /** One change of several refused: which, and why; none of them applied. */
  changeRefused: (which: string, why: string) =>
    `Nothing changed: ${which} was refused. ${why}`,
  /** `memory_rule`'s answers: what changed. */
  ruleRemoved: (id: string, path: string, text: string) =>
    `Removed ${id} from ${path} (it said: ${text}). Sessions that start from now on no longer load it.`,
  ruleReworded: (id: string, path: string) => `Reworded ${id} in ${path}.`,
  ruleAdded: (id: string, path: string) => `Added ${id} to ${path}.`,
  ruleMoved: (id: string, from: string, to: string) =>
    `Moved ${id} from ${from} to ${to}.`,
  /** What a rule change through memory_rule is committed as. */
  ruleCommit: (said: string) => `${said}, through memory_rule`,
  /** A memory_rule commit's body: the session that made the change at the person's word. */
  ruleBy: (title: string, session: string) =>
    `By session ${session} (${title}), at the person's word.`,
  ruleRemoveSaid: (id: string) => `remove ${id}`,
  ruleAddSaid: (id: string, path: string) => `add ${id} to ${path}`,
  ruleRewordSaid: (id: string, path: string) => `reword ${id} in ${path}`,
  ruleMoveSaid: (id: string, from: string, to: string) =>
    `move ${id} from ${from} to ${to}`,
  /** `memory_rule`'s refusals, each one sentence saying what to do next. */
  ruleNoProject:
    "This session is in no project, so it has no rules to change: memory_rule changes the rules of the session's project.",
  ruleAskUnfit: (action: string, missing: string) =>
    `${action} needs ${missing}: remove takes rule; reword takes rule and text, or rule and skill to move it; add takes text, like {"action":"add","text":"Run the checks before finishing."}.`,
  skillUnfit: (skill: string) =>
    `${skill} is not a skill's name: lowercase letters, digits and single hyphens, with an optional plugin: prefix, as sessions invoke it, like clean-copy or code-foundations:debug; "" names AGENTS.md.`,
  ruleIdUnfit: (id: string) =>
    `${id} is not a rule id: L- and six hex characters, as this project's rules in your instructions end each line, like L-28939a. A rule given word for word is answered with its id.`,
  /** `memory_rule` given a rule's words for its id. */
  ruleByWords: (id: string) => `That rule is ${id}: pass rule: "${id}".`,
  ruleUnknown: (id: string) =>
    `${id} is no rule of this project: each rule's id ends its line in your instructions, and in the lessons/ and knowledge/ files. Pass a rule's own words as rule to be told its id.`,
  ruleSame: (id: string) => `${id} says this already, word for word.`,
  ruleOneLine: "A rule is one line: say it in one sentence.",
  ruleSecret: "The rule holds what reads as a secret: leave it out.",
  /** A change whose rule left, or whose new id was taken, since it was checked. */
  noLongerThere: (id: string) =>
    `${id} is no longer there: the rules changed since this was checked. Read AGENTS.md again and decide on it as it stands.`,
  /** A change that would take a file past its character budget. */
  overBudget: ({
    budget,
    chars,
    path,
  }: {
    budget: number;
    chars: number;
    path: string;
  }) =>
    `${path} would hold ${chars} characters, past its budget of ${budget}: merge or remove one of its rules first.`,
} as const;
