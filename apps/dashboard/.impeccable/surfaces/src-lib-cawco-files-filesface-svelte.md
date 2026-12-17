---
version: 1
slug: "src-lib-cawco-files-filesface-svelte"
primary_target: "src/lib/cawco/files/FilesFace.svelte"
related_targets: ["src/lib/cawco/files/FilesList.svelte","src/lib/cawco/files/FilesSheet.svelte"]
---

# Files: a session's artifacts and attachments

The owner's picks for Files (`files/`, its face `FilesFace.svelte`).

- Files is the one place to see every artifact and attachment of the conversation on screen, in two sections, Artifacts and Attachments.
- On a desk it is a small item at the top right, the first of the glass group: a folder symbol (never a square-looking glyph), its count part of the group, never larger than the symbol. It never takes page control.
- Its card floats over the conversation, never moving it. Each section scrolls within itself, headed by its icon, the two parted by the house hairline, the one kind of divider round them (owner, 2026-12-13: "why do we have two kinds of dividers?").
- Artifacts are a masonry of thumbnails.
- Attachments are cards in the artifacts' lanes, each with its preview (a picture's thumbnail, a text's first lines) over its name, kind, who sent it and when (owner, 2026-12-13: "this should have previews and be card like just in claude or other software").
- From the keyboard the list is one Tab stop: Up and Down move through a list, all four arrows through thumbnails, Enter opens.
- Search is semantic, as the composer's is, over an artifact's title and its words.
- An artifact opened from Files opens in the session's panel, and Files goes.
- On a phone Files is the session pane's Library tab in its sheet, with Artifacts and Attachments as tabs, one list at a time (owner, 2026-12-17: phone only; a desk keeps both lists in sight).
