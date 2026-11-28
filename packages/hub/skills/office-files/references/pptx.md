<!-- Vendored from github.com/paper-instruments/skills (skills/pptx/SKILL.md, commit f211ad4), MIT licensed: see LICENSE beside this file. Adapted for CawCo: the install section is replaced by CawCo's Office tools, and the generated API reference by the installed package's own documentation. -->

# PPTX with paper-pptx

> In CawCo, paper-pptx runs as `cawco office python`, and the rules in [the office-files skill](../SKILL.md) come first: a refusal goes to the person, and any path this text names past one (`preserve=False`, an unguarded upstream mutation, direct package editing) is the person's to choose.

`paper-pptx` is an upgraded distribution of `python-pptx`. It keeps the familiar import and ordinary API:

```python
from pptx import Presentation

presentation = Presentation(source_path)
```

Use your existing knowledge of `python-pptx` for normal slides, shapes, text, tables, charts, images, layouts, and formatting. The fork adds public APIs for the places where ordinary `python-pptx` is thin: effective-value inspection, stable targeting, notes and footer handling, slide lifecycle, relationship-aware clone/import/composition, owned chart and media graphs, semantic diffs, and package-preserving saves.

`paper-pptx` provides the `pptx` import.

The [Paper API companion](pptx-api.md) maps Paper-specific capabilities to their public symbols. The full public API, including the surface inherited from upstream, is the installed package's own: read a symbol's documentation with `cawco office python -m pydoc <module or symbol>`.

## Package behavior

Paper operations refuse ambiguous targets rather than selecting the first matching layout, placeholder, section, shape, or text block. A `presentation.batch()` block validates once at exit and discards every edit in the block if validation fails.

A `PaperRefusal` means `paper-pptx` cannot guarantee the attempted operation through its guarded API. The concrete subclass and message identify the condition that caused the refusal. In rare cases an ordinary `python-pptx` mutation or direct package editing may be appropriate when unguarded serialization is intentionally acceptable and its effects on the deck's relationship and ownership graph are understood. Verify the resulting deck carefully.

Opening a deck can also refuse. `paper-pptx` validates every member of the package on intake and rejects an archive with more than one reading or one that is unsafe to expand, so a hand-rezipped or tool-mangled file may raise `PackageLimitError` where upstream `python-pptx` opened it. Report the refusal and its message rather than working around it; each such refusal matches what PowerPoint itself does with that file.

Precise ZIP/OOXML work is still available when it is genuinely narrower than object-model mutation, the exact members and relationships are understood, and the candidate can be checked independently. Never copy a slide, chart, image, notes part, or shape XML without accounting for its complete relationship and ownership graph.

## Saving

`presentation.save(output)` uses normalized serialization and can rewrite semantically unchanged package members. `patch_save(source, presentation, output)` preserves unrelated original XML bytes and returns a diff.

Saving is refused while a `batch()` block is open, so close the block before writing.
