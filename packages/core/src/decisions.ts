/**
 * A project's decision pages (Projects spec §5.8, PRD §5.8): what the
 * project page's Decisions tab lists and opens. A page is a decision-page
 * artifact (the `decision-page` skill): an OpenUI Lang program over the
 * decision library (decisions-library.ts), or, when a pick is something the
 * person places or operates, an HTML page on the kit. In a project it is
 * kept at `decisions/<name>/`; its picks live in the artifact's document.
 *
 * - **Progress** is its cards picked of its cards: a program's `Decision`
 *   statements ({@link readProgram}), or an HTML page's
 *   `[data-cawco-choice]` groups, read from the built page by the hub.
 * - **State**, derived on read and never stored: `picking`, until the person
 *   sends; `decided` from his Send of its picks (I'm done picking, or any
 *   Send that carries picks), which writes its record, until its session
 *   revises it or asks anew, which asks him again (`picking`, its record
 *   kept) until his next Send; `sent`, a page sent with no picks to carry
 *   (a note); `making`, while its Make tasks ask (an optional next step)
 *   is in flight: unread, or the turn that read it not ended.
 * - **The record** (`decisions/<name>/record.json`), written at the Send
 *   and following the picks from then on (a card a revision took off the
 *   page kept as it was decided): each card as the person saw it
 *   (question, why, options as labelled), what was chosen (or answered in
 *   his own words) and who settled it, the note, the dials and the tasks filed from it. `log.md` beside it
 *   is the record in words, for sessions to read why.
 * - **Tasks link back** by a field of the project's own on the task file:
 *   `decided: <page>#<card>` ({@link DECIDED_FIELD}).
 * - **Links between pages**, derived from the programs the project's
 *   folder keeps (`decisions/<name>/page.oui`, which outlives the
 *   artifact): a decision whose `after` names another page's decision
 *   (`page#card`) puts that page in its page's `after`, and its own page in
 *   the other's `unlocks`. The Decisions tab says them as words on each
 *   page's row ("After: …", "Unlocks: …").
 */
import type { ElementNode } from "@openuidev/lang-core";
import { z } from "zod";
import type { CardWaits } from "./ask-card";
import type { ChoiceEntry, PickFrom, SettledBy } from "./choices";
import type { DecisionComponentName } from "./decisions-library";
import type { HeldSends, HoldCause } from "./held-sends";
import {
  type OptionPiece,
  piecesOf,
  type SharedPiece,
  sharedOf,
} from "./option-pieces";
import { decidesWords } from "./words/decides";
import { decidedByLine, recordedFromLead } from "./words/decides-lines";

/** One option of a card, as the page labelled it (core ask-card.ts's option, by a page's words). */
export interface DecisionOption {
  /** What an older reader ({@link DecisionOption.line}) may draw as its builds: never sent. */
  builds?: string;
  /** What an older reader draws as its cost ({@link DecisionOption.line}): always empty, sent for it alone. */
  cost: string;
  /** It is what stood when the card was asked (the Option's `current`); absent on every other. */
  current?: boolean;
  id: string;
  /** Picking it can't be undone, or reaches beyond his machines. */
  irreversible?: boolean;
  /** Its digit in the card: the kit numbers options 1, 2, 3… in page order. */
  keycap: number;
  label: string;
  /**
   * What a reader built before 2026-12-25 (a dashboard tab, the shipped
   * app) draws under the label: `next`, sent for it alone
   * ({@link decisionOption}); nothing here reads it.
   */
  line: string;
  /**
   * What happens next if it is picked; empty when it says none. A page
   * written before 2026-12-25 says it in its `line` and its `cost`, read
   * here as one ({@link nextOfOption}); its `builds` is not read.
   */
  next: string;
  /** The writer marked it Recommended. */
  recommended: boolean;
}

/** An option as every reader takes it: its own parts, and an older reader's `line` and `cost` ({@link DecisionOption}). */
export const decisionOption = (
  option: Omit<DecisionOption, "builds" | "cost" | "line">
): DecisionOption => ({ ...option, line: option.next, cost: "" });

/** A sentence's own ending. */
const ENDS = /[.!?…]$/u;

/**
 * What happens next if an option is picked: its own `next`, or what a page
 * or record written before 2026-12-25 said in its `line` (what it gets) and
 * its `cost` (what it costs), each a sentence of its own.
 */
