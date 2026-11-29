---
name: knowledge-verification
description: Prove a knowledge deliverable before handing it in — a workbook, memo, document, deck, PDF or page that states figures or facts. Use before finishing one, and when asked to check, tie out or review one.
---

# Knowledge verification

A knowledge deliverable is **proven** when a reader can trace every figure to its source, every total ties, and the report opens with whatever does not. Work through the steps in order; each ends on its done line.

## Steps

1. **Cite every outside figure.** Each number, date, quote or fact taken from outside the deliverable carries its source: the file and page, the `Sheet!Cell`, the slide number, or the URL. Put the citation where the reader meets the figure: a footnote in a document, a sources column or sheet in a workbook, the speaker notes or a footer on a slide. Done when every outside figure has a citation that names a place someone else could open.

2. **Tie out with code.** Write a script that recomputes the deliverable's arithmetic from its inputs and prints each check with both sides and the gap: totals against their parts, subtotals, percentages, period roll-forwards, a balance sheet that balances, and every figure that appears twice (the memo's number against the model's cell, the deck's chart against its table). Run Office files through `cawco office python`; anything else through any interpreter. Done when the script ran and every check printed pass, or its failure is an exception for step 5.

3. **Verify each Office file.** Load the `office-files` skill and follow its steps for every `.xlsx`, `.xlsm`, `.docx` and `.pptx` you made or changed:
   - Diff it against the version you started from with its package's own diff (`diff_cells` or `diff_workbooks`, `diff_decks`, `docx.package.text_diff`), and account for every change the diff shows.
   - Run `cawco office calculate <file>` after the last save of each workbook. Exit 3, or a cell it names as not computed, is a stale value: an exception for step 5.

   Done when every file's diff holds only intended changes and every workbook calculated.

4. **Check the typography.** Load the `practicaltypography` skill and audit each deliverable against its medium, from the strongest evidence you have (the rendered page over the declared style):
   - Word memo or report: `media.md` `[MEDIA-001]` with `layout.md` (10–12 pt body, 120–145% leading, margins set by the measure, headings kept with next, widow and orphan control).
   - PowerPoint deck: `[MEDIA-002]` (base size calibrated at 12–15 lines, short left-aligned blocks, generous space, no auto-shrink).
   - Excel or any table of numbers: `[MEDIA-005]` (tabular figures, decimal places aligned, adequate padding, restrained rules).
   - Exported PDF: `[MEDIA-006]`. Look at the rendered pages themselves: text selectable and searchable, fonts embedded, nothing clipped, reflowed, widowed or orphaned. A successful export command proves none of this.
   - Prose in any medium: `composition.md` (true apostrophes and quotes, en dashes for ranges, em dashes, the ellipsis character), leaving file names, paths, formulas and identifiers exactly as typed.

   Done when each deliverable passed its medium's checks, or what you could not render is named as unverified in step 5.

5. **Open the report with exceptions.** The final reply, report or `finish_item` summary starts with **Exceptions**: each unreconciled item, failed tie-out, uncited figure, stale value and unverified rendering, with where it is and the size of the gap. Write "Exceptions: none" when the steps found none. Then the deliverables, then the tie-out output that proves them. Done when someone reading only the first lines knows what is not yet true.
