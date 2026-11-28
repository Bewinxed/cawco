# Files the file view's states are drawn with

Real Office files, so the design graph shows the view as it draws the files people send:

| File | What it holds | Where it is from |
| --- | --- | --- |
| `contract-redline.docx` | A short services agreement with tracked insertions and deletions, two open comment threads with replies, and footnotes | Paper Instruments' evaluation fixtures, `paper-docx/.../review-decisions-with-dependent-content/environment/filesystem/review-decisions.docx`, at commit `508cade` (github.com/paper-instruments/paper-office-evals, MIT) |
| `monthly-budget.xlsx` | Microsoft's "Simple Monthly Budget" template, saved by Excel: two tables, named ranges, data bars and a chart | Apache POI's test data, `test-data/spreadsheet/simple-monthly-budget.xlsx` (github.com/apache/poi, Apache-2.0) |
| `regional-outlook.pptx` | A deck with a chart, speaker notes, a hidden slide, sections and a master with layouts | Paper Instruments' evaluation fixtures, `paper-pptx/.../section-aware-slide-lifecycle/environment/filesystem/eval_fixture_04_structure.pptx`, at commit `508cade` (MIT) |

The same files were the bench the viewer was chosen on (project folder `assets/5c158c10/office-bench/report.md`).