export const nextOfOption = (said: {
  cost?: string;
  line?: string;
  next?: string;
}): string =>
  said.next?.trim() ||
  [said.line, said.cost]
    .map((one) => one?.trim() ?? "")
    .filter(Boolean)
    .map((one) => (ENDS.test(one) ? one : `${one}.`))
    .join(" ");

/**
 * What happens next if a program's Option is picked, from its props: `next`,
 * where a page written before 2026-12-25 said its `line`, with that page's
 * `cost` after it.
 */
export const programNext = (props: {
  cost?: unknown;
  next?: unknown;
}): string => {
  const [next, cost] = [props.next, props.cost].map((said) =>
    typeof said === "string" ? said.trim() : ""
  );
  return cost ? nextOfOption({ line: next, cost }) : next;
};

/** One card of a page, as the page drew it. */
export interface DecisionCard {
  /** The decisions it depends on: an id on its page, or `page#id` on another. */
  after: string[];
  /** What the writer is unsure of that would change its recommendation; absent when it says none. */
  doubt?: string;
  id: string;
  /** What sort of choice it is, a kind's id (core decides.ts); null: the person's. */
  kind: string | null;
  /** Its own mockup's id (`{{MK:<id>}}`), when it places one. */
  mockup: string | null;
  /** Several options may be picked. */
  multiple: boolean;
  options: DecisionOption[];
  question: string;
  /** The Section it stands in, by its id; null outside one. */
  section: string | null;
  /** What he asked for and what changed since, the writer's own sentences; absent when it says none. */
  since?: string;
  /** What waits on the pick (core ask-card.ts `CardWaits`); absent when it says nothing. */
  waits?: CardWaits;
  /** Its why line; empty when it has none. */
  why: string;
}

export type DecisionState = "picking" | "sent" | "making" | "decided";

/** The session that wrote a page. */
export interface DecisionWriter {
  /**
   * It takes no input now: what the person does on the page is a trigger on
   * it, for a session of Caw's (hub artifacts/taker.ts, triggers.ts). In the
   * Decisions tab's list, a page nothing waits on its session for (picking,
   * decided) says only whether the session has ended: one asleep that could
   * not be woken reads as not ended there, and as it is on the page's own read.
   */
  ended: boolean;
  instanceId: string;
  title: string;
}

/** Another of the project's decision pages, named on a page's row. */
export interface DecisionLink {
  name: string;
  title: string;
}

/** What the hub reads of one page: its progress, its state and its writer. */
interface DecisionPageFacts {
  /** Its artifact; null for a page whose artifact the hub no longer holds. */
  artifactId: string | null;
  /** Its cards. */
  cards: number;
  /** Cards decided in its record; 0 before it is decided. */
  decided: number;
  name: string;
  /** Cards with a note. */
  notes: number;
  /** Cards picked. */
  picked: number;
  state: DecisionState;
  /** Tasks filed from it ({@link DECIDED_FIELD} naming it). */
  tasks: number;
  title: string;
  /** When it was built, picked or sent last, ms epoch. */
  updatedAt: number;
  /** Something he sent of it (its picks, a note, a comment) is held on the project, no session having it yet (core held-sends.ts), and why; null once one has it all. */
  waits: HeldSends | null;
  writer: DecisionWriter | null;
}

/** A page as the Decisions tab lists it: its facts, the pages it links to, and its questions and answers for search. */
export interface DecisionPageSummary extends DecisionPageFacts {
  /** The pages one of its decisions comes after, in the order its cards name them. */
  after: DecisionLink[];
  /** What its record says was decided, for search: each card's chosen options by label, and the why behind its pick ({@link pickRecord}); none before it is decided. */
  answers: string[];
  /** Its cards' questions, in page order. */
  questions: string[];
  /** The pages with a decision that comes after one of its own. */
  unlocks: DecisionLink[];
}

export interface DecisionsList {
  /**
   * Always false: no client draws the decisions as a graph. Sent only
   * because TestFlight ios 20261018 requires the field to read the list; it
   * goes once that build is no longer installable, 2027-01-16 (bash
   * apps/apple/scripts/testflight.sh --expire 20261018).
   */
  graph: false;
  pages: DecisionPageSummary[];
  /** What could not be read, one sentence each. */
  problems: string[];
}

