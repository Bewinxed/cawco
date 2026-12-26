/**
 * A project's decision pages, as the project page's Decisions tab reads and
 * acts on them (Projects spec §5.8; core decisions.ts for the shapes).
 *
 * - **The pages** are the folder's `decisions/<name>/` with a program or a
 *   built page, and the project's page artifacts, by name; the newest
 *   artifact of a name is the page. A program's cards are its Decision
 *   statements (core `readProgram`); an HTML page's (one whose pick the
 *   person places or operates) are read from the built page as the kit
 *   draws them (RECIPES.md: `article.dp-card`, its `h2`, `.dp-why`, its
 *   `[data-cawco-choice]` and their `[data-option]`s). So the record holds
 *   what the person saw and to-tasks needs no page definitions of its own.
 * - **A send** goes to the session that wrote the page: I'm done picking
 *   as the page's own Send does (artifacts/service.ts `send`), which
 *   revives a session at rest; a note from the tab's composer as the
 *   person's words about the page, never a Send of its picks (a note is
 *   talk, as a comment is: a Send is pressed, never typed). When that
 *   session was ended, the project's conversation is told, and reads the
 *   picks itself (a project's conversation reads every page of its
 *   project); only I'm done picking stamps the page sent.
 * - **A Send decides the page**: whichever control sends its picks (the
 *   page's own Send, the panel's, Needs you's, the tab's I'm done picking;
 *   artifacts/service.ts `sending`, or Caw's path here), `record.json` and
 *   `log.md` are written from the picks as sent, in one commit ({@link
 *   createDecisions} `decide`). The page is decided from then on.
 * - **The record follows the picks**: a pick or note on a decided page
 *   writes its record and log again from the picks as they stand, once his
 *   changes stand quiet (server.ts); so does a move of its cards' tasks.
 *   Each card carries when its own answer moved, off the page's entry, and
 *   the page the newest of those: writing it again dates nothing.
 * - **Make tasks** is a next step a decided page may take: it writes the
 *   record from the picks with the session it asks, then asks that session
 *   (or Caw) to run to-tasks over it, each task carrying
 *   `decided: <page>#<card>`. A refusal to ask puts the record back as it
 *   was, so the page stands as it was.
 * - **A page's cards** come from its own file in the folder: `page.oui`,
 *   kept there by every create and revision in a project, else the built
 *   `index.html`. Each program is read once per hash. Its artifact is the
 *   project's, one per name, and lives as long as that file (a deleted
 *   session leaves it with no session; db/schema.ts `artifacts.instanceId`).
 * - **Links between pages** are derived from those programs on every list:
 *   a decision whose `after` names another page's decision (`page#card`)
 *   puts that page in its own page's `after`, and its page in the other's
 *   `unlocks`. An `after` naming no decision of the project's links
 *   nothing; its writer is told so on create and revision (`linksOf`).
 */

import type { ChoiceEntry } from "@cawco/core/choices";
import {
  eachFileOnce,
  type Said,
  SEND_WRITES_MAX,
} from "@cawco/core/comments/model";
import {
  type AfterLinks,
  cardDecided,
  cardRef,
  DECIDED_FIELD,
  type DecisionCard,
  type DecisionLink,
  type DecisionOption,
  type DecisionPageRead,
  type DecisionPageSummary,
  type DecisionRecord,
  type DecisionSent,
  type DecisionState,
  type DecisionsList,
  type DecisionWriter,
  decidedOf,
  logOf,
  nextOfOption,
  pickRecord,
  picksMade,
  type RecordCard,
  recordOf,
  recordPath,
} from "@cawco/core/decisions";
import { AFTER_REF } from "@cawco/core/decisions-library";
import type { HeldSends } from "@cawco/core/held-sends";
import { makeKeyedLock } from "@cawco/core/keyed-lock";
import { ENDED_STATUSES, type InstanceRow } from "@cawco/core/protocol";
import { artifactLink } from "@cawco/core/references";
import { noticeWords } from "@cawco/core/words/notices";
import { Effect, Predicate } from "effect";
import { Elysia, ElysiaStatus, problem, t } from "elysia";
import type { Artifacts } from "./artifacts/service";
import type { ArtifactTaker } from "./artifacts/taker";
import type { WriteKeyring } from "./artifacts/write-key";
import { CarriedFiles } from "./carried-files";
import { commentAttachment } from "./comment-attachment";
import type { ArtifactRow } from "./db/artifacts";
import type { PublicInstanceRow } from "./db/instances";
import { DECISION_OWN_WORDS, DECISION_TIMES } from "./db/migration-names";
import type { PersonsSend } from "./db/stored-types";
import type { DecisionLinks, DecisionProblem } from "./decision-problems";
import { PROGRAM_FILE, readKept } from "./decision-program";
import { boardTitle } from "./labels";
import type { HubLifetimeShape } from "./lifetime";
import {
  type changeFolderFiles,
  eachFile,
  type folderFileNames,
  type folderHistory,
  makeFolderReads,
  type OpenFolder,
  openFolder,
  type readFolderFileAt,
} from "./project-folder";
import type { ProblemsOf } from "./refusal";
import type { Tasks } from "./tasks";
import type { Carried, TriggerEvent } from "./trigger-event";
import type { Routed } from "./triggers";

const NAME = /^[a-z0-9][a-z0-9-]{0,62}$/u;

