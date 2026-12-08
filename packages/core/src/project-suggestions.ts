/**
 * A project's suggestions: the things to hand Caw that its empty board,
 * a new conversation in Caw's panel, its Routines page and its Decisions
 * tab offer, each a sentence a press puts in Caw's composer unsent. They
 * are a file in the project's folder, {@link SUGGESTIONS_FILE}, written by
 * whoever knows the project's work, and by no model call of their own:
 *
 * - **First suggestions**, written once when the project is set up: the
 *   setup turn that writes its stages, delegate types and AGENTS.md writes
 *   them in the project's own words (the project-setup skill, step 6); a
 *   project made without Caw takes its template's list
 *   ({@link templateSuggestions}). They show while the board holds no task.
 * - **A review's findings**, written when the person sends a session
 *   review's page (the project-review skill): each with the line of
 *   reason it rests on, standing on the surface its kind of work starts
 *   from, board, Routines or Decisions, whatever the board holds. The next
 *   review's replaces the set.
 *
 * One sent goes from the file (hub project-suggestions.ts). The file reads
 * as {@link readSuggestions} says, and the hub refuses a write that does
 * not ({@link SUGGESTIONS_FILE}'s `folder_write`).
 */

import { isOneOf } from "./one-of";
import type { StagesTemplate } from "./views";

/** Where a project's suggestions are kept in its folder. */
export const SUGGESTIONS_FILE = "suggestions.md";

/**
 * The kinds of work a suggestion names, each drawn by the dashboard as its
 * Solar duotone glyph (suggestion-glyphs.ts).
 */
const SUGGESTION_GLYPHS = [
  "brief",
  "bug",
  "calendar",
  "draft",
  "explore",
  "grill",
  "ideas",
  "mail",
  "palette",
  "people",
  "refresh",
  "reply",
  "rocket",
  "routine",
  "screen",
  "search",
  "site",
  "stages",
  "system",
  "tasks",
  "triage",
  "voice",
] as const;
export type SuggestionGlyph = (typeof SUGGESTION_GLYPHS)[number];

/**
 * Where a suggestion stands: the empty board and a new conversation in
 * Caw's panel (`board`), the Routines page (`routines`: a routine to ask
 * Caw for), the Decisions tab (`decisions`: a choice to lay out as a
 * decision page).
 */
const SUGGESTION_PLACES = ["board", "routines", "decisions"] as const;
export type SuggestionPlace = (typeof SUGGESTION_PLACES)[number];

/**
 * Who wrote the set: the project's setup or its template (`setup`, shown
 * while the board holds no task), or a session review the person sent
 * (`review`, shown whatever the board holds).
 */
const SUGGESTION_SOURCES = ["setup", "review"] as const;
type SuggestionSource = (typeof SUGGESTION_SOURCES)[number];

/** One suggestion: the words a press puts in Caw's composer, the glyph for its kind of work, where it stands, and why it is offered. */
export interface ProjectSuggestion {
  glyph: SuggestionGlyph;
  place: SuggestionPlace;
  /** One line of why it is offered, from the evidence it rests on; null for a first suggestion, which needs none. */
  reason: string | null;
  text: string;
}

/** A project's set, in its file's order. */
export interface ProjectSuggestions {
  from: SuggestionSource;
  items: ProjectSuggestion[];
}

/** No suggestions: a project whose folder holds no file of them. */
export const NO_SUGGESTIONS: ProjectSuggestions = { from: "setup", items: [] };

/** The glyph a suggestion takes when its file names none. */
const GLYPH_DEFAULT: SuggestionGlyph = "ideas";

/**
 * Hub-originated: a project's suggestions changed (a set written, one
 * sent); the whole set, in its order.
 */
export interface SuggestionsChangedFrame {
  instanceId?: undefined;
  kind: "suggestions.changed";
  projectId: string;
  suggestions: ProjectSuggestions;
}

/** Whether `set` shows now, with `tasks` on the board: a setup's set only on an empty board. */
export const suggestionsShown = (
  set: ProjectSuggestions,
  tasks: number
): boolean => set.from === "review" || tasks === 0;

