/**
 * What stands under a rail row, inside its slot (`row-slot`): a fault, a
 * note, a question, a project's end. While any of it stands, the row and the
 * next one don't touch, and their fills never join (`data-row-noted`,
 * variants.css `row-over-lit`, `row-under-lit`).
 *
 * The slot says so as an attribute, since the row after it can ask that of
 * its sibling, where a `:has()` there would leave its rule's subject
 * (scripts/has-subject-check.ts). It is read off the box these stand in as
 * they come and go, a fold on its way out still standing: one observer for
 * every row, which hears nothing while no row has any.
 *
 *   <div class="contents" {@attach notesRow}>…</div>
 */
import type { Attachment } from "svelte/attachments";

const mark = (box: Element): void => {
  box
    .closest(".row-slot")
    ?.toggleAttribute("data-row-noted", box.firstElementChild !== null);
};

let boxes: MutationObserver | undefined;

export const notesRow: Attachment = (box) => {
  boxes ??= new MutationObserver((changes) => {
    for (const change of changes) {
      if (change.target instanceof Element) {
        mark(change.target);
      }
    }
  });
  mark(box);
  boxes.observe(box, { childList: true });
};
