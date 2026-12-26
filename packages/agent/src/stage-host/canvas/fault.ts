/**
 * What stands where a design would when it can't be drawn: a story that
 * threw, or a states file that didn't load. The house's empty state
 * (preview empty-page.ts), as the pane's own failures and a preview's down
 * page draw it: the figure, what couldn't be drawn, how its agent stands to
 * it, Try again, and the error's own words under Show details.
 *
 * On a page a person uses, the error goes to the design's agent through the
 * overlay (core page-faults.ts), which answers what the agent has been told
 * and says it again as that moves: the line under the title follows it.
 */

import {
  type BuiltHere,
  DESIGN_FAULT_EVENT,
  DESIGN_FAULTS_TOLD_EVENT,
  type DesignFault,
  type DesignFaultsTold,
  heardAs,
} from "@cawco/core/page-faults";
import type { PageError } from "@cawco/core/stage";
import { graphWords } from "@cawco/core/words/graph";
import {
  EMPTY_SLOT,
  emptyMarkup,
  failedWays,
  figureBox,
} from "@cawco/preview/empty-page";

export interface CardFault {
  /** Try again's press. */
  again: () => void;
  /** Vite's code frame, where it sent one. */
  code: string | null;
  error: PageError;
  /** Its figure (preview figures.ts). */
  figure: string;
  /** The states file it is of, which its agent is told where the error names no place. */
  file: string;
  title: string;
  /** Who its agent hears it from: this page, of the build it draws; its `live` stage, which this page tells (runtime.ts `tellStage`); null on the agent's own render, which it reads. */
  told: BuiltHere | "live" | null;
}

/** How the agent stands to an error saying `message`, in words: it has read it, reads it next, or only once a turn of its starts; else that it wasn't sent, and why. */
const agentLine = (
  { heard, unread = [], untaken }: DesignFaultsTold,
  message: string
): string => {
  const { ended, idle, next, owed, refused, told } = graphWords.agent;
  const sent = heard.filter((key) => heardAs(key, message));
  if (sent.length > 0) {
    const inside = unread.filter(({ keys }) =>
      keys.some((key) => sent.includes(key))
    );
    if (sent.some((key) => !inside.some(({ keys }) => keys.includes(key)))) {
      return told;
    }
    return inside.every(({ waits }) => waits) ? idle : next;
  }
  if (untaken) {
    return untaken.ended ? ended : refused(untaken.why);
  }
  return owed;
};

/** The error as it was said, and where it was thrown. */
const saidOf = ({ column, file, line, message }: PageError): string =>
  file ? `${message}\n${file}:${line ?? 1}:${column ?? 1}` : message;

/** `card`'s line kept to what the agent has been told, for as long as the card stands. */
function followTold(card: HTMLElement, message: string): void {
  const line = card.querySelector("p");
  const heard = (event: Event) => {
    const { detail } = event as CustomEvent<DesignFaultsTold>;
    line?.replaceChildren(agentLine(detail, message));
  };
  addEventListener(DESIGN_FAULTS_TOLD_EVENT, heard);
  letGo.set(card, () => removeEventListener(DESIGN_FAULTS_TOLD_EVENT, heard));
}
const letGo = new WeakMap<HTMLElement, () => void>();

/** `card` taken off the page. */
export function removeCard(card: HTMLElement): void {
  letGo.get(card)?.();
  card.remove();
}

/** The card for `fault`, its error on its way to the design's agent. */
export function faultCard(fault: CardFault): HTMLElement {
  const { again, code, error, figure, file, title, told } = fault;
  const card = document.createElement("div");
  card.dataset.slot = EMPTY_SLOT;
  card.className = "cawco-ui";
  card.setAttribute("role", "alert");
  card.innerHTML = emptyMarkup({
    // An empty line stands for none until the overlay says how its agent stands.
    line: "",
    picture: figureBox(figure),
    title,
    ways: failedWays({ code, text: saidOf(error) }),
  });
  card.querySelector("[data-again]")?.addEventListener("click", again);
  if (told) {
    followTold(card, error.message);
    dispatchEvent(
      new CustomEvent<DesignFault>(DESIGN_FAULT_EVENT, {
        detail: {
          built: told === "live" ? null : told,
          fault: {
            ...error,
            file: error.file ?? file,
            kind: "error",
            source: null,
          },
        },
      })
    );
  }
  return card;
}
