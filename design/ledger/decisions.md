# The decisions

Each entry gives:

- **Where:** where the owner decided it: a decision page's log (`decisions/<page>/log.md` in the project folder), an ask, a pin, a transcript turn (`find` ref) or a commit on `cawco/design-line` that cites his words.
- **Rule:** the rule, in his words where the record keeps them.
- **Enforced:** what refuses a break today.
- **Breaks:** where the code breaks it at 74c28725a2, with counts and example file:lines from `apps/dashboard`.
- **Plan:** the plan entry, in lint-rules.md or codemods.md.

When a later pick replaced an earlier one, the later one stands and the earlier is named under it.

## Ladder: surfaces, levels, shadows, edges, recesses

### L1 The surface ladder is Rebuilt v2

- **Where:** his pick of Rebuilt v2 over Rebuilt and Today, on the comparison page [Surface ladder: Rebuilt v2, Rebuilt or Today](cawco:artifact/602f5fc3-661c-4d83-a642-6a2f65afa6fc): "aight this is perfect" (2026-12-09, `1fea7e24#698d33f9`). It follows his pin 61 on the board (bc1e17d260) and his question "shouldn't these levels of white be determined by the fluidfunctinalism" (`037bc2f2#cc43f8b9`). It landed with the design line (e48b1928f8).
- **Rule:**
  - By day, paper surfaces told apart by their shadows, and recesses a step into Flexoki's light base run.
  - Edges from Flexoki's border steps.
  - By night, Flexoki's next dark base step at each level (theme.css:817).
- **Enforced:**
  - `scripts/tokens.ts` writes every level's values into tokens.css, so no component works a level out.
  - `token-contrast-check` holds text and marks at every level.
  - `flexoki-dark-check` holds the night steps to Flexoki as published.
- **Breaks:** the grounds painted by hand (L3).

### L2 A level is CSS alone

- **Where:** "we do not need js for this!" (2026-12-09, theme.css:817, hand-rolled.mjs).
- **Rule:**
  - Every piece takes its level from where it stands, by its recipe.
  - Only the page root and the pane root (`level-pane`) say their own.
  - The JavaScript level helpers are deleted.
- **Enforced:** `house/no-level-by-hand`, held.
- **Breaks:** 5, all `level-pane`:
  - `workspace/PaneLeaf.svelte:488`, the product's root;
  - `transcript/connection-wave-frame.svelte:227`, `transcript/conversation-frame.svelte:39`, `workspace/fixtures/SessionTabsFrame.svelte:143` and `workspace/fixtures/WorkingAreaFrame.svelte:513`, fixtures that restate it.
- **Plan:** codemods.md, `no-level-by-hand`.

### L3 A piece's ground comes from where it stands

- **Where:**
  - "it needs to be THE SAME LEVEL so it's the same color" (2026-12-03, `87a76ec5#3a5e59ec`);
  - "we literally had just tokens that know whether it's above or below something" (2026-12-09, hand-rolled.mjs);
  - "you're still handrolling tokens, unacceptable" (2026-12-09, `037bc2f2#3229ef87`).
- **Rule:** a piece stands on the ladder's ground for its place: `lift` a step up, `recess` a step down, `surface` two up for a float, and `--ground-up` / `--ground-down`. It never paints the page's own ground roles, which are the same at every level (and `bg-2` is not even one step: a step down by day, a step up by night).
- **Enforced:**
  - `house/no-hand-ground` (scripts/lint/design/house-classes.mjs), in every file but the token sheets (`src/lib/tokens/`), the kit and the board included: the page's ground roles in any utility that paints (`bg-bg`, `ring-bg`, `to-bg-2`, `text-bg`, `ring-offset-bg`, …), the ladder's grounds read through an arbitrary value (`bg-(--ground)`, `to-(--surface-ground)`), the ladder's colour tokens as a fill (`bg-ground-here`), and `--color-bg` / `--color-bg-2` in any string the file writes (an inline style, a style directive, a script's style object). In feature code a ground a state scopes is `house/no-hand-control-layer`'s (M4); a pseudo-element (`before:`) is no state.
  - `scripts/lint/no-hand-ground.grit`, its stylesheet twin: `var(--color-bg)`, `var(--color-bg-2)` and an `@apply` of a hand ground in every stylesheet and Svelte `<style>` of the dashboard. theme.css is outside Biome (its Tailwind 4 syntax), so its own five reads were moved by hand.
  - HeadFade's and BarFloat's `tint` is typed to the ladder's three (`HeadFadeTint`).
  - The ways: `ground-here`, `ground-below`, `ground-above` for a fill; the ladder's colour tokens for a ring, a stroke, a glyph or a stop (`ring-ground-here`, `text-ground-here`, `border-ground-above`, `fill-ground-float`, `from-ground-clear to-ground-here`; theme.css `@theme inline`, read where painted); `var(--ground…)` in a sheet, which a library takes through its own theming variables.
