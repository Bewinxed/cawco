# Design

## System
- One source of truth: `apps/dashboard/src/lib/tokens/theme.css` declares every design token once, by hand, in Tailwind's `@theme`. Hold the whole set in your head:
  - **Colour**, in two layers: the palette, raw steps named by hue and lightness (`--red-47`, `--neutral-17`) outside `@theme`, which no component names; and the roles in `@theme`, each pointing at its light and dark step. Flexoki's model (stephango.com/flexoki) on a neutral base: 8 base roles (`bg`, `bg-2` grounds; `ui`, `ui-2`, `ui-3` edges and the hover and pressed fills; `tx`, `tx-2`, `tx-3` text), 5 statuses (`danger`, `caution`, `needs`, `success`, `live`), 8 labels (`label-red` … `label-magenta`), and Caw coral (`accent`, `on-accent`). A colour laid at a share is a role of its own (`highlight`, `veil`, `line`, `image-edge`, the shadow inks, a label's `-tint`), never a share a component picks. A status badge is its ink on a tint of that ink; a solid status tile is its `-fill` under `on-fill`. Text roles and status inks hold 4.5:1 on both grounds. Plus 3 brand art pigments for Caw's art (`spark`, `paper`, `crow-ink`).
  - **Typography**: 3 house faces: a font set's sans and mono (Source Sans 3 with Source Code Pro by default, or IBM Plex or Atkinson Hyperlegible by the person's pick in the rail's Font menu, each served as `CawCo Sans` and `CawCo Mono`) and the Nunito wordmark, 2 UI weights (`normal` 400, `medium` 500 — never above 500), **4 sizes worked from one body size** (`base` 16px on a desk and 17px on a phone, which follows iOS's text size; `sm` 13, `lg` 20, `xl` 24 at 16), **4 line-heights, each the 4px line nearest its size's ratio** (`sm` 16, `base` 24, `lg` 24, `code` 20 at 16), and 2 trackings (`tight`, `caps`), driving **6 type roles** (`type-meta`, `type-code`, `type-body`, `type-label`, `type-title`, `type-kpi`).
  - **Space by relationship**: how far two things stand apart says how related they are, each step twice the one before it: `inside` 4px between the parts of one element (a mark and its words, a field's name and its value), `items` 8px between the siblings of one group and from a heading to its group, `groups` 16px from one group to the next, `sections` 32px from one section of a page to the next. Rows with no edge of their own touch: their height parts them.
  - **Inset by nesting**: a surface's padding is its `inset`, read from where it stands: 16px on a page, a pane, a dialog, a sheet or the sidebar (`steps-in-page`), 12px on a float (`steps-in-float`) or a surface on the page (`steps-in`), then 8px and 4px, one step smaller for each surface inside another. The surface recipes take their step; `p-inset` reads it. Only what draws a ground or an edge has an inset: a box that draws nothing is spaced by its parent's gap.
  - **Rows and marks**: a list runs to its surface's edges (`p-rows` on a surface that is all list) and each row makes the one padding there (`row-inset`: its words on the surface's inset, its fill 4px from the edge). A mark and its words are one element (`mark-inside`), the mark as square as its line.
  - **Sizes** stand on the 4px unit (`--spacing: 0.25rem`): the 16/20/24 icon scale (`icon-16`, `icon-20`, `icon-24`), `control-xs/sm/md/lg`, `row-compact` 28px, `row` a name line over a fact line (40px on a desk, 44px on a phone) and `measure` 72ch.
  - **Shape, depth, motion & layout**: 5 radii (`xs` 4px, `sm` 8px, `lg` 12px, `xl` 16px, `pill`), one surface ladder (`surface`, `ui/elevated`: a surface stands a step above the one it opens in), 4 durations (`fast` 120ms, `base` 200ms, `slow` 320ms, `loop` 1000ms), 5 curves (`ease-out`, `ease-in-out`, `ease-drawer`, `ease-elastic`, `ease-spring`), 2 breakpoints (`phone` 640px, `desk` 900px), 5 containers (`xs`, `sm`, `phone`, `desk`, `tiles-pair`), 4 z-layers (`bar`, `sheet`, `float`, `top`), and 6 shared mechanics (`blur-glass`, `press-scale`, `pop-scale`, `pop-clear`, `breath-floor`, `dot-off`).
