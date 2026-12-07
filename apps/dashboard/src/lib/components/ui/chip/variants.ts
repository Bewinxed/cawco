import type { VariantProps } from "tailwind-variants";
import { tv } from "#lib/utils.js";

/**
 * The kit's chip (DESIGN.md, Option chip: "option chips (30px, 8px
 * radius, keycap digits)"; Typography: the label role for chips). A chip is
 * written on the element its caller already has (a button, a bits-ui toggle
 * item, a record's span), so the part is its recipe, applied as a class.
 * Every chip but `inline` is a mark box (design.css `mark-box`): its side
 * room and the room beside its mark follow from its height, and its mark
 * stands on its first line.
 *
 * - `option`: a choice, 30px tall including its edge under every pointer (a
 *   finger's 44px is the chip's `hitbox` (`touch-area`), never a taller chip), wrapping
 *   its label line by line. A pick is the element's own state: a toggle
 *   pressed (`aria-pressed`), a radio checked (`aria-checked`), or a record
 *   of what was picked (`data-chosen`). Picked, it takes the coral edge and
 *   a recessed fill, never a size or weight change (a pick never reflows
 *   the row) and never the attn hue: selection is not a warning. The chip
 *   is its keycap's `group/option`, so the keycap (ui/kbd `keycap`) inverts
 *   on the pick by its own recipe, the same in every density of option
 *   (ui/option-group). Its states move on the control surface's own clock
 *   (theme.css `control`), so a gliding group's option lets its edge go
 *   over the pill's glide (`control-glide`). Only a chip that can be
 *   pressed (an enabled button) hovers; a disabled one fades to 50%
 *   (DESIGN.md, Buttons: "Disabled: 50% opacity").
 * - `tray`: a chip on the tray row standing on the composer (the delegate
 *   tray's, the plan's, a raised ask's), at the row's chip height, one
 *   step above whatever it stands over (theme.css `lift`), drawn as its
 *   own layer (`::before`). Under the pointer, or pressed where its caller
 *   says so, a wash of the interface grey lies over that ground
 *   (`--tray-chip-wash`: `ui` under the pointer, a caller's `ui-2`
 *   pressed); a status says itself in its words' ink. A compact
 *   standalone control, it scales on press (DESIGN.md, The Press Rule).
 *
 * - `inline`: a chip set in a line of text (a session named in written
 *   words, a mention or a skill in the composer and the transcript), which
 *   sits in its line as a word does, one step above the surface it is in
 *   (theme.css `lift`), as a badge stands. Its label (`data-slot="label"`) is the
 *   chip's baseline (`align-self: baseline`), and the chip stands on the
 *   text's (`vertical-align: baseline`), so the label shares the words'
 *   baseline at any size of text. What it holds stands on the label's
 *   own line (`type-label`'s, `--leading-base`), so no mark is taller than
 *   the label's line; its fill reaches past that line above and below
 *   (`--chip-pad`) to the text's own line where the text's is taller (it
 *   reads the line height, `1lh`), given back by an equal negative margin,
 *   so the chip never changes its line's height nor reaches into the lines
 *   above and below it. Its mark (a glyph, a
 *   session's live mark) is the 16 step (`--chip-mark`), centred on that line,
 *   and stands as far in from the chip's start as from its top and its
 *   foot (`--chip-room`: the pad, and half what the line leaves round the
 *   mark), so the mark has equal room on its three sides at any size of
 *   text. No margin across: the space
 *   before and after it is the text's own. A long label truncates at
 *   `c-inline-chip-max-w` (32ch) or the line's width, whichever is less, with an
 *   ellipsis; its whole name stays its text, so its accessible name. As a button it hovers and scales on press; as an atom of
 *   a field (a span) it does neither. Its 44px area is the line's, as a
 *   link's is: a finger's area on a chip in running text would cover the
 *   lines above and below it (DESIGN.md, The 44 Touch Rule; WCAG 2.2 SC
 *   2.5.8, its Inline exception).
 *
 * `inline` and `tray` chips are drawn by the chip part (chip.svelte,
 * `Chip`): a lead, the name and a trail in one order, its lead box the
 * look's mark size (`--chip-lead`: the inline mark's 14px, the tray's
 * icon box).
 *
 * Every other chip is a control, so each look carries a finger's 44px area
 * (`hitbox` sized by `touch-area`, DESIGN.md, The 44 Touch Rule), the drawn chip unchanged; a
 * row of chips sets its gaps for it (`chipsVariants`).
 * - `setting`: a setting shown as a small trigger that opens its picker
 *   (DESIGN.md, Setting chip: "30px, 8px
 *   radius, a 16px glyph and a 16px chevron. A setting that cannot be
 *   changed where it is shown is the same chip sunk into the surface:
 *   `surface-recess` fill, `border-hairline` edge, no chevron and no hover").
 *   The sunk chip is the element's state, `data-variant="static"`; a setting
 *   on offer but unavailable is `aria-disabled` and fades to 50% (DESIGN.md,
 *   Buttons: "Disabled: 50% opacity"). Its words truncate inside
 *   `data-slot="chip-label"`; its chevron is `data-slot="chevron"`. A button
 *   chip hovers and scales on press; a static one does neither.
 *
 * `size` (setting chips): `regular`, or `compact` for the session card's
 * settings group (the session tabs' surface brief, Session card: "the four settings (model,
 * effort, permission, account) as one group of equal chips `--spacing-space-1`
 * apart"): a compact row's height at every width. Under a finger its 44px
 * is the `hitbox` area every setting chip carries, never a taller chip
 * (the row sets its gaps for it); on a phone its chevron is gone (an
 * account chip, `data-account-chip`, keeps its own, the only hint it opens
 * anything).
 * `tone` (setting chips): `muted` (nothing chosen), `fail` (a pick that
 * fails), `grant` (a wider grant than asked, DESIGN.md, The Consequential
 * Grant Rule: "drawn in the warning tint with warning ink … and a real
 * edge", the same at rest, under the pointer and sunk).
 */
