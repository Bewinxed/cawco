# Rules for the decisions nothing enforces

Each rule is a Golar design rule in `scripts/lint/design/` (`FIND` in `index.mjs`). A rule over stylesheets is a Biome grit rule in `scripts/lint/`.

Each rule plants its mistakes in a fixture under `scripts/lint/fixtures/design/`. `bun scripts/lint/golar-lint.ts` fails unless every rule finds its planted mistakes and nothing else.

A rule that lands with breaks still in the code seeds them in `held.json` (`bun run lint:held -- --seed`), is added to `HELD_RULES`, and drains through its codemod in the same commit or the next. Counts are at 74c28725a2.

"Feature code" below is every file under `src/` outside the kit (`src/lib/components/ui/`), `src/lib/tokens/` and the board's foundation sections (`src/lib/design-board/`), which draw the system itself.

## house/no-hand-ground (L3: 175 → 0 in feature code, then 156 → 0 everywhere)

**Matches:** in every file but the token sheets, a ground painted by hand: the page's ground roles in any utility that paints (`bg-bg`, `ring-bg-2`, `to-bg`, `text-bg`, with or without a share), the ladder's grounds read through an arbitrary value (`bg-(--ground)`, `to-(--surface-ground)`, `bg-[var(--ground-up)]`), the ladder's colour tokens as a fill (`bg-ground-here`), read from every string the file writes (a class list, a fade's `tint`, a helper's returned string, a map of classes); and `--color-bg` / `--color-bg-2` in any string (an inline style, a style directive, a script's style object). In feature code a ground a state scopes (a state variant, a branch a condition picks, a class directive) is `house/no-hand-control-layer`'s; a pseudo-element (`before:`) is no state. Its stylesheet twin, `scripts/lint/no-hand-ground.grit`, refuses `var(--color-bg)`, `var(--color-bg-2)` and an `@apply` of a hand ground in every stylesheet and `<style>` of the dashboard (its fixtures under `scripts/lint/fixtures/biome/no-hand-ground/`).

**Message:** "A piece takes its ground from where it stands: a recess is the kit's Well, a card its Elevated, a ground its surface already paints takes no class, and what must hide what lies under it on its own level is `ground-here`."

**Fixture:** `planted-house-classes.svelte`: `rounded-sm bg-bg-2 p-space-3`, a dot's `ring-bg-2`, a fade's `to-bg` and `before:to-(--surface-ground)`, `bg-(--ground-up)`, `bg-ground-here` and `var(--color-bg…)` in style directives fail; `ground-here`, `ring-ground-here`, `from-ground-clear to-ground-here`, `ground-above` and `var(--ground)` pass.

**Drain:** person-reads.md, "Grounds painted by hand, sorted onto the ladder" (`scripts/codemods/grounds-to-ladder.ts`) and "Grounds the kit, the board, the sheets and the strings painted by hand" (`scripts/codemods/grounds-everywhere.ts`).

## house/no-hand-control-layer (M4: 66, written with 89)