- **Breaks:** 0. The 175 in feature code by `scripts/codemods/grounds-to-ladder.ts`; the kit's, the board's, the sheets' and the strings' 156 by `scripts/codemods/grounds-everywhere.ts`, each read where it stands (person-reads.md, "Grounds the kit, the board, the sheets and the strings painted by hand"); 26 that a state scopes are M4's.
- **Plan:** done.

### L4 Feature code draws its surfaces through the kit

- **Where:**
  - "Every card, well, float and frame a feature shows is drawn by the kit … feature code names no surface utility" (e3f4a9f604, 2026-12-01);
  - his pin 43: "we make primitives and we compose them" (3dfdbd9c70);
  - "i already said we should design everything as composable pieces that we build together, with a shared token and design system" (2026-11-30, `87a76ec5#d973e0a1`).
- **Rule:** a feature mounts Elevated, Well, ScreenFrame, Button, Input or Badge, and never names a ladder or control recipe.
- **Enforced:** `design/no-restyle` limits what a caller writes on a kit part to placement. Nothing stops a feature naming a recipe on its own element.
- **Breaks:** 37 in 21 files: `control` 7, `control-field` 7, `recess` 5, `lift` 3, `edge-flat` 3, `lift-ink` 2, `lift-tint` 2, `surface-flow` 2, `steps-up` 2. 13 of the `control` and `control-field` uses are in `spawn/`. Others: `HubBand.svelte:356 lift lift-ink`, `SessionRow.svelte:592 recess`, `UsageMeter.svelte:884 lift lift-tint`.
- **Plan:** lint-rules.md `house/no-recipe-outside-kit`.

### L5 A recess is the level below, with its sunk shadow

- **Where:**
  - his ruling of 2026-12-09: "it should always be the current level - 1, with the proper shadow to visually indicate that it's sunk, depending on level" (theme.css:1155, :1557);
  - pin 84: every code well sinks a step (042280dd70).
- **Rule:** `recess`, `code-well` and `control-sunk` are the only ways down.
- **Enforced:** the recipes.
- **Breaks:** 6 `shadow-(--sunk)` laid by hand in `graph/tune/` (TuneInkPicker:328,458 and others).
- **Plan:** the shadow sweep below (L7).

### L6 Every edge is a ring over a contact shadow

