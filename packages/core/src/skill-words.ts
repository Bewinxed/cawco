/**
 * A skill named in a message: `/name`, a whole word, at any position. The
 * dashboard draws each as its chip (skill-chips.ts, MentionField), and each
 * harness's delivery hands the model each one with a marker after it that
 * tells the agent to load that skill now ({@link withSkillMarkers}); what
 * reads the harness's transcript back drops the markers. Only the person
 * names a skill so, and a routine's own prompt, an order to its run ({@link
 * personWords}): `/run` in another session's words, or in CawCo's, is text
 * (a folder, a route).
 *
 * A name is a whole word: at the start of the text or after whitespace, or
 * after opening punctuation that follows either (`"/clean-copy"`
 * `(/clean-copy)`), and ending at whitespace, the text's end, or closing
 * punctuation before either (`/clean-copy,` `(see /clean-copy).`), so a
 * path (`src/clean-copy`, `/clean-copy/x`, `https://x.dev/clean-copy`), a
 * link's target (`[docs](/clean-copy)`) or a longer name (`/clean-copy-old`)
 * never reads as a shorter skill. Only a skill the session has is one; any
 * other `/word` is plain text.
 */
import { frontMatterBlock } from "./fleet";
import { codeBlanked } from "./outside-code";
import type { NeutralUserMessage } from "./session-messages";

const SPECIAL = /[.*+?^${}()|[\]\\/]/gu;

/** What may open a name after the whitespace or start before it: a bracket's or a quote's start. */
const OPENING = "[(\\[{\"'‘“«‹]*";

/** What may close a name before the whitespace or end after it: a sentence's or a bracket's or a quote's end. */
const CLOSING = "[,.;:!?)\\]}\"'’”»›]*";

const WHITESPACE = /\s/u;

/** The closing punctuation right after a name, which its marker follows ({@link withSkillMarkers}). */
const CLOSED = new RegExp(`^${CLOSING}`, "u");

/**
 * Every `/name` of these skills, whole, in a text: the name is the match's
 * first group, and the match is `/name` alone. `ends` says what may follow
 * it, past any closing punctuation ({@link CLOSING}): whitespace or the
 * text's end (`"end"`), or whitespace alone (`"space"`, a word still being
 * typed at the end is not one yet). Null with no skills.
 */
export function skillWords(
  names: Iterable<string>,
  ends: "end" | "space" = "end"
): RegExp | null {
  const list = [...names]
    .sort((a, b) => b.length - a.length)
    .map((name) => name.replace(SPECIAL, "\\$&"));
  if (list.length === 0) {
    return null;
  }
  const after =
    ends === "end" ? `(?=${CLOSING}(?:\\s|$))` : `(?=${CLOSING}\\s)`;
  return new RegExp(
    `(?<=(?:^|\\s)${OPENING})/(${list.join("|")})${after}`,
    "gu"
  );
}

/** One time a message names a skill: its name, and where `/name` stands in the text. */
interface SkillNamed {
  /** Past the name's last character. */
  end: number;
  /** Without the leading slash. */
  name: string;
  start: number;
}

/** CawCo's word to the agent after a send's text (injected.ts `withReminder`): never the sender's. */
const REMINDER = /<system-reminder>[\s\S]*?<\/system-reminder>/gu;

/**
 * What the person wrote of `message`, each passage as it stands in its text,
 * in order: what the hub recorded of a message it composed (`personSaid`),
 * else the whole of a message of origin `human`, CawCo's reminder blocks
 * aside. None for any other: another session's words, the hub's, a
 * harness's.
 */
export const personWords = ({
  message: { content },
  origin,
  personSaid,
}: Pick<
  NeutralUserMessage,
  "message" | "origin" | "personSaid"
>): readonly string[] => {
  if (personSaid) {
    return personSaid;
  }
  if (origin?.kind !== "human") {
    return [];
  }
  const texts =
    typeof content === "string"
      ? [content]
      : content.flatMap((block) => (block.type === "text" ? [block.text] : []));
  return texts
    .flatMap((text) => text.split(REMINDER))
    .map((words) => words.trim())
    .filter(Boolean);
};

/** Whether the person's words `said` may name a skill: an adapter reads its skills only then. */
export const mayNameSkill = (said: readonly string[]): boolean =>
  said.some((words) => words.includes("/"));

/**
 * The names among `skills` that the person's words `said` name: the ones a
 * transcript draws as chips in a message of theirs the hub composed.
 */
export const namesIn = (
  said: readonly string[],
  skills: Iterable<string>
): string[] => {
  const pattern = skillWords(skills);
  return pattern
    ? said.flatMap((words) =>
        [...words.matchAll(pattern)].map((match) => match[1] ?? "")
      )
    : [];
};

/** Where each passage of `said` stands in `text`, each looked for after the one before it; one that is not there is left out. */
function placesOf(
  text: string,
  said: readonly string[]
): { end: number; start: number }[] {
  let from = 0;
  return said.flatMap((words) => {
    const after = text.indexOf(words, from);
    const start = after < 0 ? text.indexOf(words) : after;
    if (start < 0) {
      return [];
    }
    from = start + words.length;
    return [{ start, end: from }];
  });
}

/**
 * Each time the person's words `said` in `text` name one of `skills`, in
 * order: a skill named twice is there twice. Its code and CawCo's reminder
 * blocks name none, as the transcript draws no chip in them.
 */
