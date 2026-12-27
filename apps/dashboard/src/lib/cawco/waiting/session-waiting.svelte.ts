/**
 * What one session waits on the person for ({@link SessionQuestions}), and
 * the list of it on its pane's tray row ({@link SessionWaiting}; WaitingChip,
 * WaitingCard): what its delegation tree asked him, read
 * from the hub (`GET /api/instances/:id/questions`, core
 * session-questions.ts), after the asks its tree's turns are parked on,
 * which the pane already holds (SessionPane `parked`, its connect asks).
 *
 * The hub's list is read while the pane is on screen, and again whenever it
 * may have moved (stores/needs.svelte.ts `questionsMoved`: an answer, a new ask, a
 * session ending, a take or a withdrawal). A read that fails keeps the last
 * list and says why, with its way to try again.
 *
 * A row's press opens what asks it where it asks: an artifact in this
 * session's panel at its card, its pin or its top (a delegate's too: the
 * panel opens what its tree made), the list staying open beside it (DESIGN.md,
 * The Open Page Rule); a parked ask where it is answered, the list put away
 * so the ask stands clear.
 */

import type { ChangingQuestion } from "@cawco/core/changing";
import { detach } from "@cawco/core/detach";
import { LET_GO } from "@cawco/core/let-go";
import type { SessionQuestion } from "@cawco/core/session-questions";
import { hub } from "#lib/platform/hub.js";
import { failureClause, hubData } from "#lib/platform/hub-read.js";
import { artifactOpenKey, openArtifactIn } from "../reference-open.svelte";
import { refusals } from "../refusals.svelte";
import { raiseKey } from "../stores/changing.svelte";
import { needsStore } from "../stores/needs.svelte";
import {
  inOrder,
  isAsk,
  type WaitingAsk,
  type WaitingRow,
  waitingRows,
} from "./rows";

interface SessionQuestionsInput {
  /** The asks its tree's turns are parked on, as rows read them. */
  asks: () => WaitingAsk[];
  /** The questions its tree asked whose subject is being worked on (stores/changing.svelte.ts). */
  changing?: () => readonly ChangingQuestion[];
  /** The session whose tree asks. */
  instanceId: () => string;
  /** It is on screen and the hub holds the session's row: only then is the hub's list read. */
  onScreen: () => boolean;
  /** The ids of what the composer parks, in the order its cards are walked: the rows stand in it too. */
  order?: () => readonly string[];
  /** The hub's list as the page's server load read it (waiting/served-waits.ts): the first read's, until the page's own lands. */
  served?: SessionQuestion[];
}

export class SessionQuestions {
  /** The hub's last list; null before the first read lands. */
  questions = $state<SessionQuestion[] | null>(null);
  /** Why the last read failed, in a clause; null once one went. */
  failure = $state<string | null>(null);
  readonly rows = $derived.by((): WaitingRow[] =>
    inOrder(
      waitingRows(
        this.questions ?? [],
        this.#input.asks(),
        this.#input.changing?.(),
        this.#input.instanceId()
      ),
      this.#input.order?.() ?? []
    )
  );
  readonly #input: SessionQuestionsInput;
  #reading: AbortController | null = null;

  /** Reads the session's list while the component that made it stands. */
  constructor(input: SessionQuestionsInput) {
    this.#input = input;
    this.questions = input.served ?? null;
    $effect(() => {
      if (!input.onScreen()) {
        return;
      }
      needsStore.questionsMoved();
      this.#read(input.instanceId());
      return () => this.#reading?.abort(LET_GO);
    });
  }

  /** Reads again now (a failure's Try again). */
  again = (): void => {
    this.#read(this.#input.instanceId());
  };

  #read(id: string): void {
    this.#reading?.abort(LET_GO);
    const reading = new AbortController();
    this.#reading = reading;
    hubData(
      hub.api.instances({ id }).questions.get({
        fetch: { signal: reading.signal },
      })
    )
      .then((read) => {
        this.questions = read.questions;
        this.failure = null;
      })
      .catch((error: unknown) => {
        if (!reading.signal.aborted) {
          this.failure = failureClause(error);
        }
      });
  }
}

export interface SessionWaitingInput extends SessionQuestionsInput {
  /** A parked ask's row pressed: the ask comes into view where it is answered. */
  showAsk: (row: WaitingRow & { requestId: string }) => void;
  /** A question's row pressed: whether the composer parks it and brought it up (core parked.ts), so it opens nowhere else. */
  showParked?: (row: WaitingRow) => boolean;
  /** The row of one being worked on pressed: it comes up on the composer, or where it is answered; the list stands until it has. */
  showWorkedOn: (one: ChangingQuestion) => void;
}

export class SessionWaiting extends SessionQuestions {
  /** The list stands open over the tray row. */
  shown = $state(false);
  readonly #input: SessionWaitingInput;

  constructor(input: SessionWaitingInput) {
    super(input);
    this.#input = input;
    // Nothing left to list takes the open list with it.
    $effect(() => {
      if (this.rows.length === 0) {
        this.shown = false;
      }
    });
  }

  /** Row `row` pressed: whether what asks it came up where the conversation answers it, so what the row stands on makes way. */
  open = (row: WaitingRow): boolean => {
    if (row.workedOn) {
      this.#input.showWorkedOn(row.workedOn);
      return false;
    }
    if (isAsk(row)) {
      this.shown = false;
      this.#input.showAsk(row);
      return true;
    }
    if (this.#input.showParked?.(row)) {
      this.shown = false;
      return true;
    }
    detach(
      openArtifactIn(this.#input.instanceId(), row.artifact.id, row.stop),
      "openArtifactIn"
    );
    return false;
  };

  /** Why row `row`'s last open did not go (the Needs-you row's own record of it). */
  faultOf = (row: WaitingRow): string | null => {
    if (isAsk(row)) {
      return row.workedOn ? refusals.reason(raiseKey(row.requestId)) : null;
    }
    return refusals.reason(artifactOpenKey(row.artifact.id));
  };
}
