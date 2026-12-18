/**
 * The questions agents ask on the elements of the page this pane shows
 * (tsk-699, `artifact_ask`, core element-asks.ts): each open question the
 * hub holds on this artifact, walked one at a time on the live page. The
 * page's overlay finds each element and says where it stands (`at`); the
 * pane holds a stand-in on that box over the frame, which the lit ring and
 * the float stand on by CSS anchor positioning (question/QuestionsOnPage).
 * An option he moves to is worn by the real element, and its picture is
 * the element wearing it, drawn by the page at its real size.
 *
 * His press on Pick is his answer: once every question of one ask has his
 * pick, the ask is answered as any of his answers is (`permission.answer`,
 * the person's alone on the hub), and its session hears it. The questions
 * he picked stay in the walk until every question in it is picked and
 * answered, so its count and its motion run whole.
 */
import {
  ASK_MESSAGES,
  type AskedBox,
  type AskedPicture,
  askedOn,
  type ElementAsk,
  type ViewBox,
} from "@cawco/core/element-asks";
import type { UserQuestion } from "@cawco/core/session-messages";
import { elementAskWords } from "@cawco/core/words/element-asks";
import type { Snippet } from "svelte";
import { putAway } from "../question/put-away.svelte";
import {
  type Question,
  type QuestionPage,
  QuestionWalk,
} from "../question/questions.svelte";
import type { PaneFleet, PaneQuestion } from "./pane-fleet";

/** One question of an open ask on this artifact. */
interface Asked {
  /** Its ask and the session that asked it. */
  ask: PaneQuestion;
  /** `<ask>#<n>`: its element's key, on the page and in the walk. */
  key: string;
  on: ElementAsk;
  question: UserQuestion;
}

export interface PaneQuestionsDeps {
  /** The artifact the pane shows, by id; null while it shows none. */
  artifactId: () => string | null;
  /** The fleet the pane reads (pane-fleet.ts): the questions open on an artifact, and how one is answered. */
  fleet: PaneFleet;
  /** The pane's own id: the stand-ins' names are its. */
  paneId: string;
  /** What the pane says to its page (preview-frame `post`). */
  post: (message: object) => void;
}

const questionsOf = (ask: PaneQuestion): UserQuestion[] => {
  const { questions } = ask.input;
  return Array.isArray(questions) ? (questions as UserQuestion[]) : [];
};

export class PaneQuestions {
  readonly #deps: PaneQuestionsDeps;

  /** Where each element stands in the page's viewport, by key; null where the page has none. */
  boxes = $state<Record<string, AskedBox | null>>({});
  /** Each option's picture of an element, by key, in the options' order. */
  pictures = $state<Record<string, (AskedPicture | null)[]>>({});
  /** The questions walked, in order: open ones, and those he picked whose ask still waits on the rest. */
  kept = $state<Asked[]>([]);
  /** His picks of each ask's questions, by question, until every one of its questions has one. */
  readonly #answers = new Map<string, Record<string, string>>();
  /** The keys the page was last told to follow. */
  #told = "";

  readonly walk: QuestionWalk;

  constructor(deps: PaneQuestionsDeps) {
    this.#deps = deps;
    this.walk = new QuestionWalk(this.#page);
  }

  /** The open questions the hub holds on this artifact, in the order they were asked. */
  readonly asked = $derived.by((): Asked[] => {
    const artifact = this.#deps.artifactId();
    if (!artifact || putAway.has(artifact)) {
      return [];
    }
    return this.#deps.fleet
      .questions(artifact)
      .flatMap((ask) => {
        const on = askedOn(ask.input.on);
        if (on?.artifact !== artifact) {
          return [];
        }
        return questionsOf(ask).flatMap((question, at) => {
          const element = on.asks[at];
          return element
            ? [
                {
                  ask,
                  key: `${ask.requestId}#${at}`,
                  on: element,
                  question,
                },
              ]
            : [];
        });
      })
      .toSorted((a, b) => (a.ask.raisedAt ?? 0) - (b.ask.raisedAt ?? 0));
  });

  /** The keys whose element the page has no longer, as one string: what a question's gone line reads. */
  readonly #goneKeys = $derived(
    Object.entries(this.boxes)
      .filter(([, box]) => box === null || box.gone === true)
      .map(([key]) => key)
      .join(" ")
  );

  /** The artifact the pane shows, by id; null while it shows none. */
  get artifactId(): string | null {
    return this.#deps.artifactId();
  }

  /** The pane's id, which names its stand-ins. */
  get paneId(): string {
    return this.#deps.paneId;
  }

  /** The selector of the stand-in on a question's element's own block, which its float stands beside. */
  blockStandIn = (key: string): string =>
    `[data-ask-block="${this.#deps.paneId}:${key}"]`;

  /** The selector of a question's stand-in over the frame. */
  standIn = (key: string): string =>
    `[data-ask-stand="${this.#deps.paneId}:${key}"]`;