/** One card of a decided page's record. */
export interface RecordCard {
  /** When its answer last moved (its pick, his note, or who settled it), ISO, off the page's own entry (core choices.ts `ChoiceEntry.at`); null for one nobody answered, and for one whose time nothing kept. */
  at: string | null;
  /** Options picked, by id; empty when it was answered in his own words ({@link RecordCard.ownWords}) or left open. Whether it is decided is {@link cardDecided}'s to say. */
  chosen: string[];
  /** Its dials' values, in order: a panel named as the card. */
  dials: [string, string][];
  /** The person's words an agent recorded his pick from (`record_pick`): absent for a pick he made himself. */
  from?: PickFrom;
  id: string;
  mockup: string | null;
  /** The person's note, or his answer itself with `ownWords`; empty when none. */
  note: string;
  options: DecisionOption[];
  /** He answered it in his own words, with no pick (choices.ts `ownWordsEntry`): `note` is that answer. Absent on a pick, and on a card left open with a note. */
  ownWords?: true;
  question: string;
  /** Who settled its pick when the person did not (core decides.ts): absent for his own. */
  settled?: SettledBy;
  /** The mockup's still in the chosen state, by its mockup's built output; null when there is none. */
  still: string | null;
  /** Tasks filed from it. */
  tasks: string[];
  why: string;
}

/** `decisions/<name>/record.json`. */
export interface DecisionRecord {
  /** The session asked to make its tasks; null when none was (Make tasks not pressed). */
  askedOf: string | null;
  cards: RecordCard[];
  /** When it was decided, ISO: its newest answer ({@link RecordCard.at}), never when its files were written. */
  madeAt: string;
  name: string;
  title: string;
}

/** A decided page's record in its project's folder. */
export const recordPath = (page: string): string =>
  `decisions/${page}/record.json`;

/**
 * A record as its file holds it. Loose objects: a key the hub wrote beside
 * the record's own (its `askedSend`) is read back with it.
 */
const SETTLED = z.looseObject({
  by: z.string(),
  name: z.string(),
  runs: z.string().nullable(),
  session: z.string(),
  sources: z.array(z.string()),
  why: z.string(),
}) satisfies z.ZodType<SettledBy>;

const FROM = z.union([
  z.looseObject({ pin: z.string(), quote: z.string(), session: z.string() }),
  z.looseObject({
    message: z.string(),
    quote: z.string(),
    session: z.string(),
  }),
]) satisfies z.ZodType<PickFrom>;

const RECORD = z.looseObject({
  askedOf: z.string().nullable(),
  cards: z.array(
    z.looseObject({
      // A record written before its cards carried their times has none.
      at: z.string().nullable().default(null),
      chosen: z.array(z.string()),
      dials: z.array(z.tuple([z.string(), z.string()])),
      id: z.string(),
      mockup: z.string().nullable(),
      note: z.string(),
      options: z.array(
        z
          .looseObject({
            cost: z.string().optional(),
            // Absent on a record written before options carried it.
            current: z.boolean().optional(),
            id: z.string(),
            irreversible: z.boolean().optional(),
            keycap: z.number(),
            label: z.string(),
            line: z.string().optional(),
            next: z.string().optional(),
            recommended: z.boolean(),
          })
          .transform(({ builds: _builds, cost, line, next, ...option }) =>
            decisionOption({
              ...option,
              next: nextOfOption({ cost, line, next }),
            })
          )
      ),
      ownWords: z.literal(true).optional(),
      question: z.string(),
      settled: SETTLED.optional(),
      from: FROM.optional(),
      still: z.string().nullable(),
      tasks: z.array(z.string()),
      why: z.string(),
    }) satisfies z.ZodType<RecordCard>
  ),
  madeAt: z.string(),
  name: z.string(),
  title: z.string(),
}) satisfies z.ZodType<DecisionRecord>;

/** A record file's text read back: null when it does not read as a record (its name and its cards). */
export const recordOf = (raw: string): DecisionRecord | null => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  const record = RECORD.safeParse(parsed);
  return record.success ? record.data : null;
};

/** A page opened in the Decisions tab: its summary, its record and its last send. */
export interface DecisionPageRead extends DecisionPageFacts {
  record: DecisionRecord | null;
  /** When the person last sent (I'm done picking, a comment), ISO; null before. */
  sentAt: string | null;
}