/** The set's suggestions for one place. */
export const suggestionsAt = (
  set: ProjectSuggestions,
  place: SuggestionPlace
): ProjectSuggestion[] => set.items.filter((one) => one.place === place);

const FRONT = /^---\s*$/u;
const ITEM = /^- (.+)$/u;
const FIELD = /^\s+(why|on|kind):\s*(.*)$/u;
const FROM = /^from:\s*(.*)$/u;
const HEADING = /^#/u;
const LINES = /\r?\n/u;

/**
 * The file as its set; or every line that does not read, each said so it
 * can be fixed. It reads:
 *
 * ```
 * ---
 * from: review
 * ---
 *
 * - File a task for the invoice export you asked for on 3 December
 *   why: You asked for it in "Fix billing" and no task holds it.
 *   on: board
 *   kind: tasks
 * ```
 *
 * `from` is `setup` (the default) or `review`; each suggestion is a `- `
 * line of its words, with `why:` (one line of reason), `on:` (board,
 * routines or decisions; board by default) and `kind:` (a glyph of
 * {@link SUGGESTION_GLYPHS}) under it, each optional. A heading is allowed
 * and read past.
 */
export const readSuggestions = (
  text: string
):
  { ok: true; set: ProjectSuggestions } | { ok: false; problems: string[] } => {
  const lines = text.split(LINES);
  const front = frontOf(lines);
  if ("unclosed" in front) {
    return { ok: false, problems: ["Its front matter has no closing ---."] };
  }
  const items = itemsOf(lines, front.at);
  const problems = [...front.problems, ...items.problems];
  const texts = new Set<string>();
  for (const item of items.items) {
    if (texts.has(item.text)) {
      problems.push(`“${item.text}” is in the file twice.`);
    }
    texts.add(item.text);
  }
  return problems.length > 0
    ? { ok: false, problems }
    : { ok: true, set: { from: front.from, items: items.items } };
};

/** The file's front matter: who wrote the set, and the line after it; its lines that do not read. */
const frontOf = (
  lines: string[]
):
  | { at: number; from: SuggestionSource; problems: string[] }
  | { unclosed: true } => {
  if (!FRONT.test(lines[0] ?? "")) {
    return { at: 0, from: "setup", problems: [] };
  }
  const end = lines.findIndex((line, index) => index > 0 && FRONT.test(line));
  if (end < 0) {
    return { unclosed: true };
  }
  let from: SuggestionSource = "setup";
  const problems: string[] = [];
  for (const line of lines.slice(1, end)) {
    const value = FROM.exec(line.trim())?.[1]?.trim() ?? "";
    if (isOneOf(SUGGESTION_SOURCES, value)) {
      from = value;
    } else if (line.trim()) {
      problems.push(
        `“${line.trim()}” is not a front matter line: only \`from: setup\` or \`from: review\` is.`
      );
    }
  }
  return { at: end + 1, from, problems };
};

/** The suggestions from line `at` on; each line that does not read. */
const itemsOf = (lines: string[], at: number) => {
  const items: ProjectSuggestion[] = [];
  const problems: string[] = [];
  for (const [offset, line] of lines.slice(at).entries()) {
    const number = at + offset + 1;
    if (!line.trim() || HEADING.test(line)) {
      continue;
    }
    const item = ITEM.exec(line);
    if (item) {
      items.push({
        text: (item[1] ?? "").trim(),
        reason: null,
        place: "board",
        glyph: GLYPH_DEFAULT,
      });
      continue;
    }
    const field = FIELD.exec(line);
    const last = items.at(-1);
    const unfit =
      field && last
        ? fieldInto(last, field[1] ?? "", (field[2] ?? "").trim())
        : "is neither a `- ` suggestion nor a `why:`, `on:` or `kind:` line under one.";
    if (unfit) {
      problems.push(`Line ${number} (“${line.trim()}”) ${unfit}`);
    }
  }
  return { items, problems };
};