- **Where:** his pick on the edge sheet, 2026-11-30 (25acb2f18f): "the way we did it originally was with a ring that blended with the shadow" (theme.css:851). Pins on the board the same day: "did you pile on many fixes… this can nuke the performance" (one layer each).
- **Rule:** never a border over a shadow, and no line drawn inside a piece's top. A control keeps a transparent 1px border, which forced colours draw.
- **Enforced:** `house/no-border-over-lift` (004bbc6232).
- **Breaks:** 0. The rule found 2 (TuneShadowPicker's two shadow swatches, onto `inset-ring` by border-to-ring.ts); the eight graph/tune swatches counted here had gone onto the ladder in the shadow sweep, and icon-tile's dashed empty tile draws no shadow.

### L7 Shadows on the agreed ladder

- **Where:**
  - his pin 61 (tiered overhead shadows) and the Rebuilt v2 pick (L1);
  - "even the raised chip icons have a shadow that doesn't match what we agreed on" (2026-12-10, `1fea7e24#7831d447`).
- **Rule:** a shadow per level for every piece, from the ladder's tokens (`--lift-shadow`, `--float-shadow`, `--sunk`, `--edge-*`).
- **Enforced:** nothing yet.
- **In progress:** [Every shadow on the agreed ladder](cawco:session/c10248cc-2fa8-4580-b89a-e00d52c6aeeb). What it holds:
  - 11 shadow utilities in feature code;
  - 6 `box-shadow:` in design.css and app.css;
  - 4 `drop-shadow()` in design.css.

### L8 A float stands two steps up, in the top layer

- **Where:** the design line (e48b1928f8): "every float rendered where it opens, in the top layer".
- **Rule:**
  - A popover, menu, dialog, sheet, drawer or toast takes `surface`, two steps above where it opened.
  - The page has four layers: `bar`, `sheet`, `float` and `top`.
- **Enforced:** the `surface` recipe and ui/top-layer.
- **Breaks:**
  - 8 `z-10`, `z-20` or `z-40` (HubBand:328, Shell:1981, DecisionPage:386, ProjectConversation:791, ViewBar:147, Composer:922, GraphBench:565,655);
  - 3 `--z` sums (EdgePull:50, ScreenEdges:131,141).
- **Plan:** lint-rules.md `house/z-layer`.

### L9 A glass stands on its surface's next step

- **Where:** his pin on a sheet's Close: "why is this grey instead of just 1 level up" (a925a7edb0).
- **Enforced:** `glass-ground`.
- **Breaks:** 0 found outside L3.

### L10 A badge stands one step up, tinted

- **Where:**
  - "A badge stands one step above whatever surface it is in" (26d256312c, his word on Badge);
  - "Badges stay tinted", his pick on ask_059dd3bb (7908c69331);
  - a status's solid tile has a neutral ring, never one of its own colour (pins 110 and 113, theme.css:1139);
  - a key on a tooltip is "the single elevated style as the badges" (2358b4a20f).
- **Enforced:** the kit's Badge, `lift-tint` and `lift-solid`.
- **Breaks:** 0 found; feature uses of `lift-tint` count under L4.

### L11 A tooltip is the page's scheme, one level up, one bubble

- **Where:**
  - "the same light on light, dark on dark, just 1 level elevated" (19ecddf197);
  - "a simple tooltip bubble shape" (theme.css:1042);
  - "where is the tooltip's triangle" (0113684f57).
- **Enforced:** the kit's Tip and `house/tooltip-provider-at-root`.
- **Breaks:** 0.

### L12 A segmented control is a recessed track with its pick lifted

- **Where:** pin 100 (b8732a5867, 2026-11-30). It replaces the Liquid Glass lens of 2026-11-24 (1ee196a964).
- **Enforced:** the kit.
- **Breaks:** 0 found.

### L13 The scrim never blurs

- **Where:** ask_48570681, 2026-11-28 (114ed64d9a).
- **Enforced:** `--scrim-blur` is gone, and dialog-overlay is `bg-veil`.
- **Breaks:** 0.

### L14 Flexoki's dark tones stay as they ship

- **Where:** the owner's rule quoted in flexoki-dark-check.ts.
- **Enforced:** `flexoki-dark-check`.
- **Breaks:** 0.

## On/off keys

### K1 Every on/off pick is a key

- **Where:** his pick on ask_e614e7f6, on his pin of the checkbox (5bf57de133, 2026-12-10).
- **Rule:**
  - Off, it stands a step above its surface.
  - On, it is pressed a step below it, filled with the accent.
  - The press animates between the two.
  - The off ring is the strong edge ink, at 3:1 (5e5a210491).
  - The switch is untouched.
- **Enforced:** the kit's `pick-key` (Checkbox, an option's marks), and token-contrast-check's pick-key pairs.
- **Breaks:** `connect/ReachStep.svelte:578` `<input type="radio">`.
- **Plan:** lint-rules.md `house/no-native-pick`.

## Colour

### C1 Colour is two layers

- **Where:**
  - his pick, 2026-11-24, after Emil Kowalski's post on primitives and semantic tokens (theme.css:9);
  - "flexoki without the yellowish base color", 2026-11-23 (flexoki-roles.ts).
- **Rule:** the palette's raw steps stand outside `@theme`, and a component names only a role.
- **Enforced:** a palette step has no utility.
- **Breaks:** 0 reads of a palette step in a component.

### C2 A colour laid at a share is a role of its own

- **Where:**
  - DESIGN.md System;
  - "you're still handrolling tokens, unacceptable" (2026-12-09), which brought the rule.
- **Enforced:** `house/no-color-share` over classes and over every `color-mix()` a component's strings write; no-raw-css-values.grit over a stylesheet's `color-mix()` outside `src/lib/tokens/`.
- **Breaks:**
  - 30 classes: 14 match a role and 16 have none (person-reads.md);
  - `color-mix()`: 12 → 0 (scripts/codemods/mixes-to-roles.ts): the foot fades read the ladder's `--ground-clear`, figure.ts's pulse fades to `transparent` as its track rests, and the sheets' mixes are theme.css roles.