/** What a page's program does to the project's links, said to its writer (artifact_create, artifact_update). */
export interface AfterLinks {
  /** Each decision another page comes after, by its id: the `page#card`s that do. */
  dependents: Record<string, string[]>;
  /** Its `after`s naming no decision of the project's, as `<decision> after <ref>`. */
  unlinked: string[];
}

/** Who made a pick: the person, or the member in Decision rules that settled it for him (core decides.ts). */
type DecidedBy = "person" | SettledBy["by"];

/** What a pick records of who made it: by whom (and their session, when not the person), why, and its sources. */
export interface PickRecord {
  by: DecidedBy;
  /** The session that settled it; null for the person's. */
  session: string | null;
  sources: string[];
  /** The settler's why; the person's note for his own pick, else the words a recorded pick quotes, "" when none. */
  why: string;
}

/** A pick's record of who made it ({@link PickRecord}): the hub's `settled`, else the person's with his note (or the words it was recorded from) as the why. A page's choice or its record's card. */
export const pickRecord = (
  entry: Pick<ChoiceEntry, "from" | "note" | "settled">
): PickRecord =>
  entry.settled
    ? {
        by: entry.settled.by,
        session: entry.settled.session,
        why: entry.settled.why,
        sources: entry.settled.sources,
      }
    : {
        by: "person",
        session: null,
        why: entry.note || entry.from?.quote || "",
        sources: [],
      };

/** A card's pick: whether it is picked, and the options of it the card no longer offers. */
export const pickOf = (
  card: { options: Pick<DecisionOption, "id">[] },
  entry: { options?: string[] } | undefined
): { gone: string[]; picked: boolean } => {
  const chosen = entry?.options ?? [];
  const gone = chosen.filter(
    (id) => !card.options.some((option) => option.id === id)
  );
  return { picked: chosen.length > 0 && gone.length === 0, gone };
};

/**
 * Whether the person picked on one choice a page asks: an option chosen that
 * its card still offers (a plain page's choice has no card: any option), or
 * Other with his own words on it (choices.ts `ownWordsEntry`). A note alone
 * is a note, never a pick. The one rule every "picked" count reads:
 * artifact_list, artifact_read, Needs you, the Decisions tab, the page's own
 * bar and Decision rules, which settles only a choice not picked.
 */
export const pickMade = (
  card: { options: Pick<DecisionOption, "id">[] } | undefined,
  entry:
    { note?: string | null; options?: string[]; ownWords?: true } | undefined
): boolean => {
  if (entry?.ownWords && entry.note?.trim()) {
    return true;
  }
  return card ? pickOf(card, entry).picked : (entry?.options?.length ?? 0) > 0;
};

/**
 * Whether a record's card is decided, by the same rule ({@link pickMade}):
 * an option chosen, or his answer in his own words; a note alone leaves it
 * open. What the record's count, its log, its search and its card read.
 */
export const cardDecided = (
  card: Pick<RecordCard, "chosen" | "note" | "options" | "ownWords">
): boolean =>
  pickMade(card, {
    options: card.chosen,
    note: card.note,
    ...(card.ownWords ? { ownWords: true } : {}),
  });

/**
 * Whether the person answered one choice by what he wrote on it: a pick
 * ({@link pickMade}) or a note. What the page's own bar and Send count;
 * the hub's questions count a pin on it the agent answered and resolved
 * too (hub artifacts/questions.ts), which the page does not hold.
 */
export const answerMade = (
  card: { options: Pick<DecisionOption, "id">[] } | undefined,
  entry: { note?: string | null; options?: string[] } | undefined
): boolean => pickMade(card, entry) || !!entry?.note?.trim();

/** A page's choices counted by {@link pickMade}: how many it asks, how many are picked, and its first one not picked. */
export const picksMade = (
  asked: readonly {
    card?: { options: Pick<DecisionOption, "id">[] };
    id: string;
  }[],
  state: Readonly<Record<string, { options?: string[] } | undefined>>
): { asked: number; firstUnpicked: string | null; made: number } => {
  const unpicked = asked.filter(({ card, id }) => !pickMade(card, state[id]));
  return {
    asked: asked.length,
    made: asked.length - unpicked.length,
    firstUnpicked: unpicked[0]?.id ?? null,
  };
};