/** A `why:`, `on:` or `kind:` line's value into its suggestion; why it does not read, else nothing. */
const fieldInto = (
  item: ProjectSuggestion,
  key: string,
  value: string
): string | undefined => {
  if (key === "why") {
    item.reason = value || null;
    return;
  }
  if (key === "on") {
    if (isOneOf(SUGGESTION_PLACES, value)) {
      item.place = value;
      return;
    }
    return `names no place: \`on:\` takes ${SUGGESTION_PLACES.join(", ")}.`;
  }
  if (isOneOf(SUGGESTION_GLYPHS, value)) {
    item.glyph = value;
    return;
  }
  return `names no kind: \`kind:\` takes ${SUGGESTION_GLYPHS.join(", ")}.`;
};

/** The set as its file reads ({@link readSuggestions} reads it back whole). */
export const suggestionsText = (set: ProjectSuggestions): string => {
  const items = set.items.map((item) =>
    [
      `- ${item.text}`,
      ...(item.reason ? [`  why: ${item.reason}`] : []),
      ...(item.place === "board" ? [] : [`  on: ${item.place}`]),
      ...(item.glyph === GLYPH_DEFAULT ? [] : [`  kind: ${item.glyph}`]),
    ].join("\n")
  );
  return `---\nfrom: ${set.from}\n---\n\n${items.join("\n")}\n`;
};

/** One first suggestion of a template's list: its words and kind of work, on the board. */
const first = (glyph: SuggestionGlyph, text: string): ProjectSuggestion => ({
  glyph,
  text,
  place: "board",
  reason: null,
});

/**
 * Each template's four first suggestions, worded so Caw reaches the skill
 * that does the work: grill ("Grill me on"), to-tasks ("into tasks"),
 * triage ("Triage"), screen ("Design the … flow"), and the template's own
 * starter skill.
 */
const TEMPLATE_SUGGESTIONS: Record<
  StagesTemplate,
  readonly ProjectSuggestion[]
> = {
  code: [
    first("triage", "Triage the repo's open issues into Ready"),
    first("tasks", "Turn the repo's spec into tasks"),
    first("grill", "Grill me on the next feature until it has a spec"),
    first("bug", "Find the riskiest bugs and file a task for each"),
  ],
  social: [
    first("draft", "Draft this week's posts in our voice"),
    first("ideas", "Write ten post ideas into Idea"),
    first("reply", "Draft replies to this week's mentions"),
    first("calendar", "Plan two weeks of posts on the calendar"),
  ],
  launch: [
    first("rocket", "Plan the launch as tasks on a timeline"),
    first("draft", "Draft the launch announcement"),
    first("mail", "Write the launch email to our list"),
    first("grill", "Grill me on the launch until it has a plan"),
  ],
  seo: [
    first("search", "Find ten topics we could rank for"),
    first("brief", "Write a content brief for our best topic"),
    first("refresh", "Refresh our weakest article for search"),
    first("grill", "Grill me on who we're writing for"),
  ],
  brand: [
    first("site", "Read our site and build the brand kit"),
    first("voice", "Write a voice guide from our past posts"),
    first("palette", "Pull our colours, type and logo into the kit"),
    first("grill", "Grill me on the brand until its voice is clear"),
  ],
  design: [
    first("explore", "Explore three directions for the home screen"),
    first("screen", "Design the onboarding flow and every state"),
    first("grill", "Grill me on the next screen until it has a brief"),
    first("tasks", "Turn my design notes into briefs"),
  ],
  outreach: [
    first("people", "Find ten prospects who fit what we sell"),
    first("mail", "Write a first message to our best prospect"),
    first("reply", "Write the follow-up for three days of silence"),
    first("grill", "Grill me on who we sell to and why"),
  ],
};

/** A project made from no template. */
const GENERAL_SUGGESTIONS: readonly ProjectSuggestion[] = [
  first("grill", "Grill me on what this project is for"),
  first("tasks", "Read the project and file its first tasks"),
  first("stages", "Set up stages that fit this project's work"),
  first("routine", "Suggest routines that fit this project"),
];

/** The first suggestions of a project made without Caw: its template's, or the general four. */
export const templateSuggestions = (
  template: StagesTemplate | null | undefined
): ProjectSuggestions => ({
  from: "setup",
  items: [...(template ? TEMPLATE_SUGGESTIONS[template] : GENERAL_SUGGESTIONS)],
});