export const chipVariants = tv({
  base: "inline-flex items-center rounded-sm type-label text-tx",
  variants: {
    variant: {
      option:
        "not-has-[[data-slot=lead]]:ps-space-2 group/option control hitbox mark-box min-h-control-sm max-w-full items-start text-start hit-edge-hair mark-h-control-sm pointer-coarse:hitbox:touch-area",
      tray: "not-has-[[data-slot=lead]]:ps-space-2 pointer-events-auto hitbox relative isolate mark-box h-row-compact touch-manipulation border-0 bg-transparent transition-[color] duration-(--duration-fast) ease-out select-none [--chip-lead:var(--spacing-icon-20)] [--tray-chip-wash:transparent] mark-h-row-compact touch-callout-none before:absolute before:inset-0 before:-z-1 before:rounded-inherit before:lift before:[background-image:linear-gradient(var(--tray-chip-wash),var(--tray-chip-wash))] motion-safe:transition-[color,transform] motion-safe:active:[transform:scale(var(--press-scale))] can-hover:hover:[--tray-chip-wash:var(--color-ui)] pointer-coarse:hitbox:touch-area",
      inline:
        "-my-(--chip-pad) max-w-full gap-space-1 rounded-[calc(var(--radius-xs)+var(--chip-pad))] lift py-(--chip-pad) px-space-1 has-[>[data-slot=trail]]:pe-(--chip-pad) has-[[data-slot=lead]]:ps-(--chip-pad) [&_[data-slot=lead]]:box-content [&_[data-slot=lead]]:py-(--chip-room) [&_[data-slot=lead]]:rounded-s-xs [&_[data-slot=lead]]:lift [&_[data-slot=lead]]:px-(--chip-room) [&_[data-slot=lead]]:[--lift-ring:transparent] [&_[data-slot=lead]]:border-e [&_[data-slot=lead]]:border-ui [&>[data-slot=trail]]:[--lift-ring:transparent] [&>[data-slot=trail]]:border-s [&>[data-slot=trail]]:border-ui [&>[data-slot=trail]:has(>[data-slot=live-dot])]:px-(--chip-room) [&>[data-slot=trail]:has(>[data-slot=live-dot])]:py-(--chip-room) align-baseline whitespace-nowrap [--chip-lead:var(--chip-mark)] [--chip-mark:var(--spacing-icon-16)] [--chip-pad:max(0px,calc((1lh-var(--leading-base))/2))] [--chip-room:calc(var(--chip-pad)+(var(--leading-base)-var(--chip-mark))/2)] motion-safe:transition-[background-color,transform] motion-safe:duration-(--duration-fast) motion-safe:ease-out motion-safe:enabled:active:[transform:scale(var(--press-scale))] [--chip-wash:transparent] [background-image:linear-gradient(var(--chip-wash),var(--chip-wash))] can-hover:enabled:hover:[--chip-wash:var(--color-ui)] can-hover:has-[[data-slot=body]:hover]:[--chip-wash:var(--color-ui)] [&_[data-slot=lead]]:[background-image:linear-gradient(var(--chip-wash),var(--chip-wash))] [&>[data-slot=trail]]:[background-image:linear-gradient(var(--chip-wash),var(--chip-wash))] [&>[data-slot=label]]:max-w-ch-32 [&>[data-slot=label]]:min-w-0 [&>[data-slot=label]]:self-baseline [&>[data-slot=label]]:overflow-clip [&>[data-slot=label]]:text-ellipsis [&>svg]:size-icon-16 [&>svg]:flex-none",
      setting:
        "not-has-[[data-slot=lead]]:ps-space-2 control hitbox mark-box h-control-sm max-w-full leading-none whitespace-nowrap hit-edge-hair mark-h-control-sm aria-disabled:opacity-50 variant-static:control-static pointer-coarse:hitbox:touch-area [&_[data-slot=chip-label]]:min-w-0 [&_[data-slot=chip-label]]:overflow-hidden [&_[data-slot=chip-label]]:text-ellipsis [&>[data-slot=chevron]]:text-tx-2 [&>[data-slot=chevron]]:[--mark-size:var(--spacing-icon-16)]",
    },
    size: {
      regular: "",
      compact:
        "h-row-compact mark-h-row-compact max-phone:not-data-account-chip:[&>[data-slot=chevron]]:hidden",
    },
    /** A setting chip's tone; its classes are the setting chip's own (below). */
    tone: { muted: "", fail: "", grant: "" },
  },
  compoundVariants: [
    { variant: "setting", tone: "muted", class: "text-tx-2" },
    {
      variant: "setting",
      tone: "fail",
      class: "text-danger control-danger",
    },
    {
      variant: "setting",
      tone: "grant",
      class:
        "text-caution control-soft control-caution control-steady [&>[data-slot=chevron]]:text-caution",
    },
  ],
  defaultVariants: { variant: "option" },
});

/**
 * A row of option chips, wrapping whole chips onto the next line. Under a
 * finger the rows stand 14px apart, so each chip's 44px `hitbox` area
 * (30 drawn + 7 above + 7 below) meets its neighbour's at the midpoint
 * instead of overlapping it.
 */
export const chipsVariants = tv({
  base: "flex flex-wrap gap-space-2 hit-gap-x-space-2 hit-gap-y-space-2 coarse:gap-y-space-4 coarse:hit-gap-y-space-4",
});

export type ChipSize = VariantProps<typeof chipVariants>["size"];