/** What the hub answers a send on a page: who heard it. */
export interface DecisionSent {
  /** The project holds it, no session having it yet (core held-sends.ts), and why. */
  held?: HoldCause;
  /** The session of Caw's it went to (hub triggers.ts), when one took it; none while it waits on the project. */
  instanceId?: string;
  to: "session" | "caw";
}

/** The task field that links a task back to its card: `decided: <page>#<card>`. */
export const DECIDED_FIELD = "decided";

const DECIDED = /^([a-z0-9][a-z0-9-]{0,62})#(.+)$/u;

/** A task's `decided` field read back; null when it names no card. */
export const decidedOf = (
  value: string | undefined | null
): { card: string; page: string } | null => {
  const found = value ? DECIDED.exec(value.trim()) : null;
  return found ? { page: found[1], card: found[2] } : null;
};

/** A page's card as one id across the project's pages: `page#card`. */
export const cardRef = (page: string, card: string): string =>
  `${page}#${card}`;

/**
 * The Mermaid types a Diagram opens as a canvas: what the converter draws as
 * elements (`@excalidraw/mermaid-to-excalidraw`'s pele/parsePele.ts), by
 * Pele's names for them; it draws any other as a picture.
 */
export const CANVAS_DIAGRAMS = [
  "flowchart",
  "sequence",
  "class",
  "state",
  "er",
  "gantt",
  "quadrantChart",
  "timeline",
] as const;

/** What a program says of itself: its title and intro, its cards and Sections, and the media it names. */
export interface ProgramRead {
  /** The artifacts its Canvas and Preview pieces show, by id; a Preview's `stories` those it names, and `width` theirs, px, when it says them. */
  artifacts: {
    /** The card it is a picture of (the Decision's or one of its Options' media); absent outside a card. */
    card?: string;
    component: Extract<DecisionComponentName, "Canvas" | "Preview">;
    /** A kept block's Preview: the one direction or story it names, null for none (core block-stills.ts `designDrawings` says what that draws). Absent on a decision page, whose Preview names `stories`. */
    frame?: string | null;
    id: string;
    stories?: string[];
    width?: number;
  }[];
  cards: DecisionCard[];
  /** The files its Image pieces show, as written; a kept block's Video and Audio too. */
  images: string[];
  intro: string;
  sections: { cards: string[]; id: string; title: string }[];
  /**
   * The project's `Setup` it holds, as Caw drew it: a page whose one input
   * is the setup, the person's changes kept under `name`, `aim`, `shape`,
   * `stages` and `delegates`; null when it holds none.
   */
  setup: SetupDrawn | null;
  /** What each card's options share (its own media), by the card's id; a card with none is absent. */
  shared: Record<string, SharedPiece[]>;
  /** What each card's options show (their media), by the card's id, then the option's; an option of words alone is absent. */
  shows: Record<string, Record<string, OptionPiece[]>>;
  title: string;
}

/** A program's `Setup` as drawn: the shape its stages start from (a shipped template's name, or `own`). */
export interface SetupDrawn {
  shape: string;
}

const SLUG = /[^a-z0-9]+/gu;
const SLUG_ENDS = /^-+|-+$/gu;

const isElement = (value: unknown): value is ElementNode =>
  typeof value === "object" &&
  value !== null &&
  "type" in value &&
  value.type === "element";

const text = (value: unknown): string =>
  typeof value === "string" ? value : "";

const strings = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((one): one is string => typeof one === "string")
    : [];

/** The elements an array prop holds; none when it holds something else. */
const elementsOf = (value: unknown): ElementNode[] =>
  Array.isArray(value) ? value.filter(isElement) : [];

/** A Decision element as its card, its Options numbered by their place in it. */
const cardOf = (
  props: Record<string, unknown>,
  section: string | null
): DecisionCard => ({
  id: text(props.id),
  question: text(props.question),
  why: text(props.why),
  ...(text(props.doubt) ? { doubt: text(props.doubt) } : {}),
  ...(text(props.since) ? { since: text(props.since) } : {}),
  ...(text(props.stopped) || text(props.goesOn)
    ? {
        waits: {
          ...(text(props.stopped) ? { stopped: text(props.stopped) } : {}),
          ...(text(props.goesOn) ? { goesOn: text(props.goesOn) } : {}),
        },
      }
    : {}),
  multiple: props.multiple === true,
  kind: typeof props.kind === "string" && props.kind ? props.kind : null,
  mockup: null,
  options: elementsOf(props.options).map((option, index) =>
    decisionOption({
      id: text(option.props.id),
      keycap: index + 1,
      label: text(option.props.label) || text(option.props.id),
      next: programNext(option.props),
      ...(option.props.irreversible === true ? { irreversible: true } : {}),
      recommended: option.props.recommended === true,
      ...(option.props.current === true ? { current: true } : {}),
    })
  ),
  after: strings(props.after),
  section,
});