// --- the built page, read as the kit draws it ---------------------------------

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
  hellip: "…",
  mdash: "—",
  ndash: "–",
  middot: "·",
  times: "×",
  rarr: "→",
};
const ENTITY = /&(#x[0-9a-f]+|#\d+|[a-z]+);/giu;
const SPACES = /\s+/gu;

/** Text as the page shows it: its entities read, its runs of space one space. */
const shown = (raw: string): string =>
  raw
    .replace(ENTITY, (whole, name: string) => {
      if (name.startsWith("#x") || name.startsWith("#X")) {
        return String.fromCodePoint(Number.parseInt(name.slice(2), 16));
      }
      if (name.startsWith("#")) {
        return String.fromCodePoint(Number(name.slice(1)));
      }
      return ENTITIES[name.toLowerCase()] ?? whole;
    })
    .replace(SPACES, " ")
    .trim();

const MOCKUP_CLASS = /(?:^|\s)mk-([a-z0-9-]+)(?:\s|$)/u;

/** A label a page written to the old kit put before an option's part ("Gets:", "Costs:", "Builds:"). */
const PART_LABEL = /^(?:Gets|Costs|Builds):\s*/u;
/** An option's part as the writer's own sentence: a page from before the kit dropped its labels keeps them out of the card. */
const unlabelled = (raw: string): string => shown(raw).replace(PART_LABEL, "");

/** What a page says of itself: its title and its cards, in page order, and whether its program holds a project's Setup. */
export interface ReadPage {
  cards: DecisionCard[];
  setup?: boolean;
  title: string;
}

interface OpenArticle {
  mockup: string | null;
  question: string;
  why: string;
}

interface OpenOption {
  cost: string;
  label: string;
  line: string;
  option: DecisionOption;
}

/**
 * A built decision page's title and cards. A card is a choice group
 * (`[data-cawco-choice]` with options): its question and why are its
 * article's, its options labelled by their `<b>`, their first plain
 * `<span>` (what happens next if it is picked), a `.dp-irreversible` when
 * it can't be undone; the recommended one carries `data-recommended`, its
 * `.dp-tag` the badge the person reads and nothing the hub reads. A page
 * written before 2026-12-25 says its cost in a `.dp-cost`, read into what
 * happens next (core decisions.ts `nextOfOption`); its `.dp-builds` is not
 * read. A choice group outside an article is named by its `aria-label`.
 */
const readPage = async (html: string): Promise<ReadPage> => {
  let title = "";
  let docTitle = "";
  const cards: DecisionCard[] = [];
  let article: OpenArticle | null = null;
  let card: DecisionCard | null = null;
  let option: OpenOption | null = null;
  let span: {
    kind: "dp-tag" | "dp-cost" | "dp-irreversible" | undefined;
    text: string;
  } | null = null;
  const closeOption = () => {
    if (option && card) {
      option.option.label = shown(option.label) || option.option.id;
      card.options.push({
        ...option.option,
        next: nextOfOption({
          line: unlabelled(option.line),
          cost: unlabelled(option.cost),
        }),
      });
    }
    option = null;
  };
  await new HTMLRewriter()
    .on("title", {
      text(chunk) {
        docTitle += chunk.text;
      },
    })
    .on(".dp-hero h1", {
      text(chunk) {
        title += chunk.text;
      },
    })
    .on("article.dp-card", {
      element(element) {
        article = { question: "", why: "", mockup: null };
        element.onEndTag(() => {
          article = null;
        });
      },
    })
    .on("article.dp-card h2", {
      text(chunk) {
        if (article) {
          article.question += chunk.text;
        }
      },
    })
    .on("article.dp-card .dp-why", {
      text(chunk) {
        if (article) {
          article.why += chunk.text;
        }
      },
    })
    .on("article.dp-card .mk", {
      element(element) {
        const found = MOCKUP_CLASS.exec(element.getAttribute("class") ?? "");
        if (article && found && !article.mockup) {
          article.mockup = found[1];
        }
      },
    })
    .on("[data-cawco-choice]", {
      element(element) {
        const id = element.getAttribute("data-cawco-choice")?.trim();
        if (!id) {
          return;
        }
        const open: OpenArticle | null = article;
        const next: DecisionCard = {
          id,
          question:
            shown(open?.question ?? "") ||
            shown(element.getAttribute("aria-label") ?? "") ||
            id,
          why: shown(open?.why ?? ""),
          multiple: element.hasAttribute("data-cawco-multiple"),
          // A kind is a program's (core decides.ts): an HTML page's choice is the person's.
          kind: null,
          mockup: open?.mockup ?? null,
          options: [],
          after: [],
          section: null,
        };
        card = next;
        element.onEndTag(() => {
          closeOption();
          if (
            next.options.length > 0 &&
            !cards.some((each) => each.id === next.id)
          ) {
            cards.push(next);
          }
          card = null;
        });
      },
    })
    .on("[data-cawco-choice] [data-option]", {
      element(element) {
        const id = element.getAttribute("data-option")?.trim();
        if (!(card && id)) {
          return;
        }
        closeOption();
        option = {
          cost: "",
          label: "",
          line: "",
          option: {
            id,
            keycap: card.options.length + 1,
            label: "",
            next: "",
            recommended: element.hasAttribute("data-recommended"),
          },
        };
        element.onEndTag(() => closeOption());
      },
    })
    .on("[data-cawco-choice] [data-option] b", {
      text(chunk) {
        if (option) {
          option.label += chunk.text;
        }
      },
    })
    .on("[data-cawco-choice] [data-option] span", {
      element(element) {
        const classes = (element.getAttribute("class") ?? "").split(SPACES);
        const kind = (["dp-tag", "dp-cost", "dp-irreversible"] as const).find(
          (one) => classes.includes(one)
        );
        const retired = classes.includes("dp-builds");
        const open = { kind, text: "" };
        span = open;
        element.onEndTag(() => {
          if (option) {
            if (open.kind === "dp-tag") {
              // The badge's words: the person's, never read for the mark.
            } else if (open.kind === "dp-cost") {
              option.cost ||= open.text;
            } else if (open.kind === "dp-irreversible") {
              option.option.irreversible = true;
            } else if (!(retired || option.line)) {
              option.line = open.text;
            }
          }
          span = null;
        });
      },
      text(chunk) {
        if (span) {
          span.text += chunk.text;
        }
      },
    })
    .transform(new Response(html))
    .text();
  return { title: shown(title) || shown(docTitle), cards };
};

// --- the module ------------------------------------------------------------------

/** What a project's page needs of its artifact. */
interface PageArtifact {
  meta: {
    /** When its session last revised it or asked anew, ISO; null before. */
    revisedAt: string | null;
    sentAt: string | null;
    /** Why something he sent of it (its picks, a note, a comment) waits on the project still (core held-sends.ts); null when nothing does. */
    waits: HeldSends | null;
    sentText: string | null;
  };
  row: ArtifactRow;
  state: Record<string, ChoiceEntry>;
}

/** One task as the record reads it: its id, its title and the card it names. */
interface DecidedTask {
  card: string;
  id: string;
  page: string;
  title: string;
}

export interface DecisionsDeps {
  /** The page artifacts of a project, newest first. */
  artifacts: (projectId: string) => ArtifactRow[];
  /** Broadcasts that a project's decision pages changed. */
  changed: (projectId: string) => void;
  /** Writes and deletes files of the project's folder in one commit, as the operator. */
  commit: (
    projectId: string,
    change: {
      deletes: string[];
      writes: { content: string; path: string }[];
    },
    message: string
  ) => Promise<ProblemsOf<ReturnType<typeof changeFolderFiles>> | undefined>;
  /** Whether a once-step has run, and that it did (db `data_migrations`): {@link Decisions.datePicksOnce}. */
  dataMigrated: (name: string) => boolean;
  /** One page of the commits that changed a file of the project's folder, newest first, past `skip` of them. */
  folderHistory: (
    projectId: string,
    path: string,
    skip: number
  ) => ReturnType<typeof folderHistory>;
  /** The names of the entries in one folder of the project's; the folder's problem when it does not list. */
  folderNames: (
    projectId: string,
    path: string
  ) => Promise<string[] | ProblemsOf<ReturnType<typeof folderFileNames>>>;
  /** A file of the project's folder as one commit held it; undefined when it had none. */
  folderTextAt: typeof readFolderFileAt;
  instance: (id: string) => InstanceRow | undefined;
  /** The kept sessions among `ids`, in one read. */
  instances: (ids: string[]) => PublicInstanceRow[];
  /** The hub's lifetime: record writes run on it, and a record followed is forked on it. */
  lifetime: HubLifetimeShape;
  markDataMigrated: (name: string) => void;
  /** An artifact's doc as the page reads it: its picks and its last send. */
  page: (artifactId: string) => {
    meta: PageArtifact["meta"];
    state: Record<string, ChoiceEntry>;
  };
  /** Whether the project is the hub's. */
  projectExists: (projectId: string) => boolean;
  /**
   * The person's I'm done picking on a page's artifact: its Send
   * (artifacts/service.ts `sendPage`), through `route`, heard by `to`.
   * Answers the session that heard it, or the artifact's refusal: its
   * status and sentence.
   */
  send: Artifacts["sendPage"];
  /**
   * Whether the send `uuid` (a Make tasks ask) is in flight: its session
   * has not read it yet, or the turn that read it has not ended.
   */
  sendInFlight: (uuid: string) => boolean;
  /**
   * Who hears the person on `artifact`: the one his marks and the hub's own
   * send of his answers go to (artifacts/taker.ts), its writer while it
   * takes input, else a trigger on it (triggers.ts). `writer`: the session
   * that wrote it, as its reader holds it.
   */
  taker: (artifact: ArtifactRow, writer: PublicInstanceRow) => ArtifactTaker;
  /** A Send's carried writes (core `SendBody.writes`) applied to the artifact's doc (artifacts/sync.ts `takeSentWrites`): why not, or null. */
  takeWrites: (
    artifactId: string,
    writes: string,
    keyring: WriteKeyring
  ) => string | null;
  /** The project's tasks that name a card ({@link DECIDED_FIELD}). */
  tasks: (
    projectId: string
  ) => Promise<DecidedTask[] | ProblemsOf<ReturnType<Tasks["list"]>>>;
  /** The person's words or act to a session ({@link PersonsSend}), through the one send path, as the send `uuid`: why it did not take them, or nothing. */
  tell: (
    instance: InstanceRow,
    said: PersonsSend,
    uuid: string,
    /** The pictures and files that came with them. */
    carried?: Carried
  ) => string | undefined;
  /** A trigger on a page whose session takes no input now, to the router (triggers.ts `route`): who took it, or why none did. */
  trigger: (projectId: string, event: TriggerEvent) => Promise<Routed>;
}

/** Why a project's folder does not say what a file of it held at some commit. */
type HistoryProblem =
  | ProblemsOf<ReturnType<typeof folderHistory>>
  | ProblemsOf<ReturnType<typeof readFolderFileAt>>;

/** The record as written: what the hub reads back, with who it asked. */
interface StoredRecord extends DecisionRecord {
  /** The send that asked its session, or the project's conversation. */
  askedSend?: string;
}

/** A path at or under a page's folder, and the page's name. */
const PAGE_PATH = /^decisions\/([a-z0-9][a-z0-9-]{0,62})(?:\/|$)/u;

const logPath = (name: string) => `decisions/${name}/log.md`;
const builtPath = (name: string) => `decisions/${name}/index.html`;
const programPath = (name: string) => `decisions/${name}/${PROGRAM_FILE}`;

/** A page's picks and notes. */
const responses = (state: Record<string, ChoiceEntry>): ChoiceEntry[] =>
  Object.values(state);

/** The record file's text: two-space JSON on a final newline, as a repository keeps it. */
const recordText = (record: StoredRecord): string =>
  `${JSON.stringify(record, null, 2)}\n`;

/** A dials panel named as a card, its values in order, each as written. */
const dialsOf = (
  state: Record<string, ChoiceEntry>,
  card: string
): [string, string][] => {
  const dials: ChoiceEntry | undefined = state.dials;
  const panels = dials?.value;
  if (!Predicate.isObject(panels)) {
    return [];
  }
  const panel = panels[card];
  if (!Predicate.isObjectOrArray(panel)) {
    return [];
  }
  return Object.entries(panel).map(([key, value]) => [
    key,
    typeof value === "string" ? value : JSON.stringify(value),
  ]);
};

/**
 * The still of a card's mockup in its chosen state, by the mockup's built
 * output. A mockup takes no pick today (CONTRACT.md), so there is none; the
 * one place a bake that draws the chosen state fills.
 */
const stillOf = (_name: string, _mockup: string | null): string | null => null;

/**
 * A page's cards as its record keeps them: each as he saw it, what is picked
 * on it now (an option the card still offers) or that he answered it in his
 * own words, who settled it when he did not, his note, its dials, and the tasks filed from it.
 */
const recordCardsOf = (
  name: string,
  cards: DecisionCard[],
  state: Record<string, ChoiceEntry>,
  tasks: DecidedTask[]
): RecordCard[] =>
  cards.map((card) => {
    const entry = state[card.id];
    const chosen = (entry?.options ?? []).filter((id) =>
      card.options.some((option) => option.id === id)
    );
    const note = entry?.note?.trim() ?? "";
    return {
      id: card.id,
      question: card.question,
      why: card.why,
      options: card.options,
      chosen,
      dials: dialsOf(state, card.id),
      note,
      ...(entry?.ownWords && note ? { ownWords: true as const } : {}),
      at: entry && answered({ chosen, note }) ? entry.at : null,
      ...(entry?.settled ? { settled: entry.settled } : {}),
      ...(entry?.from ? { from: entry.from } : {}),
      tasks: tasks
        .filter((task) => task.card === card.id)
        .map((task) => task.id),
      mockup: card.mockup,
      still: stillOf(name, card.mockup),
    };
  });

/** Whether a card was answered: picked, answered in his own words, or left open with his note. */
const answered = (card: Pick<RecordCard, "chosen" | "note">): boolean =>
  card.chosen.length > 0 || card.note !== "";

/** When `cards` were last answered: the newest of their own times; undefined where none has one. */
const decidedAt = (cards: readonly RecordCard[]): string | undefined =>
  cards
    .flatMap((card) => (card.at ? [card.at] : []))
    .toSorted()
    .at(-1);

/** Whether two readings of a card hold the same answer: a note is not one, so the same words turned into his answer are another. */
const sameAnswer = (a: RecordCard, b: RecordCard): boolean =>
  Bun.deepEquals(
    [a.chosen, a.note, a.ownWords],
    [b.chosen, b.note, b.ownWords]
  );

/** Its record and log as files, the log naming each task by its title. */
const recordFiles = (
  record: StoredRecord,
  titles: Record<string, string>
): { content: string; path: string }[] => [
  { path: recordPath(record.name), content: recordText(record) },
  { path: logPath(record.name), content: logOf(record, titles) },
];

/** Each task's title by its id, for a log. */
const titlesOf = (tasks: DecidedTask[]): Record<string, string> =>
  Object.fromEntries(tasks.map((task) => [task.id, task.title]));

/**
 * What its record says was decided, for the Decisions tab's search: each
 * card's chosen options by label, and the why behind its pick (core
 * `pickRecord`: the settler's why, or his note on his own, which is his
 * answer itself on a card answered in his own words).
 */
const answersOf = (record: DecisionRecord | null): string[] =>
  (record?.cards ?? []).flatMap((card) => {
    if (!cardDecided(card)) {
      return [];
    }
    const labels = card.chosen.map(
      (id) => card.options.find((option) => option.id === id)?.label ?? id
    );
    const { why } = pickRecord(card);
    return why ? [...labels, why] : labels;
  });

/** The `page#card` an `after` on page `page` names: `page#card` across pages, a bare id on its own page. */
const afterId = (page: string, ref: string): string => {
  const found = AFTER_REF.exec(ref);
  return found ? cardRef(found[1] ?? page, found[2] ?? "") : ref;
};

/** Why an `after` names nothing: the page it names has no such decision, or there is no such page. */
const unlinkedWhy = (
  pages: { name: string }[],
  /** The pages whose file does not read, so what they ask isn't known. */
  unread: ReadonlySet<string>,
  from: string,
  ref: string
): string => {
  const at = from.indexOf("#");
  const page = from.slice(0, at);
  if (unread.has(page)) {
    return `${ref}: ${page}'s file does not read, so its decisions aren't known`;
  }
  return pages.some((each) => each.name === page)
    ? `${ref}: ${page} has no decision ${from.slice(at + 1)}`
    : `${ref}, which no decision page of this project has`;
};

/**
 * Each page's links to the others: the pages one of its decisions comes
 * after, and the pages with a decision after one of its own, each once, in
 * the order its cards name them. An `after` on its own page, or naming no
 * decision of the project's, links nothing.
 */
const linksAmong = (
  pages: { cards: DecisionCard[]; name: string; title: string }[]
): Map<string, { after: DecisionLink[]; unlocks: DecisionLink[] }> => {
  const ids = new Set(
    pages.flatMap((page) =>
      page.cards.map((card) => cardRef(page.name, card.id))
    )
  );
  const byName = new Map(pages.map((page) => [page.name, page]));
  const links = new Map<
    string,
    { after: DecisionLink[]; unlocks: DecisionLink[] }
  >(pages.map((page) => [page.name, { after: [], unlocks: [] }]));
  const add = (list: DecisionLink[], page: { name: string; title: string }) => {
    if (!list.some((each) => each.name === page.name)) {
      list.push({ name: page.name, title: page.title });
    }
  };
  for (const page of pages) {
    for (const card of page.cards) {
      for (const ref of card.after) {
        const from = afterId(page.name, ref);
        const target = byName.get(from.slice(0, from.indexOf("#")));
        if (target && target.name !== page.name && ids.has(from)) {
          add(links.get(page.name)?.after ?? [], target);
          add(links.get(target.name)?.unlocks ?? [], page);
        }
      }
    }
  }
  return links;
};

/** The sessions that wrote a read's pages, by id. */
type Writers = ReadonlyMap<string, PublicInstanceRow>;

export const createDecisions = (deps: DecisionsDeps) => {
  /** The refusal of a project the hub does not keep; none for one it does. */
  const unknownProject = (projectId: string) =>
    deps.projectExists(projectId)
      ? undefined
      : problem(404, {
          code: "decision-project-unknown",
          detail: `The hub keeps no project ${projectId}.`,
        });

  /** Pages' programs, built pages and records, each as last read off its file. */
  const programs = makeFolderReads((program): ReadPage => {
    const { title, cards, setup } = readKept(program);
    return { title, cards, setup: setup !== null };
  });
  const builtPages = makeFolderReads(readPage);
  const records = makeFolderReads(recordOf);

  /** A page's title and cards from its own file in the folder: its program (page.oui), else an HTML page's built index.html; undefined when it has neither. */
  const keptPage = async (
    name: string,
    folder: OpenFolder
  ): Promise<ReadPage | undefined | DecisionProblem> => {
    const program = await programs(folder, programPath(name));
    return program === undefined
      ? await builtPages(folder, builtPath(name))
      : program;
  };

  /**
   * The names among `folders` that hold a program or a built page and are
   * not `known`. One whose file doesn't read (too large, a folder by its
   * name) is among them: whoever reads that page hears why, and the others
   * are read beside it.
   */
  const keptNames = async (
    folder: OpenFolder,
    folders: string[],
    known: ReadonlyMap<string, unknown>
  ): Promise<string[]> => {
    const unknown = folders.filter(
      (name) => NAME.test(name) && !known.has(name)
    );
    const pages = await eachFile(unknown, (name) => keptPage(name, folder));
    return unknown.filter((_name, at) => pages[at] !== undefined);
  };

  /** Each page name with its newest artifact, and the folder's built pages beside them. */
  const pageNames = async (
    projectId: string,
    folder = openFolder(projectId)
  ): Promise<
    { artifact: ArtifactRow | null; name: string }[] | DecisionProblem
  > => {
    const byName = new Map<string, ArtifactRow | null>();
    for (const row of deps.artifacts(projectId)) {
      if (!byName.has(row.name)) {
        byName.set(row.name, row);
      }
    }
    const folders = await deps.folderNames(projectId, "decisions");
    if (folders instanceof ElysiaStatus) {
      return folders;
    }
    for (const name of await keptNames(folder, folders, byName)) {
      byName.set(name, null);
    }
    return [...byName].map(([name, artifact]) => ({ name, artifact }));
  };

  const readRecord = async (
    projectId: string,
    name: string,
    folder = openFolder(projectId)
  ): Promise<StoredRecord | null | DecisionProblem> =>
    (await records(folder, recordPath(name))) ?? null;

  /** The sessions that wrote `artifacts`, by id, read together. */
  const writersOf = (artifacts: (ArtifactRow | null)[]): Writers => {
    const ids = new Set(
      artifacts.flatMap((artifact) => artifact?.instanceId ?? [])
    );
    return new Map(
      (ids.size > 0 ? deps.instances([...ids]) : []).map((row) => [row.id, row])
    );
  };

  /**
   * The session that wrote `artifact`, of `writers`, and who hears the
   * person on it ({@link DecisionsDeps.taker}). Whether one asleep could be
   * woken reads its machine, its account and its folder, so a list asks it
   * (`whole` false) only of the pages it draws it for, whose picks are on
   * their way to that session (`state`): three hundred pages asked at once
   * was most of the tab's read.
   */
  const writerOf = (
    artifact: ArtifactRow | null,
    writers: Writers,
    state: DecisionState,
    whole: boolean
  ): DecisionWriter | null => {
    const row = artifact?.instanceId
      ? writers.get(artifact.instanceId)
      : undefined;
    if (!(artifact && row)) {
      return null;
    }
    const asked = whole || state === "sent" || state === "making";
    return {
      instanceId: row.id,
      title: boardTitle(row),
      ended: asked
        ? deps.taker(artifact, row).to !== "writer"
        : ENDED_STATUSES.has(row.status),
    };
  };

  /**
   * Whether its Make tasks ask is in flight: the asked session's send of it
   * unread or its turn not ended. Never the asked session's other work.
   */
  const making = (record: StoredRecord): boolean =>
    !!record.askedSend && deps.sendInFlight(record.askedSend);

  /**
   * Where a page stands: decided from his Send of its picks (its record
   * stands), making while its tasks are made, until its session revises it
   * or asks anew, which asks him again (picking, its record kept) until his
   * next Send; sent when he sent it with no picks to carry; else picking.
   */
  const stateOf = (
    record: StoredRecord | null,
    page: PageArtifact | null
  ): DecisionState => {
    const revisedAt = page?.meta.revisedAt;
    const sentAt = page?.meta.sentAt;
    const askedAgain = !!revisedAt && (!sentAt || revisedAt > sentAt);
    if (record && !askedAgain) {
      return making(record) ? "making" : "decided";
    }
    if (record) {
      return "picking";
    }
    if (sentAt && !responses(page.state).some((entry) => entry.at > sentAt)) {
      return "sent";
    }
    return "picking";
  };

  /**
   * A page's title and cards, from its own file in the project's folder:
   * its program (page.oui), else an HTML page's built index.html.
   */
  const pageOf = async (
    projectId: string,
    name: string,
    folder = openFolder(projectId)
  ): Promise<ReadPage | DecisionProblem> =>
    (await keptPage(name, folder)) ?? { title: name, cards: [] };

  /** One page read whole: its program or built page, its doc, its record and its tasks. */
  const readOne = async (
    projectId: string,
    name: string,
    artifact: ArtifactRow | null,
    tasks: DecidedTask[],
    /** A list's own: its pages' writers and its open folder, each read once for all of them. */
    listed?: { folder: OpenFolder; writers: Writers }
  ): Promise<{ read: DecisionPageRead; page: ReadPage } | DecisionProblem> => {
    const folder = listed?.folder ?? openFolder(projectId);
    const writers = listed?.writers ?? writersOf([artifact]);
    const page = await pageOf(projectId, name, folder);
    if (page instanceof ElysiaStatus) {
      return page;
    }
    const doc: PageArtifact | null = artifact
      ? { row: artifact, ...deps.page(artifact.id) }
      : null;
    const state = doc?.state ?? {};
    const record = await readRecord(projectId, name, folder);
    if (record instanceof ElysiaStatus) {
      return record;
    }
    const own = tasks.filter((task) => task.page === name);
    const stands = stateOf(record, doc);
    const read: DecisionPageRead = {
      name,
      title: page.title || name,
      artifactId: artifact?.id ?? null,
      writer: writerOf(artifact, writers, stands, listed === undefined),
      cards: page.cards.length,
      picked: picksMade(
        page.cards.map((card) => ({ id: card.id, card })),
        state
      ).made,
      // His answer in his own words is counted with the picks, never as a note.
      notes: page.cards.filter(
        (card) => !state[card.id]?.ownWords && state[card.id]?.note?.trim()
      ).length,
      decided: record?.cards.filter(cardDecided).length ?? 0,
      tasks: own.length,
      state: stands,
      updatedAt: artifact?.updatedAt.getTime() ?? 0,
      sentAt: doc?.meta.sentAt ?? null,
      waits: doc?.meta.waits ?? null,
      record: record ? withTasks(record, own) : null,
    };
    return { read, page };
  };

  /**
   * Whether a page is a decision page: its built page has cards (the kit's
   * choice groups, {@link readPage}), its program holds a project's Setup
   * (a setup page, whose questions go through `ask`), or a record was made
   * from it. A page
   * artifact without them, a design system's Foundations specimen
   * ("Caw&Co foundations", nightly 3944), is no decision: it is not listed,
   * read, sent on, or a session's open question.
   */
  const decisionPage = (read: DecisionPageRead, page: ReadPage): boolean =>
    page.cards.length > 0 || page.setup === true || read.record !== null;

  /** A record with each card's tasks as the task list has them now. */
  const withTasks = (
    record: StoredRecord,
    tasks: DecidedTask[]
  ): DecisionRecord => ({
    name: record.name,
    title: record.title,
    madeAt: record.madeAt,
    askedOf: record.askedOf,
    cards: record.cards.map((card) => ({
      ...card,
      tasks: tasks
        .filter((task) => task.card === card.id)
        .map((task) => task.id),
    })),
  });

  const find = async (projectId: string, name: string) => {
    const unknown = unknownProject(projectId);
    if (unknown) {
      return unknown;
    }
    if (!NAME.test(name)) {
      return problem(400, {
        code: "decision-page-name-unfit",
        detail: `${JSON.stringify(name)} names no page.`,
      });
    }
    const names = await pageNames(projectId);
    if (names instanceof ElysiaStatus) {
      return names;
    }
    const found = names.find((page) => page.name === name);
    const tasks = found ? await deps.tasks(projectId) : undefined;
    if (tasks instanceof ElysiaStatus) {
      return tasks;
    }
    const one =
      found && tasks
        ? await readOne(projectId, name, found.artifact, tasks)
        : undefined;
    if (one instanceof ElysiaStatus) {
      return one;
    }
    if (!(one && decisionPage(one.read, one.page))) {
      return problem(404, {
        code: "decision-page-missing",
        detail: `This project has no decision page ${name}.`,
      });
    }
    return one;
  };

  /**
   * Who hears a page's send or its Make tasks, as its read names them
   * ({@link writerOf}, from {@link DecisionsDeps.taker}): its writer while it
   * takes input, else a trigger on it (triggers.ts).
   */
  const heardBy = (
    read: DecisionPageRead
  ): { instance: InstanceRow } | { caw: true } => {
    const { writer } = read;
    const instance =
      writer && !writer.ended ? deps.instance(writer.instanceId) : undefined;
    return instance && read.artifactId ? { instance } : { caw: true };
  };

  /** What tells the session the router gave a page to that it is its now: where it is and how to read it. */
  const handedToCaw = (read: DecisionPageRead): string =>
    `${read.writer ? `Its session “${read.writer.title}” has ended, so this page is yours` : "No session holds this page now, so it is yours"}: read the person's picks and notes with artifact_read({ id: "${read.artifactId}" }).`;

  /** A trigger on decision page `read` (its artifact), as the person's words or act there; `said`: as the session that wrote it is told them. */
  const pageTrigger = (
    read: DecisionPageRead,
    name: string,
    what: string,
    delta: string,
    said: PersonsSend,
    carried?: Carried
  ): TriggerEvent => ({
    kind: "person-request",
    thing: {
      kind: "artifact",
      id: read.artifactId ?? `decisions/${name}`,
      name: `the decision page “${read.title}” (decisions/${name}/)`,
    },
    what,
    delta,
    ...(said.by === "you"
      ? { personSaid: said.personSaid ?? [said.words] }
      : {}),
    ...(carried ? { carried } : {}),
    who: "you",
    ...(read.writer
      ? { own: { kind: "said", to: read.writer.instanceId, said } }
      : {}),
  });

  /** Why its session did not take what the person sent there (`why`), as a refusal; undefined when it did. */
  const untaken = (why: string | undefined) =>
    why === undefined
      ? undefined
      : problem(409, { code: "decision-unheard", detail: why });

  /** Why a trigger reached no session, as a refusal; undefined when one took it (held counts: it waits on the project). */
  const unrouted = (routed: Routed) =>
    routed.to === "lost"
      ? problem(409, { code: "decision-unheard", detail: routed.why })
      : undefined;

  /**
   * A project's record writes, one at a time: each reads the records the
   * last one left and commits on that, so the read is inside the turn with
   * the commit (the folder's own turn covers the commit alone). Records are
   * a project's, so projects write beside each other.
   */
  const recordTurns = makeKeyedLock();
  /** `work` in project `projectId`'s record turn, which starts at once when the project's records are free. */
  const serially = <T>(projectId: string, work: () => Promise<T>): Promise<T> =>
    deps.lifetime.run(
      recordTurns.withLock(
        projectId,
        Effect.tryPromise({ try: () => work(), catch: (error) => error })
      )
    );

  /**
   * Page `name`'s record as it stands now: its cards from its own file,
   * with the picks of `artifactId` as they are and its tasks as filed, after
   * the cards of `prior` a revision took off the page, kept as they were.
   * Dated by its cards' own answers ({@link decidedAt}), as `prior` was where
   * none has a time; who was asked to make its tasks kept. Without its artifact or its cards, `prior`
   * with its tasks moved; null when there is no `prior` either.
   */
  const recordNow = async (
    projectId: string,
    name: string,
    artifactId: string | null,
    prior: StoredRecord | null,
    tasks: DecidedTask[]
  ): Promise<StoredRecord | null | DecisionProblem> => {
    const own = tasks.filter((task) => task.page === name);
    const page = await pageOf(projectId, name);
    if (page instanceof ElysiaStatus) {
      return page;
    }
    if (!artifactId || page.cards.length === 0) {
      return prior ? { ...prior, ...withTasks(prior, own) } : null;
    }
    const { meta, state } = deps.page(artifactId);
    const onPage = recordCardsOf(name, page.cards, state, own);
    // A card a revision took off the page stays in the record as it was
    // decided; its entry, which the page's doc keeps, still says when, and
    // that its note was his answer, which a record written before cards said
    // so lacks.
    const taken = (prior ? withTasks(prior, own).cards : [])
      .filter((card) => !onPage.some((each) => each.id === card.id))
      .map((card) => ({
        ...card,
        ...(state[card.id]?.ownWords &&
        card.chosen.length === 0 &&
        state[card.id]?.note?.trim() === card.note
          ? { ownWords: true as const }
          : {}),
        at: card.at ?? (answered(card) ? (state[card.id]?.at ?? null) : null),
      }));
    const cards = [...taken, ...onPage];
    return {
      name,
      title: page.title || name,
      madeAt:
        decidedAt(cards) ??
        meta.sentAt ??
        prior?.madeAt ??
        new Date().toISOString(),
      askedOf: prior?.askedOf ?? null,
      ...(prior?.askedSend ? { askedSend: prior.askedSend } : {}),
      cards,
    };
  };

  /** Page `name`'s record as it stands now with its tasks and the record before it ({@link recordNow} over what the folder holds). */
  const recordFor = async (
    projectId: string,
    name: string,
    artifactId: string | null
  ) => {
    const tasks = await deps.tasks(projectId);
    if (tasks instanceof ElysiaStatus) {
      return tasks;
    }
    const prior = await readRecord(projectId, name);
    if (prior instanceof ElysiaStatus) {
      return prior;
    }
    const next = await recordNow(projectId, name, artifactId, prior, tasks);
    if (next instanceof ElysiaStatus) {
      return next;
    }
    return { tasks, prior, next };
  };

  /** Each page name's newest artifact, by name. */
  const artifactsByName = (projectId: string): Map<string, string> => {
    const byName = new Map<string, string>();
    for (const row of deps.artifacts(projectId)) {
      if (!byName.has(row.name)) {
        byName.set(row.name, row.id);
      }
    }
    return byName;
  };

  /** The files of page `name`'s record written again from its picks and tasks: none when it has no record or nothing moved; the folder's problem when it does not read. */
  const followedFiles = async (
    projectId: string,
    name: string,
    artifactId: string | null,
    tasks: DecidedTask[]
  ): Promise<{ content: string; path: string }[] | DecisionProblem> => {
    const prior = await readRecord(projectId, name);
    if (prior instanceof ElysiaStatus || !prior) {
      return prior ?? [];
    }
    const next = await recordNow(projectId, name, artifactId, prior, tasks);
    if (next instanceof ElysiaStatus) {
      return next;
    }
    return next && !Bun.deepEquals(next, prior)
      ? recordFiles(next, titlesOf(tasks))
      : [];
  };

  /** Page `name`'s record as each commit that changed it left it, newest first; ends on the problem of one that does not read. */
  const recordVersions = async function* (
    projectId: string,
    name: string
  ): AsyncGenerator<
    { at: string; record: DecisionRecord | null } | HistoryProblem
  > {
    for (let skip = 0, more = true; more;) {
      const page = await deps.folderHistory(projectId, recordPath(name), skip);
      if (page instanceof ElysiaStatus) {
        yield page;
        return;
      }
      for (const { date, sha } of page.commits) {
        const text = await deps.folderTextAt(projectId, sha, recordPath(name));
        if (text instanceof ElysiaStatus) {
          yield text;
          return;
        }
        yield {
          at: new Date(date).toISOString(),
          record: text === undefined ? null : recordOf(text),
        };
      }
      ({ more } = page);
      skip += page.commits.length;
    }
  };

  /**
   * When each of `undated`, cards of page `name`'s record whose page no
   * longer holds their entries, was answered as it stands: the oldest of the
   * record's commits, newest back, that hold the same answer, by its id.
   */
  const answeredInHistory = async (
    projectId: string,
    name: string,
    undated: readonly RecordCard[]
  ): Promise<Map<string, string> | HistoryProblem> => {
    const found = new Map<string, string>();
    let open = [...undated];
    if (open.length === 0) {
      return found;
    }
    for await (const version of recordVersions(projectId, name)) {
      if (version instanceof ElysiaStatus) {
        return version;
      }
      open = open.filter((card) => {
        const was = version.record?.cards.find((each) => each.id === card.id);
        return was !== undefined && sameAnswer(was, card);
      });
      for (const card of open) {
        found.set(card.id, version.at);
      }
      if (open.length === 0) {
        break;
      }
    }
    return found;
  };

  /** {@link recordNow} of page `name`, each answered card with no time of its own given its commit's ({@link answeredInHistory}): its files; none when it has no record. */
  const datedFiles = async (
    projectId: string,
    name: string,
    artifactId: string | null,
    tasks: DecidedTask[]
  ): Promise<
    { content: string; path: string }[] | DecisionProblem | HistoryProblem
  > => {
    const prior = await readRecord(projectId, name);
    if (prior instanceof ElysiaStatus || !prior) {
      return prior ?? [];
    }
    const next = await recordNow(projectId, name, artifactId, prior, tasks);
    if (next instanceof ElysiaStatus || !next) {
      return next ?? [];
    }
    const undated = next.cards.filter((card) => !card.at && answered(card));
    const found = await answeredInHistory(projectId, name, undated);
    if (found instanceof ElysiaStatus) {
      return found;
    }
    const cards = next.cards.map((card) => ({
      ...card,
      at: card.at ?? found.get(card.id) ?? null,
    }));
    return recordFiles(
      { ...next, cards, madeAt: decidedAt(cards) ?? next.madeAt },
      titlesOf(tasks)
    );
  };

  /**
   * Records written again where their picks or tasks moved (and their
   * logs): every decided page of the project's, or `only` that one; `files`
   * says what each one's write is, in one commit under `message`. Answers
   * the first page's problem that did not read, the others written.
   */
  const followRecords = async (
    projectId: string,
    only?: string,
    files: typeof datedFiles = followedFiles,
    message = "decisions: the record follows its picks and tasks"
  ): Promise<DecisionProblem | HistoryProblem | undefined> => {
    const tasks = await deps.tasks(projectId);
    if (tasks instanceof ElysiaStatus) {
      return tasks;
    }
    const artifacts = artifactsByName(projectId);
    const names = only
      ? [only]
      : await deps.folderNames(projectId, "decisions");
    if (names instanceof ElysiaStatus) {
      return names;
    }
    const read: Awaited<ReturnType<typeof files>>[] = [];
    for (const name of names.filter((each) => NAME.test(each))) {
      read.push(
        await files(projectId, name, artifacts.get(name) ?? null, tasks)
      );
    }
    // One page that does not read leaves the others' records to follow.
    const writes = read.flatMap((one) =>
      one instanceof ElysiaStatus ? [] : one
    );
    const [unread] = read.flatMap((one) =>
      one instanceof ElysiaStatus ? [one] : []
    );
    if (writes.length > 0) {
      const committed = await deps.commit(
        projectId,
        { writes, deletes: [] },
        message
      );
      if (committed) {
        return committed;
      }
      deps.changed(projectId);
    }
    return unread;
  };

  /**
   * Records followed ({@link followRecords}) in the project's record turn,
   * forked on the hub's lifetime: nothing waits on it, and a write that
   * failed is said in the journal.
   */
  const follow = (projectId: string, only?: string): void => {
    const unwritten = (why: string) =>
      console.warn(
        `[decisions] ${projectId}: a record was not written: ${why}`
      );
    deps.lifetime.fork(
      "decision records follow",
      recordTurns
        .withLock(
          projectId,
          Effect.tryPromise({
            try: () => followRecords(projectId, only),
            catch: (error) => error,
          })
        )
        .pipe(
          Effect.flatMap((unread) =>
            Effect.sync(() => {
              if (unread) {
                unwritten(unread.response.detail);
              }
            })
          ),
          Effect.catch((error) =>
            Effect.sync(() =>
              unwritten(error instanceof Error ? error.message : String(error))
            )
          )
        )
    );
  };

  /**
   * The Make tasks ask, said to its session as the record's send, or, its
   * session taking no input, a trigger on the page (triggers.ts), the
   * record written again to name the session that took it: the problem
   * that kept it from every session, or the folder's write, if anything.
   */
  const askTasks = async (
    projectId: string,
    record: StoredRecord,
    to: ReturnType<typeof heardBy>,
    ask: Extract<PersonsSend, { by: "act" }>,
    read: DecisionPageRead
  ) => {
    if ("instance" in to) {
      return untaken(
        deps.tell(to.instance, ask, record.askedSend ?? crypto.randomUUID())
      );
    }
    const routed = await deps.trigger(
      projectId,
      pageTrigger(
        read,
        record.name,
        `The person pressed Make tasks on the decision page “${read.title}”.`,
        ask.text,
        ask
      )
    );
    const refused = unrouted(routed);
    if (refused) {
      return refused;
    }
    const askedOf =
      routed.to === "owner" || routed.to === "fresh" ? routed.instanceId : null;
    return await deps.commit(
      projectId,
      {
        writes: [
          {
            path: recordPath(record.name),
            content: recordText({ ...record, askedOf }),
          },
        ],
        deletes: [],
      },
      `decisions: ${record.name} asked of Caw`
    );
  };

  /**
   * His Send of page `name`'s picks on artifact `artifactId`: the page is
   * decided, its record and log written from the picks as sent. Nothing for
   * a page with no cards, or an artifact that is not its page now.
   */
  const decide = (
    projectId: string,
    name: string,
    artifactId: string
  ): Promise<DecisionProblem | undefined> =>
    serially(projectId, async () => {
      if (artifactsByName(projectId).get(name) !== artifactId) {
        return;
      }
      const record = await recordFor(projectId, name, artifactId);
      if (record instanceof ElysiaStatus) {
        return record;
      }
      const { tasks, prior, next } = record;
      if (!next || (prior && Bun.deepEquals(next, prior))) {
        return;
      }
      const committed = await deps.commit(
        projectId,
        { writes: recordFiles(next, titlesOf(tasks)), deletes: [] },
        prior
          ? `decisions: ${name}'s picks moved`
          : `decisions: ${name} decided`
      );
      if (committed) {
        return committed;
      }
      deps.changed(projectId);
    });

  /** Page `name` drawn with `cards`, then each other page of the project's as the folder keeps it, and the names of those that do not read. */
  const withOthers = async (
    projectId: string,
    name: string,
    cards: DecisionCard[]
  ): Promise<
    | {
        pages: { cards: DecisionCard[]; name: string }[];
        unread: Set<string>;
      }
    | DecisionProblem
  > => {
    const pages: { cards: DecisionCard[]; name: string }[] = [{ name, cards }];
    const unread = new Set<string>();
    const names = await pageNames(projectId);
    if (names instanceof ElysiaStatus) {
      return names;
    }
    for (const each of names) {
      if (each.name !== name) {
        const page = await pageOf(projectId, each.name);
        if (page instanceof ElysiaStatus) {
          unread.add(each.name);
        } else {
          pages.push({ name: each.name, cards: page.cards });
        }
      }
    }
    return { pages, unread };
  };

  /** What page `name` drawn with `cards` does to the links of the project's pages ({@link Decisions.linksOf}). */
  const afterLinksOf = async (
    projectId: string,
    name: string,
    cards: DecisionCard[]
  ): Promise<AfterLinks | DecisionProblem> => {
    const others = await withOthers(projectId, name, cards);
    if (others instanceof ElysiaStatus) {
      return others;
    }
    const { pages, unread } = others;
    const ids = new Set(
      pages.flatMap((page) =>
        page.cards.map((card) => cardRef(page.name, card.id))
      )
    );
    const unlinked = cards.flatMap((card) =>
      card.after.flatMap((ref) => {
        const from = afterId(name, ref);
        return ids.has(from)
          ? []
          : [`${card.id} after ${unlinkedWhy(pages, unread, from, ref)}`];
      })
    );
    const dependents: Record<string, string[]> = {};
    for (const page of pages.slice(1)) {
      for (const card of page.cards) {
        for (const ref of card.after) {
          const from = afterId(page.name, ref);
          if (from.startsWith(`${name}#`)) {
            const id = from.slice(name.length + 1);
            dependents[id] = [
              ...(dependents[id] ?? []),
              cardRef(page.name, card.id),
            ];
          }
        }
      }
    }
    return { unlinked, dependents };
  };

  /** Page `name` decided when its picks were sent and none decided it; why it was not, when it was not. */
  const decidedIfSent = async (
    projectId: string,
    name: string,
    artifact: ArtifactRow,
    tasks: DecidedTask[]
  ): Promise<string | undefined> => {
    try {
      const one = await readOne(projectId, name, artifact, tasks);
      if (one instanceof ElysiaStatus) {
        return one.response.detail;
      }
      if (one.read.state === "sent" && one.read.picked > 0) {
        return (await decide(projectId, name, artifact.id))?.response.detail;
      }
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
    return undefined;
  };

  /** Each page read whole, the decision pages among them; what did not read, said by page. */
  const readEach = async (
    projectId: string,
    names: { artifact: ArtifactRow | null; name: string }[],
    tasks: DecidedTask[],
    folder: OpenFolder
  ) => {
    const problems: string[] = [];
    const read: { cards: DecisionCard[]; facts: DecisionPageRead }[] = [];
    const writers = writersOf(names.map(({ artifact }) => artifact));
    const pages = await eachFile(names, ({ name, artifact }) =>
      readOne(projectId, name, artifact, tasks, { folder, writers }).catch(
        (error: unknown) =>
          error instanceof Error ? error : new Error(String(error))
      )
    );
    for (const [at, one] of pages.entries()) {
      if (one instanceof ElysiaStatus || one instanceof Error) {
        problems.push(
          // The folder's refusal names the file itself.
          one instanceof ElysiaStatus
            ? one.response.detail
            : `decisions/${names[at].name}/ did not read: ${one.message}`
        );
      } else if (decisionPage(one.read, one.page)) {
        read.push({ facts: one.read, cards: one.page.cards });
      }
    }
    return { read, problems };
  };

  /** The person's note on page `name`: said to the session that hears it, as their own words with what they attached, or to Caw. */
  const noted = async (
    projectId: string,
    name: string,
    read: DecisionPageRead,
    to: ReturnType<typeof heardBy>,
    { attachments, text }: Said
  ) => {
    const files = new CarriedFiles();
    const words = files.said(text, attachments);
    const { carried } = files;
    const page = `They wrote it on the decision page “${read.title}” (decisions/${name}/).`;
    const said: PersonsSend = {
      by: "you",
      words,
      personSaid: text ? [text] : [],
      note: page,
    };
    if ("instance" in to) {
      const refused = untaken(
        deps.tell(to.instance, said, crypto.randomUUID(), carried)
      );
      if (refused) {
        return refused;
      }
      deps.changed(projectId);
      const sent: DecisionSent = { to: "session" };
      return sent;
    }
    const routed = await deps.trigger(
      projectId,
      pageTrigger(
        read,
        name,
        `The person wrote a note on the decision page “${read.title}”. ${handedToCaw(read)}`,
        words,
        said,
        carried
      )
    );
    const refused = unrouted(routed);
    if (refused) {
      return refused;
    }
    deps.changed(projectId);
    const sent: DecisionSent =
      routed.to === "owner" || routed.to === "fresh"
        ? { to: "caw", instanceId: routed.instanceId }
        : {
            to: "caw",
            ...(routed.to === "held" ? { held: routed.cause } : {}),
          };
    return sent;
  };

  /**
   * His Send of page `name`, one path whoever hears it: its session while
   * it stands, else a trigger on the page (triggers.ts), told the page is
   * its now.
   */
  const sendPage = async (
    projectId: string,
    name: string,
    read: DecisionPageRead,
    artifactId: string,
    to: ReturnType<typeof heardBy>
  ) => {
    const heard = await deps.send(
      artifactId,
      `POST /api/projects/${projectId}/decisions/${name}/send`,
      "instance" in to
        ? { session: to.instance }
        : {
            route: {
              projectId,
              what: `The person sent the decision page “${read.title}” (decisions/${name}/).`,
              text: `The person is done picking on the decision page “${read.title}” (decisions/${name}/). ${handedToCaw(read)}`,
            },
          }
    );
    if (heard instanceof ElysiaStatus) {
      return heard;
    }
    deps.changed(projectId);
    const sent: DecisionSent =
      "instance" in to
        ? { to: "session" }
        : {
            to: "caw",
            ...("by" in heard
              ? { instanceId: heard.by }
              : { held: heard.held }),
          };
    return sent;
  };

  return {
    /** The project's pages, newest first, each with the pages it links to and its questions. */
    async list(projectId: string) {
      const unknown = unknownProject(projectId);
      if (unknown) {
        return unknown;
      }
      const folder = openFolder(projectId);
      const [names, tasks] = await Promise.all([
        pageNames(projectId, folder),
        deps.tasks(projectId),
      ]);
      if (names instanceof ElysiaStatus) {
        return names;
      }
      if (tasks instanceof ElysiaStatus) {
        return tasks;
      }
      const { read, problems } = await readEach(
        projectId,
        names,
        tasks,
        folder
      );
      const links = linksAmong(
        read.map(({ facts, cards }) => ({
          name: facts.name,
          title: facts.title,
          cards,
        }))
      );
      const pages: DecisionPageSummary[] = read.map(({ facts, cards }) => {
        const { record, sentAt: _sentAt, ...summary } = facts;
        return {
          ...summary,
          after: links.get(facts.name)?.after ?? [],
          unlocks: links.get(facts.name)?.unlocks ?? [],
          questions: cards.map((card) => card.question || card.id),
          answers: answersOf(record),
        };
      });
      pages.sort((a, b) => b.updatedAt - a.updatedAt);
      const listed: DecisionsList = { pages, problems };
      return listed;
    },

    /** One page: its summary, its record (each card's tasks as filed now) and its last send. */
    async read(projectId: string, name: string) {
      const found = await find(projectId, name);
      return found instanceof ElysiaStatus ? found : found.read;
    },

    /**
     * Why nothing is at `path` in the folder, when it is a page's
     * (`decisions/<name>/…`): the page waits for its picks, its record and
     * log written by the Send that decides it, or no page has the name.
     * Undefined for any other path, and for a decided page's.
     */
    async missing(projectId: string, path: string) {
      const name = PAGE_PATH.exec(path)?.[1];
      if (name === undefined) {
        return;
      }
      const found = await find(projectId, name);
      if (found instanceof ElysiaStatus) {
        return found.response.code === "decision-page-missing"
          ? problem(404, {
              code: "folder-decision-unknown",
              detail: `${path} is not in the project folder: this project has no decision page named ${name}. find looks a page up by its words.`,
            })
          : undefined;
      }
      const { artifactId, record, title } = found.read;
      if (record || !artifactId) {
        return;
      }
      return problem(404, {
        code: "folder-decision-open",
        detail: `${path} is not written yet: ${artifactLink(artifactId, title)} is an open decision page, and its log.md and record.json are written once its picks are sent. Read the page, its options and any picks so far with artifact_read.`,
      });
    },

    /**
     * The person's send on a page: I'm done picking (no words), the page's
     * Send, which decides it (through the artifact's Send, which applies a
     * setup page's Setup too, whoever hears it); or a note (words, or files
     * alone), said to its session as the person's own words and never a Send of the page.
     * Its session hears it; an ended one's goes to Caw.
     */
    async send(
      projectId: string,
      name: string,
      note: Said,
      writes?: { keyring: WriteKeyring; sent: string }
    ) {
      const found = await find(projectId, name);
      if (found instanceof ElysiaStatus) {
        return found;
      }
      const { read } = found;
      if (!read.artifactId) {
        return problem(409, {
          code: "decision-page-no-artifact",
          detail: `${read.title} has no artifact on this hub to send on; its session can publish it again.`,
        });
      }
      // What the page open in the person's tab shows goes in first, so the
      // picks read are the ones they see (open-pages.ts).
      if (writes) {
        const refused = deps.takeWrites(
          read.artifactId,
          writes.sent,
          writes.keyring
        );
        if (refused) {
          return problem(422, {
            code: "decision-writes-refused",
            detail: refused,
          });
        }
      }
      const to = heardBy(read);
      const said = {
        text: note.text.trim(),
        attachments: eachFileOnce(note.attachments ?? []),
      };
      if (said.text || said.attachments.length > 0) {
        return await noted(projectId, name, read, to, said);
      }
      return await sendPage(projectId, name, read, read.artifactId, to);
    },

    /**
     * Make tasks, a decided page's next step: its record written from the
     * picks with the session it asks (a page sent before a Send decided it
     * is decided here), then that session (or Caw) asked to run to-tasks
     * over it. Refused once its tasks are filed or while they are made. A
     * refused ask puts the record back as it was and is refused.
     */
    async makeTasks(projectId: string, name: string) {
      const found = await find(projectId, name);
      if (found instanceof ElysiaStatus) {
        return found;
      }
      const { read } = found;
      if (read.tasks > 0) {
        return problem(409, {
          code: "decision-tasks-filed",
          detail: `${read.title} has its tasks already.`,
        });
      }
      if (read.state === "making") {
        return problem(409, {
          code: "decision-tasks-making",
          detail: `${read.title}'s tasks are being made now.`,
        });
      }
      const { artifactId } = read;
      if (!artifactId) {
        return problem(409, {
          code: "decision-page-no-artifact",
          detail: `${read.title} has no artifact on this hub, so its picks can't be read.`,
        });
      }
      const to = heardBy(read);
      const ask: Extract<PersonsSend, { by: "act" }> = {
        by: "act",
        line: noticeWords.makeTasks(read.title),
        text: `The person pressed Make tasks on the decision page “${read.title}” (decisions/${name}/): load the to-tasks skill and file them now; their press approves the breakdown. ${
          "instance" in to
            ? `artifact_read({ id: "${artifactId}" }) has their picks and notes by card id.`
            : handedToCaw(read)
        } The record is decisions/${name}/record.json (each card's id, question, what they chose and their note; ownWords: true marks a card they answered in their own words, and its note is that answer), and log.md beside it says it in words. File one or more tasks for each card they decided, by a pick or in their own words, and none for a card left open, with a note or without, and give each the field ${DECIDED_FIELD}: "${name}#<card id>" (task_create's fields), so it links back to its card.`,
      };
      // Who it asks: a session by the send the record names, or Caw.
      const asked: Pick<StoredRecord, "askedOf" | "askedSend"> =
        "instance" in to
          ? { askedOf: to.instance.id, askedSend: crypto.randomUUID() }
          : { askedOf: null };
      const unasked = await serially(projectId, async () => {
        const recorded = await recordFor(projectId, name, artifactId);
        if (recorded instanceof ElysiaStatus) {
          return recorded;
        }
        const { tasks, prior, next: now } = recorded;
        const titles = titlesOf(tasks);
        if (!now) {
          return problem(404, {
            code: "decision-page-missing",
            detail: `This project has no decision page ${name}.`,
          });
        }
        const { askedSend: _askedSendBefore, ...picks } = now;
        const record: StoredRecord = { ...picks, ...asked };
        const written = await deps.commit(
          projectId,
          { writes: recordFiles(record, titles), deletes: [] },
          `decisions: ${name}'s tasks asked for`
        );
        if (written) {
          return written;
        }
        // The record as it was, when its ask did not go: what it answered,
        // or what it threw, is the answer once the record stands again.
        const restore = () =>
          deps.commit(
            projectId,
            prior
              ? { writes: recordFiles(prior, titles), deletes: [] }
              : { writes: [], deletes: [recordPath(name), logPath(name)] },
            `decisions: ${name}'s tasks were not asked for`
          );
        let notAsked: Awaited<ReturnType<typeof askTasks>>;
        try {
          notAsked = await askTasks(projectId, record, to, ask, read);
        } catch (error) {
          // What was thrown is the answer; a record not restored is said.
          const unrestored = await restore();
          if (unrestored) {
            console.warn(
              `[decisions] ${projectId}: ${name}'s record was not restored: ${unrestored.response.detail}`
            );
          }
          throw error;
        }
        if (notAsked) {
          return (await restore()) ?? notAsked;
        }
      });
      if (unasked) {
        return unasked;
      }
      deps.changed(projectId);
      const made = await find(projectId, name);
      return made instanceof ElysiaStatus ? made : made.read;
    },

    /**
     * What page `name` drawn with `cards` does to the project's links, for
     * its writer: each of its `after`s naming no decision of the project's,
     * and each of its decisions another page comes after. The other pages
     * as the folder keeps them.
     */
    async linksOf(
      projectId: string,
      name: string,
      cards: DecisionCard[]
    ): Promise<DecisionLinks> {
      return (
        unknownProject(projectId) ??
        (await afterLinksOf(projectId, name, cards))
      );
    },

    decide,

    /**
     * Pages sent before a Send decided them, decided now: each whose picks
     * were sent and that has no record gets its record from them. Once at
     * boot.
     */
    async decideSent(projectId: string): Promise<void> {
      const tasks = await deps.tasks(projectId);
      if (tasks instanceof ElysiaStatus) {
        console.warn(
          `[decisions] ${projectId}: no page was decided: ${tasks.response.detail}`
        );
        return;
      }
      const names = await pageNames(projectId);
      if (names instanceof ElysiaStatus) {
        console.warn(
          `[decisions] ${projectId}: no page was decided: ${names.response.detail}`
        );
        return;
      }
      for (const { name, artifact } of names) {
        if (!artifact) {
          continue;
        }
        // One page that does not read or write leaves the others to go on.
        const why = await decidedIfSent(projectId, name, artifact, tasks);
        if (why !== undefined) {
          console.warn(
            `[decisions] ${projectId}: decisions/${name}/ was not decided: ${why}`
          );
        }
      }
    },

    /**
     * Every record's cards given the time of their own answer, once a
     * project, as the hub starts. From 2026-11-16 a record read back from
     * its file held its keys in its schema's order, and was compared as text
     * with one made in another, so every task's move wrote every record
     * again and dated it that moment. One that could not be read or written
     * is tried at the next start.
     */
    async datePicksOnce(projectId: string): Promise<void> {
      const step = `${DECISION_TIMES}:${projectId}`;
      if (deps.dataMigrated(step)) {
        return;
      }
      const unread = await serially(projectId, () =>
        followRecords(
          projectId,
          undefined,
          datedFiles,
          "decisions: each pick carries its own time"
        )
      );
      if (unread) {
        console.warn(
          `[decisions] ${projectId}: its records' picks were not dated: ${unread.response.detail}`
        );
        return;
      }
      deps.markDataMigrated(step);
    },

    /**
     * Every record written again from its page, once a project, as the hub
     * starts: one written before 2026-12-25 kept his answer in his own words
     * as a note on a card left open. A record whose page still holds the
     * entry comes right; one that could not be read or written is tried at
     * the next start.
     */
    async ownWordsOnce(projectId: string): Promise<void> {
      const step = `${DECISION_OWN_WORDS}:${projectId}`;
      if (deps.dataMigrated(step)) {
        return;
      }
      const unread = await serially(projectId, () =>
        followRecords(
          projectId,
          undefined,
          followedFiles,
          "decisions: an answer in his own words is a decision"
        )
      );
      if (unread) {
        console.warn(
          `[decisions] ${projectId}: its records' answers in his own words were not marked: ${unread.response.detail}`
        );
        return;
      }
      deps.markDataMigrated(step);
    },

    /** A pick or note on page `name` stood quiet: its record, when it is decided, follows it. */
    picksMoved(projectId: string, name: string): void {
      follow(projectId, name);
    },

    /** The project's tasks changed: records whose tasks moved are written again. */
    tasksChanged(projectId: string): void {
      follow(projectId);
    },
  };
};

/** The tasks of a list that name a card, as the record reads them. */
export const decidedTasks = (
  tasks: { fields: Record<string, string>; id: string; title: string }[]
): DecidedTask[] =>
  tasks.flatMap((task) => {
    const named = decidedOf(task.fields[DECIDED_FIELD]);
    return named
      ? [{ id: task.id, title: task.title, page: named.page, card: named.card }]
      : [];
  });

export type Decisions = ReturnType<typeof createDecisions>;

/** The Decisions tab's routes, under `/api/projects/:id/decisions`. */
export const decisionRoutes = (
  decisions: Decisions,
  /** The page keys that the writes of the browser that asks are sealed on (hub-auth.ts). */
  keyringOf: (request: Request) => WriteKeyring
) =>
  new Elysia()
    .get("/api/projects/:id/decisions", ({ params }) =>
      decisions.list(params.id)
    )
    .get("/api/projects/:id/decisions/:name", ({ params }) =>
      decisions.read(params.id, params.name)
    )
    .post(
      "/api/projects/:id/decisions/:name/send",
      {
        body: t.Object({
          text: t.Optional(t.String()),
          /** What the note carries, each uploaded first (`POST /api/files`). */
          attachments: t.Optional(t.Array(commentAttachment)),
          writes: t.Optional(
            t.String({
              maxLength: SEND_WRITES_MAX,
              description:
                "What the page open in the person's tab shows that the hub isn't known to hold: one base64 Yjs update, applied before the picks are read.",
            })
          ),
        }),
      },
      ({ params, body, request }) =>
        decisions.send(
          params.id,
          params.name,
          { text: body.text ?? "", attachments: body.attachments ?? [] },
          body.writes === undefined
            ? undefined
            : { sent: body.writes, keyring: keyringOf(request) }
        )
    )
    .post("/api/projects/:id/decisions/:name/tasks", ({ params }) =>
      decisions.makeTasks(params.id, params.name)
    );