  /** The walk's questions as the float reads them, `picture` drawing an option's picture. */
  questions(picture: Snippet<[value: string]>): Question[] {
    const gone = new Set(this.#goneKeys.split(" "));
    return this.kept.map((one): Question => {
      const lost = one.on.element !== undefined && gone.has(one.key);
      const shown = one.on.sets !== undefined && !lost;
      return {
        about: one.key,
        anchor: this.standIn(one.key),
        block: () =>
          this.boxes[one.key]?.block ? this.blockStandIn(one.key) : null,
        question: one.question.question,
        shape: shown ? "pictures" : "words",
        choices: one.question.options.map((option, at) => ({
          value: String(at),
          name: option.label,
          ...(option.description ? { line: option.description } : {}),
          ...(option.recommended ? { recommended: true } : {}),
        })),
        ...(shown ? { picture } : {}),
        ...(lost ? { gone: elementAskWords.gone(one.question.header) } : {}),
        ...(one.on.element ? {} : { whole: true }),
      };
    });
  }

  /**
   * The walk follows the open questions: a new one joins its end, one
   * withdrawn leaves it, one he picked stays until every one in it is
   * picked and its ask answered, when the walk ends. The page is told
   * which elements to follow when that changes.
   */
  sync(asked: readonly Asked[]) {
    const open = new Set(asked.map((one) => one.key));
    const { picked } = this.walk;
    let kept = this.kept.filter(
      (one) => open.has(one.key) || picked[one.key] !== undefined
    );
    for (const one of asked) {
      if (!kept.some((held) => held.key === one.key)) {
        kept.push(one);
      }
    }
    if (kept.every((one) => !open.has(one.key))) {
      kept = [];
      this.walk.picked = {};
    }
    this.kept = kept;
    const told = kept.map((one) => one.key).join(" ");
    if (told !== this.#told) {
      this.#told = told;
      this.tell();
    }
  }

  /** The page told which elements to follow: on every change of the walk, and on each page loaded. */
  tell() {
    this.#deps.post({
      type: ASK_MESSAGES.track,
      asks: this.kept.map((one) => ({
        key: one.key,
        ...(one.on.element ? { element: one.on.element } : {}),
        ...(one.on.near ? { near: one.on.near } : {}),
      })),
    });
    // A page loaded again wears nothing: the open question's element wears its option again.
    const { open } = this.walk;
    if (open && this.walk.answer === undefined) {
      this.#wear(open.about, this.walk.worn[open.about] ?? "0");
    }
  }

  /** A page loaded: nothing of the last one stands, its elements are found again and its pictures drawn again. */
  loaded() {
    this.boxes = {};
    this.pictures = {};
    this.tell();
  }

  /** The page said where its elements stand (`at`). */
  heardAt(message: Record<string, unknown>) {
    const { at } = message;
    if (at === null || typeof at !== "object") {
      return;
    }
    const keys = new Set(this.kept.map((one) => one.key));
    const boxes: Record<string, AskedBox | null> = {};
    for (const [key, box] of Object.entries(at)) {
      if (keys.has(key)) {
        boxes[key] = boxOf(box);
      }
    }
    this.boxes = boxes;
  }

  /** The page drew an element's pictures (`pictures`). */
  heardPictures(message: Record<string, unknown>) {
    const { key, pictures } = message;
    if (typeof key !== "string" || !Array.isArray(pictures)) {
      return;
    }
    this.pictures[key] = pictures.map(pictureOf);
  }

  /** The open question's pictures asked of the page, once. */
  askPictures(key: string) {
    const one = this.kept.find((held) => held.key === key);
    if (!one?.on.sets || this.pictures[key]) {
      return;
    }
    this.pictures[key] = [];
    this.#deps.post({ type: ASK_MESSAGES.picture, key, sets: one.on.sets });
  }

  #wear(key: string, value: string) {
    const set = this.kept.find((one) => one.key === key)?.on.sets?.[
      Number(value)
    ];
    if (set) {
      this.#deps.post({ type: ASK_MESSAGES.wear, key, set });
    }
  }

  readonly #page: QuestionPage = {
    away: () => {
      const artifact = this.#deps.artifactId();
      if (artifact) {
        putAway.add(artifact);
      }
    },
    wear: (question, value) => this.#wear(question.about, value),
    show: (question) =>
      this.#deps.post({ type: ASK_MESSAGES.scroll, key: question.about }),
    scrollBy: (question, by) =>
      this.#deps.post({ type: ASK_MESSAGES.scroll, key: question.about, by }),
    picked: (question, value) => {
      const one = this.kept.find((held) => held.key === question.about);
      if (!one) {
        return;
      }
      const { requestId } = one.ask;
      const label = one.question.options[Number(value)]?.label ?? value;
      const answers = {
        ...this.#answers.get(requestId),
        [one.question.question]: label,
      };
      this.#answers.set(requestId, answers);
      const all = questionsOf(one.ask);
      if (all.some((asked) => answers[asked.question] === undefined)) {
        return;
      }
      this.#answers.delete(requestId);
      this.#deps.fleet.answerQuestion(one.ask, answers);
    },
  };
}

const finite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

/** A box as the page says it, or null: the page is not trusted (wire.ts). */
function boxOf(value: unknown): AskedBox | null {
  if (value === null || typeof value !== "object") {
    return null;
  }
  const { radius, block, gone } = value as Record<string, unknown>;
  const box = viewBoxOf(value);
  if (!box) {
    return null;
  }
  const own = viewBoxOf(block);
  return {
    ...box,
    radius: typeof radius === "string" ? radius : "0px",
    ...(own ? { block: own } : {}),
    ...(gone === true ? { gone: true } : {}),
  };
}

/** A box as the page says it, or null. */
function viewBoxOf(value: unknown): ViewBox | null {
  if (value === null || typeof value !== "object") {
    return null;
  }
  const { x, y, w, h } = value as Record<string, unknown>;
  return finite(x) && finite(y) && finite(w) && finite(h)
    ? { x, y, w, h }
    : null;
}

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/u;

/** A picture as the page says it, or null. */
function pictureOf(value: unknown): AskedPicture | null {
  if (value === null || typeof value !== "object") {
    return null;
  }
  const { png, w, h } = value as Record<string, unknown>;
  return typeof png === "string" && BASE64.test(png) && finite(w) && finite(h)
    ? { png, w, h }
    : null;
}
