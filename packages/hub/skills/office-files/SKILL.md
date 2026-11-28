---
name: office-files
description: Read, create or change a Word, Excel or PowerPoint file (.docx, .xlsx, .xlsm, .pptx) through Paper's packages in CawCo's Office tools. Use before touching one, when asked for a redline or tracked changes, and before reporting a workbook's figures.
---

# Office files

A Word, Excel or PowerPoint file is edited through Paper's packages and nothing else: `paper-docx` (imports as `docx`), `paper-pptx` (`pptx`) and `paper-xlsx` (`openpyxl`), run by `cawco office python`, CawCo's own Python environment on this machine. In preserve mode they keep every part of a file they do not understand, and **refuse** an edit they cannot make safely. A refusal is a question for the person, never an obstacle to route around.

Per format, read the reference before the first edit: [docx.md](references/docx.md), [xlsx.md](references/xlsx.md), [pptx.md](references/pptx.md), and for Paper's own calls [docx-api.md](references/docx-api.md), [xlsx-api.md](references/xlsx-api.md), [pptx-api.md](references/pptx-api.md). A symbol's full documentation: `cawco office python -m pydoc <module or symbol>`.

## Steps

1. **Check the tools.** Run `cawco office python -c "import docx, pptx, openpyxl"`. It runs only once every package's doctor has passed on this machine. Done when it exits 0. When it refuses, its words say what is missing and what to install: tell the person that, and leave the file as it is.
2. **Read before writing.** Open the file with its package and find exactly what the request touches: the cells and sheets, the slides and shapes, the sections and paragraphs. Done when you can name each target, and the format's reference is read.
3. **Edit with a script** run by `cawco office python <script.py>`, loading in preserve mode (the default) and saving narrowly:
   - Word: `docx.package.patch_save(source, document, output)`.
   - PowerPoint: `patch_save(source, presentation, output)`, outside any `batch()` block.
   - Excel: `workbook.save(path, receipt=True)`, with `wb.strict_protection = True` set at load so a protected cell refuses rather than warns.

   A **redline** (asked for a redline, a review, a markup or tracked changes of a Word document) writes every change as a tracked change with an author: `Span.replace(..., tracked=True, author=...)`, `tracked_replace_paragraphs`, `tracked_delete_paragraphs`, or `docx.package.compare(original, revised, author=...)` between two versions. The person then accepts or rejects each one in Word.

   Done when the script saved without a refusal.
4. **Stop at a refusal.** A `PaperRefusal` of any kind (`UnsupportedStructureError`, `MalformedPackageError`, `PackageLimitError`, `DocumentProtectedError`, `BoundaryViolationError`, `RelationshipPolicyError`) left the file unchanged. Ask the person, with the file, the edit, the refusal's class and message, and the options it names (an Excel refusal carries `options`, such as `set_pivot_refresh_on_load`), then wait for the answer. The edit goes on only as they say. A target that matched nothing or more than one (`TargetNotFoundError`, `AmbiguousTargetError`) is yours to narrow when the request already says which one (a story, `nth=`); when it does not, ask which.
5. **Calculate every saved workbook.** After each save of an `.xlsx` or `.xlsm`, run `cawco office calculate <file>`: it works every formula out again and saves the values into the file, so the figures anyone reads match the inputs. Done when it exits 0. Exit 3 means it left the file as you saved it, because calculating would have changed more than values: say in the reply that the file's stored values are stale until Excel recalculates it. Every formula cell it names as not computed keeps its old value: name those cells in the reply too.
6. **Report what changed.** End the reply with each file you created or changed, and in it:
   - Excel: each sheet and cell whose input you changed (`Sheet!B7: 2500 → 3000`), and the totals that moved after calculating.
   - PowerPoint: each slide by number, and what changed on it.
   - Word: each section or heading touched, and whether its changes are tracked.

   Take it from the package's own diff, so nothing is left out: `diff_cells` or `diff_workbooks` (paper-xlsx), `diff_decks` (paper-pptx), `docx.package.text_diff` (paper-docx). Done when every change the diff shows is in the reply.