- **Plan:** codemods.md `shares-to-roles.ts`, and lint-rules.md's extension over `color-mix()`.

### C3 A status hue says a state; a label hue tells things apart

- **Where:**
  - DESIGN.md (Colour, focus and type);
  - needs is yellow, apart from Claude's orange (his pick of 2026-11-30, theme.css:410);
  - the legacy hue names stay "until the app moves onto the roles (owner, 2026-11-24: the design system first, the app after)" (theme.css:513).
- **Enforced:** nothing.
- **Breaks:**
  - 131 legacy hue classes in 74 files (red 58, orange 41, green 27, cyan 5), e.g. `ContextMeter.svelte:145 text-red`, `HarnessBlock.svelte:152 text-orange`;
  - 46 `var(--color-<hue>)` in 18 files (`tasks/stage-look.ts`, `project/new-project.ts`, `spawn/NewSessionForm.svelte`).
- **Plan:** lint-rules.md `house/status-role`, with `hue-to-role.ts`.

### C5 Coral is the act: one primary per surface

- **Where:**
  - DESIGN.md: "one `primary` button per surface, on the act the surface is for";
  - "A button's look comes from its role" (860cc033af, 2026-12-03);
  - a destructive button is red ink, never filled at rest (263dbc0e17).
- **Enforced:** a type plus the lint rule. Button has no `primary` variant; it draws the primary only through a claim, `primary={claimPrimary()}`, a branded type nothing else makes (ui/button primary-claim.ts), so a primary written any other way is a type error. Which act holds the claim is written where the Button is: a list whose rows each carry the act hands it to one row (`index === 0`, or the row whose key is the act's), a step-down passes none while the act it yields to stands (SectionFrame's `actBelow`, Home's Start session under first run). The lint rule `house/one-primary` (scripts/lint/design/one-primary.mjs) reports a component whose template can show two claims at once on one surface, or one in each row of an `{#each}`; exclusive branches (`{#if}`/`{:else}`, a `? :`, one discriminant's two values) count as one, and each kit layer's content and each house part that draws on a surface of its own (New Session's popovers, a side panel, Caw's panel, the lightbox, a pane) starts a surface. A surface drawn by two files is out of a per-file rule's reach: there the parent hands the child its claim, or none. An ask is a surface of its own: its two answers (`ui/act-row`) claim the primary themselves, one for each ask in a list.
- **Breaks:** 0 `variant="primary"` (114 in 81 files, scripts/codemods/one-primary.ts), and every primary the type check then named by hand (29 sites: ternaries, a variant handed through a prop, the empty state's look, the update toast). Of the 19 files that drew two or more, the readings are in person-reads.md.

### C6 Focus is the coral edge and its halo; a field shows its caret

- **Where:** his picks of 2026-11-24 (e570cacd00, theme.css:1614), and the Caret Rule.
- **Enforced:** the kit's `focus-halo`, `focus-halo-within` and `focus-fill`, and the field recipe.
- **Breaks:** 97 focus classes by hand in 25 feature files. About 20 sites write `focus-visible:outline-2 outline-accent outline-solid outline-offset-2` (AccountListRow:111, FolderMenu:134), and 6 write `focus:border-accent`.
- **Plan:** lint-rules.md `house/focus-by-recipe`.

### C7 Text and marks hold their contrast at every level

- **Enforced:** `token-contrast-check`.
- **Breaks:** 0 beyond the 17 dark pairs the Rebuilt v2 report named as known (`1fea7e24#c000d1eb`).

## Type

### T1 The house faces

- **Where:** the design line (e48b1928f8): "Source Sans 3 with Source Code Pro are the house faces, and the Font menu picks among the three sets the owner kept". This replaces Atkinson Hyperlegible Next (95ce71862a) and Geist (4d73620f01). The Nunito wordmark is in CLAUDE.md.
- **Enforced:** `house-faces.ts --check` keeps the faces' files current. Nothing refuses a literal family.
- **Breaks:** 0. Every `font-family` in the sheets reads a `--font-*` token.

### T2 Two weights, never above 500

- **Where:** The 500 Ceiling Rule; DESIGN.md System.
- **Enforced:** `tailwind-draws-check` refuses `font-semibold` and `font-bold`, since the theme declares neither.
- **Breaks:** 0.

### T3 Text takes a role; four sizes from one body

- **Where:**
  - "10 trillion tokens and 10 trillion text sizes, this is incoherence of the incoherent" (2026-11-23, `86084a4c#6dde23e7`);
  - his go on Butterick's screen sizes, 16 on a desk and 17 on a phone (2026-12-10, a4713b0175, theme.css:593);
  - code leads 20 at 13 (d3ddff4777).
- **Rule:** six roles (`type-meta`, `type-code`, `type-body`, `type-label`, `type-title`, `type-kpi`), and nobody picks a size.
- **Enforced:** `tailwind-draws-check` refuses a fifth size. Nothing refuses a bare size.
- **Breaks:**
  - 37 bare `text-sm|base|lg|xl` (FleetFault 20, MemoryDocs 2, the kit's thinking-indicator and thinking-steps 2 each);
  - 78 bare `leading-*` in 58 files.
- **Open, not decided:** his question "isn't text lower than 14px not allowed on mobiles or not good? hig?" (2026-12-10, `1fea7e24#27469ef2`) has no decision on record. `sm` stays 13.
- **Plan:** lint-rules.md `house/type-role`, and a rerun of `type-roles.ts`.

### T4 The mono face comes with the code role

- **Where:** the tool row's path (2026-12-06, mono-face.mjs).
- **Enforced:** `house/mono-in-code-role` over feature code's classes, as the house's other class rules read it (the kit and the board's foundations draw the system, and their specimens show a face as a sample: the board's type specimen, the kit skeleton's Braille rows), with no suppression; and its grit twin `scripts/lint/mono-in-code-role.grit` over the stylesheets (e195dfab06).
- **Breaks:** 0. The twin found 5 (design.css's code and pre, prose code and `mono-figure`, app.css's event time, photoswipe.css's path), each onto the code role or gone with `mono-figure`.

### T5 Markdown takes the house's type from the typography plugin's configuration

- **Where:** 2ea6481ad1.
- **Enforced:** the plugin configuration.
- **Breaks:** not measured. app.css still sets `font-size: var(--text-*)` at :324, :442, :470, :476, :493 and :525, and whether these are the reply rules the commit removed needs a read.

### T6 Key symbols draw in the house face, through the kit's key

- **Where:**
  - the design line merge (74c28725a2), "the house-face key symbols";
  - his verdict on the four icon sets offered for keys: "these 4 all look terrible at small sizes" (`1fea7e24#ef720791`).
- **Enforced:** ui/kbd `key-face` and `key-glyph`.
- **Breaks:** 6 raw `<kbd>` in `find/Finder.svelte:1119-1124`.
- **Plan:** lint-rules.md `house/kbd-from-kit`.

## Icons

### I1 Every icon draws at 16, 20 or 24

- **Where:** "many icons are drawn in non standard sizes" (2026-12-07, icon-size.mjs).
- **Enforced:** `house/icon-size`, and the run of `icon-scale.ts`.
- **Breaks:** 0.

### I2 Icons never scale

- **Where:**
  - 2026-11-24 (93b8f52ab6, d1ab2ea03b: a swap slides sideways with a fade);
  - project rule L-90b923, "Icons never scale in";
  - the design-system-audit page's card on the icon hand-over cites it.
- **Enforced:** nothing.
- **Breaks:** 0 found; `icon-swap` slides and fades.
- **Conflict:** the icon-swap-and-morph page's pick reads "A clean crossfade: The old icon shrinks and fades while the new one grows in". This needs his word before a rule is written (decisions-ledger.md).

### I3 Duotone when small, linear in a bar

- **Where:** "actually duotone looks better when small" (4a24ce82fb, 2026-11-30); the filter funnel is drawn in line beside the sort glyph (parts-review-calls, 2026-12-10).
- **Enforced:** `house/icon-cut` (833291dcc0): a `…Linear` icon outside a bar part's items, and a duotone inside one, are refused; FilterMenu's funnel is the named exception.
- **Breaks:** 0. The rule found 6, where 4 were listed here: RailToggle, graph/tune TuneScope, TuneFace and TuneFoot, and two the list missed: MachinesChip's Add machine row (imported under another name) and TasksEnter's open-the-target action (an icon handed as a value).

### I4 A state is a glyph: dot-matrix marks for live, waiting and status

- **Where:**
  - his pick on artifact 5b3d81ce, pin 69 (6e70ae84c2);
  - "always prefer the visual indicators rather than the badges" (51d6ab3c51);
  - "Glyphs for every state" on chips (parts-calls, 2026-12-10);
  - a row's state stands as a badge at its own width on the row's end edge: "stick with right aligned" (d7d1c0b702).
- **Enforced:** the kit's LiveDot, Spinner and status glyphs.
- **Breaks:** 0 `animate-spin`, and 0 spinner icons.

## Spacing and lengths

### S1 Every length is a token or the number scale; rhythm stands on the steps

- **Where:**
  - DESIGN.md System: "rhythm `p/m/gap/space` stays on `space-*`. Never write `±1px` / `±2px` spacing arithmetic";
  - "you're still handrolling tokens, unacceptable" (2026-12-09);
  - pin 43, "we make primitives and we compose them".
- **Enforced:**
  - `house/no-raw-class-values` and `no-raw-css-values.grit`, against literals;
  - `house/no-arbitrary-length`, held at 810;
  - `house/no-style-sums`, held at 360.
- **Breaks:**
  - the 1,170 held;
  - 106 rhythm utilities on the number scale (`gap-2` 14, `px-3` 14, `px-4` 10, `gap-1.5` 7), in PeekPane 29, ContextMeter 16 and the kit's sidebar.
- **Plan:** codemods.md `lengths-to-tokens.ts`, and lint-rules.md `house/rhythm-steps`.

### S2 A field keeps 8px between its words and its glyph

- **Where:** design-system-open-looks, "8px everywhere" (ed5b3ff759).
- **Enforced:** `--spacing-field-glyph`.
- **Breaks:** not measured. A field's gap is the kit's.

### S3 An option tile's rooms

- **Where:** his pick on the picture tiles (c56d216d31): padding 8, name to note 4, drawing to name 16. Also a Preview frame's padding of 8 (theme.css:315).
- **Enforced:** the `--spacing-tile-*` tokens.
- **Breaks:** 0.

### S5 A control's tap area is the hitbox package, sized by our rule

- **Where:** his pick of 2026-11-24, "Package, sized by our rule" (321f62f218, design.css:19). The same day's audit card "Our rule alone" (df061d853f) was reopened, and his answer kept the package.
- **Enforced:** nothing.
- **Breaks:** 62 uses of the old `touch-hit` (43) and `pointer-hit` (19), which draw their own `::after` (design.css:2974, 2986), beside 23 `hitbox` uses.
- **Plan:** lint-rules.md `house/hit-area`.

## Radii

### R1 Five radii; nested corners by tailwind-super-corners

- **Where:**
  - DESIGN.md System (`xs` 4, `sm` 8, `lg` 12, `xl` 16, `pill`);
  - "use this for all" (2026-11-24, design.css:25);
  - the design-system-audit page, "super-corners, ends marked": "Our corner helpers deleted".
- **Enforced:** `tailwind-draws-check` refuses a radius the theme does not name; `house/one-corner-system` refuses the house's old corner helpers, a radius worked out by hand and `rounded-full`, in classes and in theme.css's radius tokens.
- **Breaks:** 0. The helpers, the hand radii in classes and the `rounded-full`s were drained with the rule (corners.ts); the last 8, radii worked out by hand in theme.css (the segmented control's and the fluid tabs' `--radius-*-shape`), went onto tailwind-super-corners (cd779f9be8).

## Motion

### M1 Durations and curves are tokens

- **Where:** DESIGN.md Motion, the Frequency, Fast Exit and House Helper rules.
- **Enforced:**
  - `house/no-raw-motion` and `no-raw-motion.grit`;
  - `house/no-raw-duration-read`;
  - `house/no-clip-with-move`.
- **Breaks:** 0.

### M2 CSS before script; each kind of motion has its house helper

- **Where:**
  - "did you really use js to do this?" (939ec1076f);
  - "USE A PROPER REUSABLE ACCORDION" (57ac38d6eb);
  - the design-system-audit page: one CSS path for a glyph's hand-over, one rounded highlight box, torph as published.
- **Enforced:** `house/no-dimension-binding`, `house/no-render-dom-read` and `house/typed-property-read` hold the script half.
- **Breaks:** not counted by this ledger.

### M3 A value used once lives in its component; a shared one is a theme utility

- **Where:** the design-system-audit page, "In the component, shared ones in the theme".
- **Enforced:** nothing.
- **Breaks:** 15 global `@utility animate-*` used in one file or none:
  - `animate-cell-swap`, `animate-mark-in`, `animate-mention-tip-in`, `animate-ns-pop-out`, `animate-rail-label-in`;
  - `animate-sketch-out`, `animate-sketch-sweep`, `animate-sketch-sweep-back`;
  - `animate-thinking-circle`, `animate-thinking-lemniscate`, `animate-thinking-word`, `animate-tip-in`;
  - `animate-wave-arrive`, `animate-wave-breathe`, `animate-wave-draw`.
- **Plan:** a check beside `utility-names-check.ts` that counts each house `@utility`'s readers and refuses one with fewer than two. The codemod moves each one's keyframes into its one reader's `<style>`.

### M4 A hover and a press are the control's layer

- **Where:**
  - theme.css `control`, "A control writes none of these itself" (the owner's pick, 2026-11-24, animation performance);
  - his pins on the hover highlight (theme.css:1397, :1485, :1756).
- **Enforced:** `design/no-restyle` on kit parts only.
- **Breaks:** 66 `hover:`, `active:` and `can-hover:` fills in 39 feature files: `hover:bg-ui` 57, `bg-ui-2` 6, `bg-tx` 2. SessionRow has 8 and MachinesList 4.
- **Plan:** lint-rules.md `house/no-hand-control-layer`.

## Components

### P1 The kit's one chip

- **Where:** the design line (e48b1928f8).
- **Enforced:** `house/one-chip` (scripts/lint/design/one-chip.mjs): a component named a chip draws the kit's chip, read from its imports, followed through its own components, and its markup; feature code writes none of the chip's pieces.
- **Breaks:** 0. Of the 5 listed, the rule found 3: PickerChip and ReferenceChip were already the kit chip. RolloutChip's state chip is ui/chip's `state`; NeedsYouChip is NeedsYouFilter and SessionsChip is SessionsCount, being no chips (person-reads.md has each reading). Their 4 hand hovers and presses (ProjectChip, SessionsCount, AttachmentChips, SuggestionChipRow) are the kit's.

### P2 Where Close stands

- **Where:**
  - ask_f57d6d31 (d514805051, 2026-11-30): "the one glass Close stands last";
  - then title-bars-close (2026-12-10): a single-view sheet's Close at the leading edge, after Apple's Sheets page, while the plan card and the delegate shelf keep a trailing Close.
- **Enforced:** the kit's LayerClose.
- **Breaks:**
  - DESIGN.md (Alignment) still says Close is "last on its header line's trailing end";
  - the kit sheet and drawer heads and New session's sheet are what the 2026-12-10 pick moves.
- **Plan:** an owner call (decisions-ledger.md), then the kit change the page names.

### P3 The only card inside a card is the stat tile's well; a table's rows are parted by a rule

- **Where:** DESIGN.md Alignment; parts-calls, 2026-12-10.
- **Enforced:** nothing.
- **Breaks:** not measured. A rule would need to read nested Elevated parts.

### P4 An empty state stands by one measure

- **Where:** his pick, One measure, on the Empty state placement graph (50e9c1adfc).
- **Enforced:** the kit's EmptyState.
- **Breaks:** 0 found.

### P5 Smaller kit picks, each held by its component

Each needs no rule beyond the kit owning the piece:

- a toast leads with the kit's icon tile (c7cf813a77), and its glyph is the thing it is about ("the joined the fleet message should show an icon of the device that joined", design-system-open-looks);
- a menu marks its end rows (899ba407f6);
- the mark box's even room (931b2069ab);
- a skeleton through SkeletonOf, with bones captured at build (f575f5be4e and the audit page);
- a sheet's grabber a `space-2` clear (09cf69bd1d);
- a delegate chip fits its title to a cap, with no needs-you tone (parts-review-calls, e48b1928f8);
- a reply's block keeps its acts beside it at every width (parts-calls).

## Words

### W1 Facts are never joined by a glyph

- **Where:** DESIGN.md Words.
- **Enforced:** `house/no-separator-glyph`.
- **Breaks:** 0.

### W2 The product's words

- **Where:**
  - DESIGN.md Words;
  - the parts-review-calls copy picks: cut "No agent sees a password.", "Note for Claude Code…" on a browser ask, cut a past answer's keycap, drop the project name in a head when it is this one.
- **Enforced:** words live in `packages/core/src/words`. This ledger did not read the words checks.
- **Breaks:** not counted. This ledger is about the look.