function skillsNamed(
  text: string,
  said: readonly string[],
  skills: Iterable<string>
): SkillNamed[] {
  const pattern = skillWords(skills);
  if (!pattern) {
    return [];
  }
  const words = codeBlanked(text).replace(REMINDER, (block) =>
    " ".repeat(block.length)
  );
  const places = placesOf(text, said);
  return [...words.matchAll(pattern)]
    .map((match) => ({
      name: match[1] ?? "",
      start: match.index,
      end: match.index + match[0].length,
    }))
    .filter((named) =>
      places.some(({ end, start }) => named.start >= start && named.end <= end)
    );
}

/**
 * Whether `named` is the command the text opens with: the one a harness
 * that runs a message's opening `/name` (Claude Code, OpenCode) runs itself.
 * Those read the command's name up to the first whitespace, so a name with
 * punctuation after it (`/clean-copy, then …`) is no command of theirs: it
 * reaches the model marked, as any other name does.
 */
const opensWith = (text: string, named: SkillNamed): boolean =>
  named.start === text.length - text.trimStart().length &&
  (named.end === text.length || WHITESPACE.test(text.charAt(named.end)));

/**
 * A skill's SKILL.md on the machine the session runs on: its `path`, and
 * whether it is `hidden` (`disable-model-invocation: true`, read by
 * {@link hiddenSkill}), a skill the harness's skill tool refuses to load.
 */
export interface SkillPlace {
  hidden: boolean;
  path: string;
}

/**
 * A session's skills as its harness knows them: their names, and each one's
 * SKILL.md, looked up only for a skill a message names.
 */
export interface KnownSkills {
  get: (name: string) => SkillPlace | undefined;
  keys: () => Iterable<string>;
}

/**
 * `text` as a harness hands it to the model: each skill of `skills` the
 * person's words in it (`said`, {@link personWords}) name followed by its
 * marker ({@link skillMarker}), past any closing punctuation, which tells
 * the agent to load that skill now: by reading its SKILL.md for a hidden
 * one, else with its own skill tool, its SKILL.md named as the way should the
 * tool refuse. `runsOpening`: the harness runs the text's opening `/name`
 * itself ({@link opensWith}), which keeps no marker; an opening `/name,`
 * stays no command of its, the marker after its comma.
 */
export function withSkillMarkers(
  text: string,
  said: readonly string[],
  skills: KnownSkills,
  runsOpening: boolean
): string {
  if (!mayNameSkill(said)) {
    return text;
  }
  let marked = text;
  for (const named of skillsNamed(text, said, skills.keys()).reverse()) {
    if (runsOpening && opensWith(text, named)) {
      continue;
    }
    const at =
      named.end + (CLOSED.exec(text.slice(named.end))?.[0].length ?? 0);
    marked =
      marked.slice(0, at) +
      skillMarker(named.name, skills.get(named.name)) +
      marked.slice(at);
  }
  return marked;
}

/**
 * The marker's wording, between the brackets after the name: the
 * instruction, then how. A hidden skill is read from its file, as its
 * harness's skill tool refuses it and says to load it by no other means; any
 * other loads with the skill tool, its file named for a tool that refuses.
 */
const MARKER_LEAD = "load skill";
const MARKER_TOOL = "now with your skill tool";
const MARKER_READ = "; if the tool refuses it, read";
const MARKER_HIDDEN = "now by reading";

/**
 * The marker for skill `name`, whose SKILL.md is `file` (none when the
 * harness names no file for it): the words written after its `/name`, as
 * `/clean-copy [load skill clean-copy now with your skill tool; if the tool refuses it, read /…/clean-copy/SKILL.md]`,
 * or for a hidden one `/unslop-ui [load skill unslop-ui now by reading /…/unslop-ui/SKILL.md]`.
 */
const skillMarker = (name: string, file: SkillPlace | undefined): string => {
  if (file?.hidden) {
    return ` [${MARKER_LEAD} ${name} ${MARKER_HIDDEN} ${file.path}]`;
  }
  return ` [${MARKER_LEAD} ${name} ${MARKER_TOOL}${file ? `${MARKER_READ} ${file.path}` : ""}]`;
};

/**
 * A marker after the `/name` it belongs to and the name's closing
 * punctuation: those are the first group, the name alone the second. The
 * transcript index reads it back by its own copy (jsonl-parser text.ts
 * `SKILL_MARKER`): keep the two in step.
 */
const MARKED = new RegExp(
  `(/(\\S+?)${CLOSING}) \\[${MARKER_LEAD} \\2 (?:${MARKER_TOOL}(?:${MARKER_READ} [^\\]\\n]+)?|${MARKER_HIDDEN} [^\\]\\n]+)\\]`,
  "gu"
);

/**
 * `text` with each skill marker dropped, its `/name` left as it stood:
 * a message as it was written, from the words its harness handed the model
 * ({@link withSkillMarkers}).
 */
export const withoutSkillMarkers = (text: string): string =>
  text.includes(` [${MARKER_LEAD} `) ? text.replace(MARKED, "$1") : text;

/** A front matter value that says yes: `true`, quoted or not. */
const YES = /^["']?true["']?$/u;

/**
 * Whether a SKILL.md's `content` hides its skill: its front matter sets
 * `disable-model-invocation: true`, which Claude Code's skill tool refuses.
 */
export const hiddenSkill = (content: string): boolean =>
  frontMatterBlock(content)?.lines.some(
    (line) => line.key === "disable-model-invocation" && YES.test(line.value)
  ) ?? false;
