---
version: 1
slug: "src-lib-cawco-session-side-changesview-svelte"
primary_target: "src/lib/cawco/session-side/ChangesView.svelte"
related_targets: ["src/lib/cawco/session-side/ChangesTree.svelte","src/lib/cawco/session-side/ChangesDiffs.svelte","src/lib/cawco/session-side/ChangedHead.svelte"]
---

# Changes: what a session's folder changed

The owner's picks for the session pane's Changes (Files beside, and the pitch he said go on, 2026-12-17: cawco:artifact/23652cca-bf50-4a25-8299-a7d86029da98).

- It is built on Pierre's published parts, the tree (`@pierre/trees`) and the diff list (`@pierre/diffs`, CodeView), dressed through their own variables and CSS hooks.
- From 600px of pane the files stand beside the diffs, their divider the person's to drag; narrower, and on a phone, the two take turns under Files | Diffs, Files first.
- A path is never cut in its middle: a name is cut at its end, a chain of folders at its start. A chain of folders with nothing else in it is one row, and so is a folder with its one changed file.
- What nobody reads line by line starts folded (deleted, binary, lockfile, generated, only renamed), and so does a new file over 40 lines or a changed one over 200 changed lines. Choosing a file in the tree opens it.
- A viewed file folds where it stands and comes back once its content changes. The hub keeps the marks, so every screen shows the same ones.
- The search narrows the tree alone; the filter narrows the tree and the diffs.
- The tree follows the file the diffs stand at. In a change over 100 files it opens the folders down to that file and closes them behind it.
- The old text and the new stand side by side only where the diffs are 1,380px wide or more.
- A line's count stands on its file's head, never in the tree.