/** A Canvas or Preview as the artifact it shows; a Preview's `stories` and their own `width`, px, when it says them. */
const artifactOf = (
  component: Extract<DecisionComponentName, "Canvas" | "Preview">,
  props: Record<string, unknown>,
  { block, card }: { block: boolean; card: string | undefined }
): ProgramRead["artifacts"][number] => {
  if (block) {
    return {
      component,
      id: text(props.artifact),
      frame: text(props.frame).trim() || null,
    };
  }
  const { width } = props;
  const stories = component === "Preview" ? strings(props.stories) : [];
  const piece = {
    component,
    id: text(props.artifact),
    ...(card ? { card } : {}),
    ...(stories.length > 0 ? { stories } : {}),
  };
  return component === "Preview" && typeof width === "number" && width > 0
    ? { ...piece, width }
    : piece;
};

/** A Section's id: its title as a slug, made its own on the page with `-2`, `-3`… */
const sectionId = (title: string, taken: Set<string>): string => {
  const base =
    title.toLowerCase().replace(SLUG, "-").replace(SLUG_ENDS, "") || "section";
  let id = base;
  for (let n = 2; taken.has(id); n += 1) {
    id = `${base}-${n}`;
  }
  taken.add(id);
  return id;
};

/**
 * A parsed program's cards, Sections and media, in page order, and whether
 * it holds a Setup (the root's
 * tree as lang-core's parser leaves it: a static program's props are its
 * values). Each Option's keycap is its place in its decision, as the card
 * draws it.
 */
export const readProgram = (root: ElementNode | null): ProgramRead => {
  const read: ProgramRead = {
    title: "",
    intro: "",
    cards: [],
    sections: [],
    artifacts: [],
    images: [],
    setup: null,
    shared: {},
    shows: {},
  };
  // A block kept as a page (its root a Column, tsk-330) has no cards: only
  // the media it shows.
  if (!(root?.typeName === "Decisions" || root?.typeName === "Column")) {
    return read;
  }
  if (root.typeName === "Decisions") {
    read.title = text(root.props.title);
    read.intro = text(root.props.intro);
  }
  const taken = new Set<string>();
  /** A Decision: its card, in its Section's list, then the media on it and on its options. */
  const decision = (
    props: Record<string, unknown>,
    section: string | null
  ): void => {
    const card = cardOf(props, section);
    read.cards.push(card);
    if (section) {
      read.sections.at(-1)?.cards.push(card.id);
    }
    walk(props.media, section, card.id);
    const shared = sharedOf(props.media);
    if (shared.length > 0) {
      read.shared[card.id] = shared;
    }
    for (const option of elementsOf(props.options)) {
      walk(option.props.media, section, card.id);
      const pieces = piecesOf(option.props.media);
      if (pieces.length > 0) {
        read.shows[card.id] = {
          ...read.shows[card.id],
          [text(option.props.id)]: pieces,
        };
      }
    }
  };
  const walk = (
    value: unknown,
    section: string | null,
    card?: string
  ): void => {
    if (Array.isArray(value)) {
      for (const each of value) {
        walk(each, section, card);
      }
      return;
    }
    if (!isElement(value)) {
      return;
    }
    const { props, typeName } = value;
    if (typeName === "Section") {
      const title = text(props.title);
      const id = sectionId(title, taken);
      read.sections.push({ id, title, cards: [] });
      walk(props.children, id);
    } else if (typeName === "Decision") {
      decision(props, section);
    } else if (typeName === "Canvas" || typeName === "Preview") {
      read.artifacts.push(
        artifactOf(typeName, props, { block: root.typeName === "Column", card })
      );
    } else if (
      typeName === "Image" ||
      typeName === "Video" ||
      typeName === "Audio"
    ) {
      read.images.push(text(props.file));
    } else if (typeName === "Setup") {
      read.setup = { shape: text(props.shape) };
    } else {
      walk(props.children, section, card);
      // A kept block's Pick, and what each of its Options shows.
      walk(props.options, section, card);
      walk(props.shows, section, card);
    }
  };
  walk(root.props.children, null);
  return read;
};

