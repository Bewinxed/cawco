<!-- Vendored from github.com/paper-instruments/skills (skills/xlsx/SKILL.md, commit f211ad4), MIT licensed: see LICENSE beside this file. Adapted for CawCo: the install section is replaced by CawCo's Office tools, and the generated API reference by the installed package's own documentation. -->

# XLSX with paper-xlsx

> In CawCo, paper-xlsx runs as `cawco office python`, and the rules in [the office-files skill](../SKILL.md) come first: a refusal goes to the person, and any path this text names past one (`preserve=False`, an unguarded upstream mutation, direct package editing) is the person's to choose.

`paper-xlsx` is an upgraded distribution of `openpyxl` for making precise changes to existing Excel workbooks without regenerating unrelated OOXML. Its preserve mode retains the original package, splices supported edits into place, and refuses mutations it cannot map safely. It keeps the familiar import and ordinary API:

```python
from openpyxl import load_workbook

workbook = load_workbook(source_path)
```

Use your existing knowledge of `openpyxl` for worksheets, cells, formulas, styles, tables, charts, images, names, validation, and protection. The fork adds preservation-aware package handling, targeted search and inspection, guarded structural operations with address remapping, narrow table and image mutations, recalculation and cached-value helpers, semantic validation/diffs, and edit receipts.

`paper-xlsx` provides the `openpyxl` import.

The [Paper API companion](xlsx-api.md) maps Paper-specific capabilities to their public symbols. The full public API, including the surface inherited from upstream, is the installed package's own: read a symbol's documentation with `cawco office python -m pydoc <module or symbol>`.

## Package behavior

Editable OOXML workbooks load in preserve mode by default. A `data_only=True` load does not retain formulas for saving.

A `PaperRefusal` means Paper cannot guarantee the attempted operation in preserve mode. The concrete subclass and message identify the condition that caused the refusal. In rare cases, `preserve=False` may be appropriate when stock openpyxl serialization is intentionally acceptable and its effects on the workbook's OOXML package and content are understood. Verify the resulting workbook carefully.

## Saving

`workbook.save(output)` returns `None`. In preserve mode, `receipt=True` returns change evidence:

```python
receipt = workbook.save(output_path, receipt=True)
```

Formula-affecting edits and cached-value freshness are separate. Current calculated values require recalculation.

A workbook may leave its calculation settings out, and `save` then fails with an `AttributeError` on `None` (paper-xlsx#50). Give it the ones their absence means before saving:

```python
from openpyxl.workbook.properties import CalcProperties

if workbook.calculation is None:
    workbook.calculation = CalcProperties(fullCalcOnLoad=False)
```
