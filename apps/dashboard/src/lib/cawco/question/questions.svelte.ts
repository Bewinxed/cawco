/**
 * The questions an agent puts to him about elements of the screen it is
 * building (tsk-699, `artifact_ask`), asked on a preview of that screen:
 * the walk of questions waiting, the one open now, what each asked element
 * wears while he compares, and what he picked with his own press. The
 * float (QuestionFloat) reads the open question and writes his choice; the
 * page it asks about is reached through its {@link QuestionPage}: the
 * project's page in the preview's frame (preview/pane-questions), or a
 * story's page drawn beside the float (question-preview-live).
 */
import type { Snippet } from "svelte";

/**
 * How a question's options are laid out, from what they are; he is never
 * handed the arrangement to choose. `pictures`: each option shows the
 * element as it would make it, side by side in the float (switched in
 * place where no picture can show the element at its real size).
 * `inPlace`: the element is judged where it stands, so the options switch
 * the real element on the page. `words`: the options have nothing to show.
 */
type Shape = "pictures" | "inPlace" | "words";

/** One answer the question offers. */
interface Choice {
  /** What picking it does, where its name can't carry it. */
  line?: string;
  name: string;
  /** Its asker recommends it (its `recommended` flag): the kit's Recommended badge follows its name. */
  recommended?: boolean;
  value: string;
}

export interface Question {
  /** The element it is about, by its key: what it wears is kept under it. */
  about: string;
  /** What the float and the lit ring stand on, as a selector in this document: the element, its stand-in, or, gone or about the whole layout, the place it asks at. */
  anchor: string;
  /** The element's own block (core element-asks.ts `ownBlock`), which the float stands beside, its arrow on the element; none where the element stands alone. Read as the question is drawn. */
  block?: () => Element | string | null;
  choices: readonly Choice[];
  /** What it was about, said once its element is no longer on the page. */
  gone?: string;
  /** What he can't see on the screen and needs to answer it (a scope, what follows the pick); none where the screen shows it all. */
  line?: string;
  /** An option as it would make the element (`pictures`), drawn in its well. */
  picture?: Snippet<[value: string]>;
  question: string;
  shape: Shape;
  /** About the whole layout: no element of it is lit. */
  whole?: boolean;
}

/** What the float reaches of the page it asks about. */
export interface QuestionPage {
  /** His Answer later: the walk is put away, its questions waiting unanswered. */
  away: () => void;
  /** His press on Pick: `value` is his answer to `question`. */
  picked: (question: Question, value: string) => void;
  /** The page under a docked sheet scrolled by `by` px, so the lit element stands in the clear room above it. */
  scrollBy: (question: Question, by: number, smooth: boolean) => void;
  /** The open question's element brought into view a third of the way down, at once. */
  show: (question: Question) => void;
  /** He moved to an option: the element wears it now. */
  wear: (question: Question, value: string) => void;
}

/** The questions waiting on one page, walked one at a time. */
export class QuestionWalk {
  /** The questions waiting, in the order he is walked through them. */
  walk = $state<readonly Question[]>([]);
  /** The open one's place in the walk. */
  at = $state(0);
  /** What each asked element wears now, by its key. */
  worn = $state<Record<string, string>>({});
  /** What he picked with his own press, by the question's element key. */
  picked = $state<Record<string, string>>({});
  /** The question stands in the bottom sheet, the page too narrow for its float (QuestionFloat). */
  docked = $state(false);

  readonly page: QuestionPage;

  constructor(page: QuestionPage) {
    this.page = page;
  }

  /** The question open now. */
  get open(): Question | undefined {
    return this.walk[this.at];
  }

  /** What he picked for the open question; undefined while it is asked. */
  get answer(): string | undefined {
    const { open } = this;
    return open ? this.picked[open.about] : undefined;
  }

  /**
   * Opens a walk afresh, its first `answers` already picked. Each element
   * wears what he picked, else what `trying` says he is trying now, else
   * what it wears today (its question's first option).
   */
  begin(
    walk: readonly Question[],
    answers: readonly string[] = [],
    trying: Readonly<Record<string, string>> = {}
  ) {
    this.walk = walk;
    this.at = Math.min(answers.length, walk.length - 1);
    this.picked = Object.fromEntries(
      answers.flatMap((value, at) => {
        const about = walk[at]?.about;
        return about === undefined ? [] : [[about, value]];
      })
    );
    this.worn = Object.fromEntries(
      walk.map((one, at) => [
        one.about,
        answers[at] ?? trying[one.about] ?? one.choices[0]?.value ?? "",
      ])
    );
  }

  /**
   * The questions waiting change (a new one asked, one withdrawn): those
   * still waiting keep their place, what he picked and what they wear, and
   * the open one stays open while it waits; else the first he hasn't
   * picked opens.
   */
  update(walk: readonly Question[]) {
    const open = this.open?.about;
    this.walk = walk;
    const still = walk.findIndex((one) => one.about === open);
    const unpicked = walk.findIndex(
      (one) => this.picked[one.about] === undefined
    );
    this.at = Math.max(0, still >= 0 ? still : unpicked);
    this.worn = Object.fromEntries(
      walk.map((one) => [
        one.about,
        this.worn[one.about] ?? one.choices[0]?.value ?? "",
      ])
    );
  }

  /** What element `key` wears now, or `today` where no question is about it. */
  wornBy(key: string, today: string): string {
    return this.worn[key] ?? today;
  }

  /** He moved to an option: the element wears it, while the question is open. */
  choose(value: string) {
    const { open } = this;
    if (open && this.picked[open.about] === undefined) {
      this.worn[open.about] = value;
      this.page.wear(open, value);
    }
  }

  /**
   * His press on Pick: the option the element wears is his answer, and the
   * next question waiting opens on its own element, the lit ring and the
   * float gliding there from where they stood (QuestionFloat), or, docked,
   * the sheet's words changing in place as the page scrolls the element up.
   */
  pick() {
    const { open } = this;
    if (!open || this.picked[open.about] !== undefined) {
      return;
    }
    const value = this.worn[open.about] ?? "";
    this.picked[open.about] = value;
    this.page.picked(open, value);
    if (this.at < this.walk.length - 1) {
      this.at += 1;
    }
  }
}