- **Rules for choosing**: A value several places share is a token in `theme.css`, declared once from `--spacing` or system tokens, with a comment naming who reads it. A size only one component needs is written in that component on Tailwind's number scale (`w-*`, `h-*`, `size-*`). A padding, margin or gap is always one of the five words, picked by the relationship and never by its pixels (`house/rhythm-steps`); a distance that is none of them is a size or a position, named for what it is.

## Flow
- A flow happens where the person's attention already is, and the thing they acted on shows its own result.
- Ask beside the thing the question is about, with the rest of the page live. Block the page only when acting elsewhere would make the open question wrong.
- Ceremony matches consequence: a light action just happens; a consequential one first states what it will really do, naming each thing it reaches.
- Work that outlives its surface belongs to the work: a reload restores it at the same step, dismissing parks it in one persistent place that shows progress and then the outcome, one press reopens it, and only its own Stop or Cancel ends it.
- A failure leaves the person where they were, with what they had, told what happened to which thing, and able to go on.
- A press that starts in a text field belongs to the field, whatever surrounds it.

## State
- Show the system's state as it changes; a thing is done when the system says so.
- Claim empty only once the data is known to be empty.
- Running work shows a live mark (`LiveDot`, its status's dot-matrix glyph) and names what is running; a wait with no status turns the dot-matrix `Spinner`.
- Live marks breathe in step; finished things are still.
- A session the hub starts by itself opens with its reason as CawCo's notice (`project` origin, not a hand-off), names itself for what happened (`packages/core/src/words/triggers.ts` `title`, `packages/hub/src/fleet-watch.ts` `runTitle`, `packages/hub/src/event-routes.ts` `inboundTitle`, then `set_title` once the run understands it), closes its transcript with its headline on the done-glyph line (`apps/dashboard/src/lib/cawco/transcript/SystemLine.svelte`, `ITEM_CONCLUDED` beside `MOVED_HERE`), and shows done in the rail with that headline on title hover (`apps/dashboard/src/lib/cawco/SessionRow.svelte`).

## Empty states
- An empty state's one action starts the work that would fill it, with the agent already asking and the words editable. Where that cannot start, it says why and offers the way by hand.
- An empty that fills a panel takes the HIG form at its room's top-start, one reading measure (60ch) wide: its own figure centred over the measure, a title saying what is missing, one line saying why and what to do next, one primary action and a neutral secondary only where it helps, the words and actions on the measure's start edge.
- Its figure shows CawCo's own objects, literally, in the state its words say, in the isometric figure style. Caw is never drawn into it; where he has a part, the product's own Caw stands beside it.
- An empty in one section of a larger page keeps its glyph; one in a strip, a list, a menu or a popover says what is missing on one line. Neither takes a figure, and its way is `neutral`.
- No results offers Clear search, or Clear filter. Offline offers Try again and where to fix it. A real failure says it failed, with Try again or its way back, and never reads as an empty.

## Colour, focus and type
- Colour appears only where it means something: the act, status, identity, focus, and data past a threshold.
- Coral (`accent`) is the act: one `primary` button per surface, on the act the surface is for. Every other button is `neutral`, or `ghost` where quiet, `destructive` (red ink, filled only under the pointer), `grant` or `link`. It also marks what is selected, focused or checked. Advice wears a badge; status wears a status hue.
- Status: `danger` failed, `caution` warns, `needs` waits on you (yellow), `success` done, `live` working. A label (`label-<hue>`) is a hue picked to tell things apart (accounts, columns, charts) and means nothing else.
- The focus ring (`accent`) means focus. A text field shows focus by its caret and its frame's edge, with no ring.
- The option chip is the one control that picks an answer. A setting that cannot change where it is shown is the same chip, sunk.
- A setting of two or three answers, each one glyph, is the segment switch: each glyph in its own label hue, the picked one named beside it, the others by their tooltip. Two answers flip at a press anywhere on it.
- A count shows only above zero, unless zero is itself the reading.
- Text takes its role from what it does (`type-meta`, `type-code`, `type-body`, `type-label`, `type-title`, `type-kpi`). Emphasis is one step of weight or ink.
- Every screen is drawn and checked in both schemes, at desk and phone width.

## Motion
- What exists on both sides of a change travels between them.
- In a changing list, rows that stay slide, rows that leave close, and rows that arrive are uncovered, in one frame.
- A text swap leaves its neighbours where they are.
- Under a press, a compact control shrinks; anything wide, grouped or that opens something tints and holds still; a link dims.
- Sound and touch accompany the person's own gesture, and nothing else.
- Each kind of motion has a house helper: use it.

## Alignment
- Alignment comes from layout structure, never per-row `calc()` offsets or `±1px` nudges.
- Every line-height, spacing step, control height, and non-pill radius sits on the 4px grid (`--spacing`), so text lines and controls meet on whole steps.
- Lists of rows own their column tracks once (`ui/row`: `rows-grid` on the list, `row-cells` subgrid on each row), so lead marks, body text, controls, and `below` notes share rails across every row by construction.
- Equal-option tile grids (`OptionTiles`) use `grid-rows-subgrid` (`row-span-2`) so names and notes align across every card in a row.
- Text that is read starts on one left edge: anything longer than a title and two lines, or standing over cards, rows, chips or a field, takes the edge of what is under it.
- A short block alone in open room stands at its room's top-start, one reading measure wide, its words on the measure's start edge.
- A mark sits nearer its text than anything else. A picture is centred over what is drawn under it; a small glyph starts on its text's edge; in a row the mark sits in the row's lead column.
- An agent's own mark says which agent it is. Its name goes to screen readers and the mark's tooltip, and the row beside the mark leads with what the agent is doing, or with what it is on.
- A block follows its surface: on the page's edge where the page reads from one, at its room's top-start where the room has no edge of its own.
- A row carries at most four kinds of text: its name, the thing itself, quieter facts about it, and an unread fact at full ink. The name gives way first when room runs short.
- A page's name is its bar's title. A bar's trailing group runs: actions on the view, More, the prominent action, Close. A dialog, sheet or drawer has one Close (`LayerClose`). A sheet or drawer of one view leads its header with it, before the title, as a single-view sheet's Cancel stands on the leading edge (Apple's Sheets page); a dialog, a sheet's second view and a card keep it last on the header line's trailing end.
- The only card inside a card is the stat tile's well.

## Permissions
- Approve and Deny are peers: the same size, type and fill, at opposite ends of their row, told apart by glyph, word and place.
- A standing grant stands apart from the answer, after a sentence saying what it would allow, as the most salient control on the card.
- The card shows who asks, what will happen to what, and the change itself, all open.

## Words
- Name the thing itself and give the number: "nixbox stopped answering (timeout)", "3 sessions".
- Say what is acted on before what happens to it.
- The product is never "we" or "I"; name the harness or the agent.
- Say when something is not known, and when an action cannot be undone.
- A button that grants says Approve.
- An error says what happened, what is safe and the next step, with its code in parentheses.
- A place the person emptied says so and names the next action.
- Facts about one thing are each their own element, set apart by the rhythm (`Facts`), a line of their own, or a sentence; never by a dot, bullet, dash, slash or pipe between them (`house/no-separator-glyph`).

## Skills
- Any motion: `emil-design-eng`; motion that already exists: `improve-animations`.
- Any string the product shows: `motivated-ui`.
- How text renders: `interfaces:better-typography`.
- Focus, hit areas, reduced motion, or a state shown by colour: `interfaces:better-accessibility`. On a text field the caret replaces its ring.
- Hover, press feedback, exits, nested corners: `interfaces:better-ui`.
- A bar that heads a surface: `apple-hig-toolbars`.
- A phone or a finger: `mobile-native`.

## Where the rest is
- Tokens: `apps/dashboard/src/lib/tokens/theme.css` (a raw length or colour refused by `scripts/lint/design/raw-values.mjs` and `scripts/lint/no-raw-css-values.grit`, WCAG contrast checked by `scripts/token-contrast-check.ts`).
- Components: `apps/dashboard/src/lib/components/ui` (`Row`/`RowList` subgrid rows, `OptionTiles` row-subgrid cards, `Facts` side-by-side facts, `Dialog`, `FluidTabs`, `IconToggle`, `SegmentSwitch`).
- Board: `apps/dashboard/src/lib/design-board/`, showing roles, scales, and core kit components in both schemes.
- Checks: `bun run check`.
