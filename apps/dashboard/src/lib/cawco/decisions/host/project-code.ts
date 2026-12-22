/**
 * The project's code on a decision page, whose components stand in the
 * page's own document beside the cards (StoryInPage.svelte): what of it is
 * the page's to keep. A key pressed in it is its own, never a card's; its
 * links and forms lead nowhere, for the page is the decision (the overlay
 * holds every other way it could leave, preview overlay/boot.ts
 * `holdPlace`); a component that locks its own page while it is open neither
 * hides the cards nor turns them off, and names the tab nothing; and until
 * the person's hand is on it, it takes no focus as it comes.
 */
import { pageElementOf } from "@cawco/core/house-edge";
import { CARDS_HOST, OVERLAY_TOP } from "@cawco/core/house-root";

const cards = () => document.getElementById(CARDS_HOST)?.shadowRoot ?? null;

/** Whether `el`, of the page's own document, is the project's: any but the root and the body, where a key with no focus lands, the cards' host, and the overlay's own. */
const projects = (el: Element | null): boolean =>
  el !== null &&
  el !== document.body &&
  el !== document.documentElement &&
  el.id !== CARDS_HOST &&
  !el.closest(OVERLAY_TOP);

/** Whether `event` began in the project's code; never on a page with no cards of its own (the composer). */
export const fromProject = (event: Event): boolean =>
  cards() !== null && projects(pageElementOf(event));

/** Whether the person's last press was in the project's code, or a Tab may be on its way into it. */
let inHand = false;

/** What a modal component sets on the rest of the page while it is open, the cards among it. */
const HIDES = ["inert", "aria-hidden"];

/** The cards, and what holds them, stay on whatever a component turns off round itself: the page is the person's while it is open. */
function keepShown(): void {
  const holders = [
    document.documentElement,
    document.body,
    document.getElementById(CARDS_HOST),
  ].filter((one) => one !== null);
  const watch = new MutationObserver((changes) => {
    for (const { attributeName, target } of changes) {
      if (attributeName && target instanceof Element) {
        target.removeAttribute(attributeName);
      }
    }
  });
  for (const one of holders) {
    watch.observe(one, { attributeFilter: HIDES });
  }
}

/** The tab keeps the decision's name, whatever a component that names its own page writes. */
function keepTitle(): void {
  const { title } = document;
  new MutationObserver(() => {
    if (document.title !== title) {
      document.title = title;
    }
  }).observe(document.head, {
    characterData: true,
    childList: true,
    subtree: true,
  });
}

let kept = false;
/** The page kept as said above, from its first component on. */
export function keepPage(): void {
  if (kept) {
    return;
  }
  kept = true;
  keepShown();
  keepTitle();
  for (const type of ["pointerdown", "keydown"] as const) {
    addEventListener(
      type,
      (event) => {
        if (event.isTrusted) {
          inHand =
            fromProject(event) ||
            (event instanceof KeyboardEvent && event.key === "Tab");
        }
      },
      { capture: true, passive: true }
    );
  }
  // Last to hear them, so a component that answers its own link does.
  addEventListener("click", (event) => {
    const [at] = event.composedPath();
    if (fromProject(event) && at instanceof Element && at.closest("a[href]")) {
      event.preventDefault();
    }
  });
  addEventListener("submit", (event) => {
    if (
      fromProject(event) &&
      event.target instanceof HTMLFormElement &&
      event.target.method !== "dialog"
    ) {
      event.preventDefault();
    }
  });
}

/** How long a component that has just come to stand may still ask for the focus by itself (a timeout, a frame later), ms. */
const SETTLES_MS = 1000;

/**
 * The option `el`, just come to stand, takes no focus by itself: as it
 * mounted it was inert, and what it asks for in the moment after is given
 * back, the page where it stood. From then on the focus is whoever's moves
 * it, a screen reader's too, which no press or key tells.
 */
export function holdFocus(el: HTMLElement): void {
  /** Where each of the cards' boxes round it stands. A focus scrolls them before it is told, and a scroll is told a frame after it. */
  const tops = new Map<Element, number>();
  for (let at = el.assignedSlot?.parentElement; at; at = at.parentElement) {
    tops.set(at, at.scrollTop);
  }
  const scrolled = ({ target }: Event) => {
    if (target instanceof Element && tops.has(target)) {
      tops.set(target, target.scrollTop);
    }
  };
  const giveBack = ({ target }: FocusEvent) => {
    if (inHand || !(target instanceof HTMLElement)) {
      return;
    }
    target.blur();
    for (const [box, top] of tops) {
      box.scrollTop = top;
    }
  };
  const page = cards();
  page?.addEventListener("scroll", scrolled, true);
  el.addEventListener("focusin", giveBack);
  setTimeout(() => {
    page?.removeEventListener("scroll", scrolled, true);
    el.removeEventListener("focusin", giveBack);
  }, SETTLES_MS);
}