**Matches:** in feature code, a `bg-*` class under a `hover:`, `active:`, `can-hover:` or `pressed` variant, an `active:scale-*`, and a ground a state scopes (house/no-hand-ground's state half). A hover or a press is the control surface's layer (theme.css `control`: "A control writes none of these itself").

**Fixture:**

```svelte
<button class="hover:bg-ui active:bg-ui-2">Open</button>
```

**Codemod:** `control-layer.ts` maps by what the element is:

- A `<button>` or `role="button"` with `hover:bg-ui` (± `active:bg-ui-2`) takes `control control-quiet`, the quiet look, and its fills go.
- A row (`<li>`, `role="row" | "option" | "menuitem"`) takes `row-fill` and `press-tint` (design.css), as the kit's rows do. In a list with a selected row it also takes `row-slot`, or its `li` does and the row `row-corners`, and the selected one says `data-row-lit`.

SessionRow (8), MachinesList (4) and the graph/tune pickers hold the most.

## house/no-recipe-outside-kit (L4: 37, written with 49)

**Matches:** in feature code, the ladder and control recipes by name:

- `surface`, `surface-flow`, `surface-step`, `surface-arrowed`, `lift`, `lift-tint`, `lift-solid`, `lift-ink`, `recess`, `code-well`, `glass-ground`, `tip`, `pick-key`;
- `edge-flat`, `edge-sunk`, `edge-field`, `edge-flow`, `edge-float`, `edge-ring`;
- `steps-up`, `steps-down`, `steps-float`;
- `control` and every `control-*` look.

Its message cites e3f4a9f604: "feature code names no surface utility".

**Fixture:**

```svelte
<span class="lift lift-ink ink-caution">…</span>
```

**Drain:** person-reads.md. Each becomes the kit part that draws it (a Badge for a lifted status, a Button or Input for `control*`, Elevated or Well for the rest). 13 of the `control` and `control-field` uses are in `spawn/`: New session's chips and fields.

## house/no-border-over-lift (L6: 9 listed, 2 found → 0)

**Matches:** one class list that carries a border colour that draws (a `border-<colour>` other than `transparent` or `current`) together with a lifted or shadowed recipe (`lift`, `recess`, `surface*`, `edge-*`, `control*`, `pick-key`, `tip`, or a `shadow-*` that is not `shadow-none`). A control's transparent 1px border, which keeps its layout and is what forced colours draw (theme.css `control`), passes.

**Fixture:**

```svelte
<div class="border border-ui lift">…</div>
```

**Drain:** by hand (9): eight graph/tune swatches that draw `border-ui-2` over a hand `shadow-(--sunk)`, which become the `recess` recipe, and icon-tile's dashed variant. A hairline rule with no shadow stays allowed: a table's rows are parted by a rule (the owner's pick, parts-calls, 2026-12-10).

## house/status-role (C3: 131 classes, 46 variables)

**Matches:**

- a class whose colour is a legacy hue name: `(text|bg|border|ring|fill|stroke|outline|decoration|from|to|via)-(red|orange|yellow|green|cyan|blue|purple)(/n)?`, never a `label-<hue>`;
- `var(--color-<hue>)` in script or style.

Theme.css:513 keeps these names "until the app moves onto the roles (owner, 2026-11-24: the design system first, the app after)". When the rule's count reaches zero, the aliases go from `theme.css` in the same commit.

**Fixture:**

```svelte
<span class="text-red">Failed</span>
```

**Codemod:** `hue-to-role.ts`, by the meaning theme.css gives each status.

| Hue | Becomes |
| --- | --- |
| `red` | `danger` (58: 56 `text-red`, `bg-red`, `bg-red/10`) |
| `green` | `success` (27) |
| `cyan` | `live` (5) |
| `orange` | to the person: `caution` if it warns, `needs` if it waits on you (yellow, apart from Claude's orange, the owner's pick of 2026-11-30). 41 lines in person-reads.md. |

- `bg-green/10` and `bg-red/10` are a status tint, so each becomes the status's tint role, `success` or `danger` at a share. That role must be added; it goes on the colour roles card in decisions-ledger.md.
- The 46 `var(--color-<hue>)` (orange 16, cyan 14, yellow 9, purple 3, blue 2, green 1, red 1) are mostly in `tasks/stage-look.ts`, `project/new-project.ts`, `spawn/NewSessionForm.svelte` and `routes/dev/bones`. Where a hue names a stage, a project or a column, it is identity, so it becomes `var(--color-label-<hue>)`. Where it says a state, it takes the status as above. The dry run lists each with its line.

## house/type-role (T3: 37 sizes, 78 leadings)

**Matches:** in feature code, `text-sm`, `text-base`, `text-lg` and `text-xl`, and `leading-*` other than `leading-none`.

**Message:** DESIGN.md, Colour, focus and type: "Text takes its role from what it does (`type-meta`, `type-code`, `type-body`, `type-label`, `type-title`, `type-kpi`)". The owner, 2026-11-23: "10 trillion tokens and 10 trillion text sizes, this is incoherence of the incoherent" (86084a4c#6dde23e7).

**Fixture:**

```svelte
<p class="text-sm leading-sm">…</p>
```

**Codemod:** `scripts/codemods/type-roles.ts` already exists. Rerun it and extend its map:

| Classes | Role |
| --- | --- |
| `text-sm leading-sm` | `type-meta` |
| `text-base` | `type-body`, or `type-label` with `font-medium` |
| `text-lg` | `type-title` |
| `text-xl` | `type-kpi` |

A bare `leading-*` next to a role is the role's own line, so it goes. FleetFault.svelte holds 20 of the 37 sizes.

## house/rhythm-steps (S1: 106)

**Matches:** a padding, margin, gap or space utility on Tailwind's number scale other than `0` and `px` (`gap-2`, `px-3`, `py-2.5`). DESIGN.md (System): "rhythm `p/m/gap/space` stays on `space-*`."

**Fixture:**

```svelte
<div class="flex gap-2 px-3">…</div>
```

**Codemod:** `rhythm-steps.ts` snaps by codemods.md step 7, with N×4px to the nearest step and a tie to the larger:

| From | To |
| --- | --- |
| 1, 0.5 | `space-1` |
| 1.5, 2 | `space-2` |
| 2.5, 3 | `space-3` |
| 3.5, 4 | `space-4` |
| 5, 6 | `space-6` |
| 7, 8 | `space-8` |

Past 8 goes to the person list (3). PeekPane (29), ContextMeter (16) and the kit's `sidebar/` hold most.

## house/z-layer (L8: 8 classes, 3 sums)

**Matches:**

- a `z-<n>` with n of 10 or more;
- a `--z` or `z-index` worked out in a style (`calc(var(--layer-top) + 10)`).

The page's stacking is four layers (DESIGN.md System: `bar`, `sheet`, `float`, `top`), and a float renders in the top layer. A small local order (`z-1` to `z-6`, 163) inside one component's own stacking context stays.

**Fixture:**

```svelte
<div class="fixed z-40">…</div>
```

**Drain:** by hand (11). Each becomes `z-(--layer-<name>)`, or the top layer:

- HubBand:328 `z-20`;
- Shell:1981 `data-leaving:z-10`;
- DecisionPage:386, ProjectConversation:791, ViewBar:147 and Composer:922 `z-40`;
- graph/bench GraphBench:565 `z-10` and :655 `z-20`;
- EdgePull:50 and ScreenEdges:131,141 `--z` sums.

## house/one-corner-system (R1: 16 helper uses, 15 radii by hand, 6 `rounded-full` → 0; then 8 hand radii in theme.css → 0)

**Matches:**

- the house's own corner helpers: `concentric-*`, `concentric-in`, `concentric-at`, `concentric-row`, `r-outer-*`, `r-inset-*`, `r-join-*`;
- any `rounded-(--x)` or `rounded-[…]`;
- `rounded-full`.

The design-system-audit page picked "super-corners, ends marked": "One library for every nested radius", "Our corner helpers deleted", citing the owner's "use this for all" (2026-11-24, design.css:25).

**Fixture:**

```svelte
<div class="concentric-in r-outer-sm"><span class="concentric-sm"></span></div>
```

**Codemod:** `corners.ts`:

| From | To |
| --- | --- |
| `concentric-in r-outer-<r> r-inset-<s>` on a container | `rounded-<r> p-<s>`, which tailwind-super-corners reads |
| `concentric-<r>` inside it | `sc-concentric-<r>` |
| `rounded-full` | `rounded-pill` (the house's fifth radius) |

When the count is zero, the helpers go from design.css. The 15 radii worked out by hand go to person-reads.md (CanvasGrip, segmented.ts, fluid-tabs, MemberFace, bar-card).

## house/hit-area (S5: 62)

**Matches:** `touch-hit`, `touch-hit-always` and `pointer-hit`. A control's tap area is @regular-ppl/hitbox, sized by our rule (design.css:19: "owner's pick 2026-11-24, kept on his answer of the same day, 'Package, sized by our rule'"). The old utilities draw a second `::after` of their own (design.css:2974, 2986), so there are two ways to make one area.

**Fixture:**

```svelte
<button class="touch-hit">x</button>
```

**Codemod:** `hit-area.ts`:

| From | To |
| --- | --- |
| `touch-hit` | `hitbox pointer-coarse:hitbox:touch-area` |
| `pointer-hit` | `hitbox pointer-fine:hitbox:pointer-area` |
| both on one element | `hitbox pointer-coarse:hitbox:touch-area pointer-fine:hitbox:pointer-area` |
| `touch-hit-always` | `hitbox hitbox:touch-area` |

`hit-gap-*` stay as they are, since the package's area reads them. 62 → 0, then `touch-hit` and `pointer-hit` go from design.css.

## house/focus-by-recipe (C6: 97 classes in 25 files)

**Matches:** in feature code, a `focus:`, `focus-visible:` or `focus-within:` variant on `outline-*`, `ring-*`, `border-*`, `shadow-*` or `bg-*`. Focus is the coral edge and its 3px halo (`focus-halo`), or a row's fill (`focus-fill`), and a text field shows its caret (the owner's picks, 2026-11-24, e570cacd00, theme.css:1614).

**Fixture:**

```svelte
<a class="focus-visible:outline-2 focus-visible:outline-accent">…</a>
```

**Codemod:** `focus-to-recipe.ts`:

- The set `focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-accent focus-visible:outline-offset-2` (and its `after:` form) becomes `focus-halo`. This is about 20 sites, AccountListRow:111 and FolderMenu:134 among them.
- `focus:border-accent` (6) is a field, which goes to the kit's Input. That is a person read, listed by the dry run.

## house/bar-item-from-kit

**Matches:** in feature code, a `Button` or a `<button>` inside a bar's box, by its `data-slot` (`top-bar`, `rail-toggle`, `strip-new`, `sidebar-brand-row`, `side-head`), or inside a snippet of the same file rendered there. Every control on a bar is the kit's BarItem (the owner's pin 44 on the session pane, 2026-12-17). A new bar's `data-slot` joins `BARS` in `scripts/lint/design/house-elements.mjs`.

## house/no-native-pick (K1: 1)

**Matches:** `<input type="checkbox">` and `<input type="radio">` in feature code. Every on/off pick is the kit's key (`pick-key`, the owner's pick ask_e614e7f6, 2026-12-10).

**Fixture:**

```svelte
<input type="radio" />
```

**Drain:** `connect/ReachStep.svelte:578`, by hand.

## house/kbd-from-kit (T6: 6)

**Matches:** a `<kbd>` element in feature code. A key's symbol draws through ui/kbd in the house face (`key-face`, `key-glyph`; the design line's house-face key symbols, 74c28725a2).

**Fixture:**

```svelte
<kbd>⌘</kbd>
```

**Codemod:** `kbd-from-kit.ts` turns a run of adjacent `<kbd>` into `<Kbd keys={[…]} />`. Its 6 are all in `find/Finder.svelte:1119-1124`.

## house/icon-cut (I3: 4 listed, 6 found → 0)

**Matches:**

- a `…Linear` icon outside a bar part (`ui/bar-glass`, BarItem);
- a duotone icon inside a bar part.

Small pieces draw Solar's bold duotone; only a bar's items keep the linear cut (the owner: "actually duotone looks better when small", 4a24ce82fb). One named exception: the filter menu's funnel, drawn in line beside the sort glyph (parts-review-calls, 2026-12-10).

**Fixture:** an `IconTuneLinear` in a plain `<button>`.

**Drain:** RailToggle, graph/tune TuneScope, TuneFace and TuneFoot, by hand.

## house/one-chip (P1: 5 listed, 3 found → 0)

**Matches:** in feature code, a component named a chip (`*Chip.svelte`, `*Chips.svelte`) that draws no kit chip: it imports nothing from ui/chip, gives no kit trigger a chip look (popover-trigger.svelte's looks drawn by `chipVariants`, read from the kit), and renders no component of its own that does (followed through its imports). Anywhere in feature code, the chip recipe's pieces written by hand: `chip-lead`, `chip-trail`, `chip-inline-room`, `rounded-chip-inline`, `data-chip`.

**Fixture:** `PlantedChip.svelte` renders a Button; `planted-one-chip.svelte` writes a hand lead and the chip's mark; `PlantedKitChip.svelte` and `PlantedWrappedChip.svelte` (which renders the former) pass.

**Drain:** person-reads.md (the five read). The kit chip gains `state` (RolloutChip's); `scripts/codemods/one-chip.ts` renames the two that are no chip (NeedsYouFilter, SessionsCount). The chips' 4 hand hovers and presses (house/no-hand-control-layer) are the kit's: `chipParts.remove`, the tray chip's wash, the kit's highlight.

## Mono face alone in a stylesheet (T4: 5 → 0)

`house/mono-in-code-role` reads classes only. Its grit twin, `scripts/lint/mono-in-code-role.grit`, refuses `font-family: var(--font-mono)` in a rule that does not also take the code role's size (`font: var(--type-code…)` or `@apply type-code`).

**Fixture:** `scripts/lint/fixtures/biome/` gains a rule setting the face alone.

**Drain:** design.css:610, :1438, :2188, app.css:1143 and lightbox/photoswipe.css:95, by hand.

## no-color-share over `color-mix()` (C2: 12 → 0)

Extend `house/no-color-share` to a `color-mix(` in a component's style strings, and `no-raw-css-values.grit` to `color-mix(` over a role outside `src/lib/tokens/`.

**Fixture:**

```svelte
<div style:--x={"color-mix(in oklch, var(--color-tx) 40%, transparent)"}>
```

**Drain:**

- FootFade's, SuggestionChips' and Composer's are the same foot fade: each runs from `--ground` to the ladder's `--ground-clear` (scripts/tokens.ts, at every level).
- accounts/figure.ts:379 mixed a lane's ink at 0% for the end of its pulse: it fades to `transparent`, as its track rests (a label's `-tint` would leave a faint ring on the last frame, which holds).
- The sheets' seven (design.css's suggestion tints and week arc, app.css's scrimmed edges and tab rim) are theme.css roles: `bg-suggest-tint`, `bg-suggest-tint-hover`, `arc-week`, `edge-under-scrim`, `tab-rim-ink`.
- Applied by scripts/codemods/mixes-to-roles.ts.

## One primary per surface (C5: 19 files, 114 `variant="primary"` → 0): a type plus the lint rule

- Button's `variant` has no `"primary"`; `buttonVariants` draws none.
- A Button draws the primary through `primary={claim}`, `const claim = claimPrimary()`: a branded `PrimaryClaim` only `claimPrimary` makes (ui/button primary-claim.ts; `primaryLook(claim)` for a toast's action, which sonner renders). A primary written any other way is a type error.
- Which act holds the claim is decided where the Button is written: a list whose rows each carry the act hands it to one row (`index === 0`, or `row.id === acting`); a step-down passes none while the act it yields to stands (SectionFrame's `actBelow` under a panel's empty or an open form, Home's phone Start session under first run's next step).
- `house/one-primary` (scripts/lint/design/one-primary.mjs) reports a claim that can stand at once with another on one surface, or in each row of an `{#each}` with nothing picking one row. Exclusive branches count as one: an `{#if}` and its `{:else}`, a `? :`'s branches, an `&&` and its negation, one discriminant's two values, an `{#await}`'s branches. A snippet stands where it is rendered. A kit layer's `Content` and the house parts that draw on a surface of their own (NsPopover, NsPopoverGroup, SideSurface, CawPanel, Lightbox, PaneLeaf) start a surface. Its reach is one file: a page and a child that each claim, and a claim a file is handed (a snippet's parameter, a prop), are out of it; there the parent hands the child its claim or none. It reads the product's surfaces; a states file's frames and the board's specimens are tooling (scripts/lint/design/feature-code.mjs).

**Codemods:** `scripts/codemods/one-primary.ts` rewrote each `variant="primary"` to a claim, with the readings of the surfaces that drew two at once (person-reads.md). `scripts/codemods/primary-without-seat.ts` took the seat out: `seat=` to `primary=` on Button and WriteTrigger, every `provideSeat()` and `<PrimarySurface>` gone, and each claim that yielded listed for its site to decide by hand.

## Shadows (L7): in progress

[Every shadow on the agreed ladder](cawco:session/c10248cc-2fa8-4580-b89a-e00d52c6aeeb) holds these:

- the 11 shadow utilities by hand in feature code (`shadow-(--sunk)` ×6 in graph/tune, `shadow-(--shadow-swatch)`, `shadow-(--seam-line)`, `shadow-(--swatch-on)`, `drop-shadow-near`);
- the 6 `box-shadow:` and 4 `drop-shadow()` in design.css and app.css.

Its rule belongs to that session.
