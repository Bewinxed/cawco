---
version: 1
slug: "src-lib-cawco-bar-glass-svelte-ts"
primary_target: "src/lib/cawco/bar-glass.svelte.ts"
related_targets: ["src/lib/cawco/ShellCards.svelte","src/lib/cawco/OpenedCard.svelte","src/lib/components/ui/bar-glass/bar-glass.svelte","src/lib/cawco/NeedsCaw.svelte"]
---

# The top bar's glass, Caw's head and its cards

The owner's picks for the top bar's trailing glass group (`bar-glass.svelte.ts`, the kit's `BarGlass`) and the cards that open from it (`ShellCards.svelte`). DESIGN.md's Alignment section (a page's name is its bar's title; a bar's trailing group) and the kit's Popover and Dialog are the system.

- Jump is a bare search glyph inside the glass group, named "Jump to session" with ⌘K in its tip, never an expanded field with the word "Jump".
- Caw carries no digit. What needs the person is arcs on his circle's rim in `status-attn-glyph`: one 30° arc per item with 8° gaps from 12 o'clock clockwise, up to nine; past that the ring closes, in `status-fail-glyph`. The number lives in his label and tooltip.
- Every card is the kit's popover on the control that opened it, the kit's raised surface with nothing joining the two (the owner's pick, 17 December 2026: "Plain popover everywhere").
- Jump opens from wherever it is called: from the search control under it, from the composer over it when he is typing there, and with nothing focused as a dialog in the screen's middle (his pin 39 on the session's pane, 17 December 2026). It keeps one height, so its field holds still as what it finds changes.
- The machines open the same way, from the control that asked for them; a phone keeps them in its sidebar.

## The phone's glass

Under the desk line the glass holds Caw alone. Its shape is the owner's pick of 2026-11-04 (decisions/caw-phone-shape, "Caw's button on a phone, inset from the edge": "Round on the left, flat on the right, always"), built in b2d5f5209.

- It stands `--c-bar-phone-edge` in from the screen's trailing edge (plus the notch's inset), as the sidebar toggle's glyph stands from the leading one, its centre on the tabs' centre line.
- It is round on its leading side and square on its trailing side.
- It draws its hairline and tile ring all round, the square side included: it stands clear of the edge.
- His 44px touch area runs from the glass across the margin to the screen's edge.
- His panel opens under it, the screen's width less the kit popover's margin on each side.