const labelOf = (card: RecordCard, id: string): string =>
  card.options.find((option) => option.id === id)?.label ?? id;

/** One period at a line's end, which a list in `log.md` drops where it joins it to the next. */
const LAST_PERIOD = /\.$/u;
/** A sentence's own ending: one when it has none. */
const ENDED = /[.!?…]$/u;
const sentence = (said: string): string =>
  ENDED.test(said) ? said : `${said}.`;

/** A chosen option in `log.md`: its label, what happens next, and whether it can't be undone. */
const chosenLines = (card: RecordCard, id: string): string[] => {
  const option = card.options.find((each) => each.id === id);
  return [
    `**${labelOf(card, id)}**${option?.next ? ` — ${option.next}` : ""}`,
    ...(option?.irreversible ? ["- Can't be undone."] : []),
    ...(option?.current ? ["- What stood when it was picked."] : []),
  ];
};

/** The day of `at`, as `log.md` writes it. */
// @limit external: RFC 3339 section 5.6: full-date is YYYY-MM-DD, a timestamp's first 10 characters
const dayOf = (at: string): string => at.slice(0, 10);

/** Whether a card stands open, and the day its answer last moved. */
const standsLine = (card: RecordCard): string[] => {
  if (!cardDecided(card)) {
    return [card.at ? `Left open, answered ${dayOf(card.at)}.` : "Left open."];
  }
  if (card.ownWords) {
    // His words follow, quoted, as the note's lines are.
    return [
      `Decided${card.at ? ` ${dayOf(card.at)}` : ""}, ${decidesWords.inOwnWords}`,
    ];
  }
  return card.at ? [`Decided ${dayOf(card.at)}.`, ""] : [];
};

/**
 * The record in words (`log.md`), for sessions to read why: each card's
 * question, the day it was answered, what was chosen with what happens
 * next, or the answer in his own words, the note, the tasks it made, and
 * the options turned down (not picked yet, on a card left open), the writer's recommendation marked.
 */
export const logOf = (
  record: DecisionRecord,
  titles: Record<string, string> = {}
): string => {
  const lines = [
    `# ${record.title}`,
    "",
    `Decided ${dayOf(record.madeAt)}, from the picks and notes on decisions/${record.name}/.`,
  ];
  for (const card of record.cards) {
    lines.push("", `## ${card.question}`, "", ...standsLine(card));
    for (const id of card.chosen) {
      lines.push(...chosenLines(card, id));
    }
    if (card.settled) {
      lines.push(
        "",
        sentence(decidedByLine(card.settled)),
        ...card.settled.sources.map((source) => `- ${source}`)
      );
    }
    if (card.from) {
      lines.push(
        "",
        recordedFromLead(card.from),
        ...card.from.quote.split("\n").map((line) => `> ${line}`)
      );
    }
    if (card.dials.length > 0) {
      lines.push(
        "",
        card.dials.map(([name, value]) => `${name} ${value}`).join(" · ")
      );
    }
    if (card.note) {
      lines.push("", ...card.note.split("\n").map((line) => `> ${line}`));
    }
    if (card.tasks.length > 0) {
      lines.push(
        "",
        ...card.tasks.map(
          (id) => `- ${id}${titles[id] ? ` ${titles[id]}` : ""}`
        )
      );
    }
    const others = card.options.filter(
      (option) => !card.chosen.includes(option.id)
    );
    if (others.length > 0) {
      lines.push(
        "",
        sentence(
          `${cardDecided(card) ? "Turned down" : "Not picked yet"}: ${others
            .map(
              (option) =>
                `${option.label}${option.recommended ? " (recommended)" : ""}${option.current ? " (what stood then)" : ""}${option.next ? ` — ${option.next.replace(LAST_PERIOD, "")}` : ""}`
            )
            .join("; ")}`
        )
      );
    }
    if (card.why) {
      lines.push("", `Why it was asked: ${card.why}`);
    }
  }
  return `${lines.join("\n")}\n`;
};
