# Design decisions ledger

Every decision the owner made for CawCo's look and kit, what holds each in code today, where the code still breaks it, and the plan that makes each one a lint rule or a type with its breaks drained to zero.

Read at `origin/cawco/design-line` 74c28725a2 (2026-12-10). Counts are from `apps/dashboard/src` (the kit `lib/components/ui`, the components `lib/cawco`, `lib/components/features`, the board `lib/design-board`, `routes`), read through the design lint's own class reader (`scripts/lint/design/classes.mjs` `sitesOf`) and its held rules' finders. The held rules' total matches `held.json` exactly: 1,205.

## Where to read

- [ledger/decisions.md](ledger/decisions.md): each decision, where he made it, the rule in his words, what enforces it, and its breaks with counts and file:lines. Read it before changing the look of anything.
- [ledger/codemods.md](ledger/codemods.md): the drain. One codemod per rule, each with its patterns, value → token map, snapping rule, and what no token fits. This is what gets dispatched.
- [ledger/lint-rules.md](ledger/lint-rules.md): the rule or type for each decision nothing enforces yet, with what it matches and its planted fixture.
- [ledger/person-reads.md](ledger/person-reads.md): only what no codemod can decide, by file:line.

## The count per decision

`held` means a rule holds it but `held.json` still carries old findings. `none` means nothing in code refuses a new break.

| Decision | Enforced by | Breaks now |
| --- | --- | --- |
| L1 Surface ladder is Rebuilt v2 | tokens.ts output, token-contrast-check, flexoki-dark-check | see L3 |
| L2 A level is CSS alone | `house/no-level-by-hand` (held) | 5 |
| L3 A piece takes its ground from where it stands | `house/no-hand-ground` and `no-hand-ground.grit`, in every file but the token sheets (the ladder's `ground-here`, `ground-below`, `ground-above` and its colour tokens the ways) | 0 (175 in feature code by `grounds-to-ladder.ts`; 156 in the kit, the board, the sheets and the strings by `grounds-everywhere.ts`; both sorted in person-reads.md) |
| L4 Feature code names no surface recipe | `house/no-recipe-outside-kit` | 49 (37, plus the 6 hand pickers' fields the grounds sweep put on `control control-field`) |
| L5 A recess is the level below, with its sunk shadow | `recess`, `code-well`, `control-sunk` recipes | 6 hand `shadow-(--sunk)` (shadow sweep) |
| L6 Edge: a ring over a contact shadow, never a border over a shadow | `house/no-border-over-lift` | 0 (found 2) |
| L7 Shadows on the agreed ladder | none yet | in progress: [Every shadow on the agreed ladder](cawco:session/c10248cc-2fa8-4580-b89a-e00d52c6aeeb) |
| L8 Floats stand two steps up, in the top layer | `surface` recipe, ui/top-layer | 8 `z-10`+ and 3 `--z` sums |
| L9 to L14 Glass, badge, tooltip, segmented, scrim, dark tones | kit recipes, `flexoki-dark-check` | 0 found |
| K1 Every on/off pick is a key | kit `pick-key` | 1 native radio |
| C1 Two colour layers | palette outside `@theme` | 0 |
| C2 A colour at a share is a role | `house/no-color-share` (classes and `color-mix()`), no-raw-css-values.grit (`color-mix()` in sheets) | 30 classes, 0 `color-mix()` |
| C3 Status hues mean state, labels mean identity | none | 131 legacy hue classes in 74 files, 46 `var(--color-<hue>)` |
| C5 One primary per surface | A type (`primary={claimPrimary()}`) plus the lint rule `house/one-primary` | 0 `variant="primary"` (was 114 in 81 files) |
| C6 Focus is the coral edge and halo; a field shows its caret | kit `focus-halo`, `focus-fill`, field recipe | 97 focus classes by hand in 25 files |
| T1 House faces and font sets | `house-faces --check` | 0 |
| T2 Two weights, never above 500 | `tailwind-draws-check` | 0 |
| T3 Text takes a role, four sizes | `tailwind-draws-check` (no fifth size draws) | 37 bare `text-*`, 78 bare `leading-*` |
| T4 Mono comes with the code role | `house/mono-in-code-role`, `mono-in-code-role.grit` | 0 (found 5) |
| T6 Key symbols through the kit's key | none | 6 raw `<kbd>` |
| I1 Icons on 16 / 20 / 24 | `house/icon-size` | 0 |
| I2 Icons never scale | none | 0 found; one decision page contradicts it |
| I3 Duotone when small, linear in a bar | `house/icon-cut` | 0 (found 6) |
| I4 State is a dot-matrix glyph | none | 0 spinners |
| S1 Lengths are tokens, rhythm on the steps | `no-raw-class-values`, `no-raw-css-values.grit`, `no-arbitrary-length` (held), `no-style-sums` (held) | 810 + 360 held, 106 rhythm off the steps |
| S5 Tap areas: the package, sized by our rule | none | 62 old `touch-hit` / `pointer-hit` |
| R1 Five radii, concentric by super-corners | `tailwind-draws-check`, `house/one-corner-system`, `concentric-by-library.grit` | 0 (the last 8, in theme.css) |
| M1 Motion on the tokens | `house/no-raw-motion`, `no-raw-motion.grit` | 0 |
| M3 A one-file animation lives in its component | none | 15 global `animate-*` used once or never |
| M4 Hover and press are the control's layer | `house/no-hand-control-layer` (with grounds a state scopes) | 58 (89; 27 drained by `layers-to-kit.ts`, 4 by the chip drain; the rest named in person-reads.md) |
| P1 The kit's one chip | `house/one-chip` | 0 (found 3) |
| P2 Close in dialogs, sheets and drawers | kit `LayerClose` | 0; DESIGN.md says it (the owner's yes, 2026-12-10) |
| W1 No separator glyphs | `house/no-separator-glyph` | 0 |

`bun scripts/lint/golar-lint.ts` on this commit: "every rule found its planted mistakes (107) and nothing else", so every unheld design rule stands at zero.

## The plan, in order

1. **Codemods for the held rules**, one per rule, each run over the whole dashboard with a dry run first ([codemods.md](ledger/codemods.md)):
   - `lengths-to-tokens.ts` for `no-arbitrary-length` and `no-style-sums` together, since a sum is the definition that a var read consumes. Of the 1,170:
     - about 130 map straight to an existing utility;
     - about 330 are static sums of tokens, which it folds onto the number scale (one file) or declares once in `theme.css` under the name the code already gives them (several files);
     - about 470 are lengths measured or chosen at run time, which the rules gain an exception for;
     - about 45 pass one token into a kit part's variable;
     - about 150 go to a person or a rules card.
   - `shares-to-roles.ts` for `no-color-share`: 14 of 30 map to existing roles.
   - `no-level-by-hand`'s 5 go to a kit `PaneRoot`, by hand.
2. **New rules with their own codemods** for the decisions nothing enforces ([lint-rules.md](ledger/lint-rules.md)). Each comes with its count seeded in `held.json` and its codemod in the same commit:
   - `hit-area.ts`: 62 → 0.
   - `hue-to-role.ts`: 131 → 41 left for a person to read.
   - `focus-to-recipe.ts`: about 20 sites → `focus-halo`.
   - `corners.ts`: 16 → 0.
   - `rhythm-steps.ts`: 106 → 3.
   - `type-roles.ts`: rerun.
   - `kbd-from-kit.ts`: 6 → 0.
3. **Person reads** ([person-reads.md](ledger/person-reads.md)): 421 lines. Most of them are the 175 hand-painted grounds, which need a person to pick the recipe once per kind of piece; the codemod then applies each pick.

## Owner calls this ledger found

These need his word before their rule can be written:

- **Icons never scale vs. the icon swap pick.** The project rule says "Icons never scale in" (L-90b923; the owner, 2026-11-24, 93b8f52ab6). The icon-swap-and-morph page's pick reads "The old icon shrinks and fades while the new one grows in." The code slides and fades, with no scale.
- **Where Close stands on a sheet.** On 2026-12-10 the title-bars-close page picked "Close at the leading edge" for a single-view sheet. DESIGN.md (Alignment) still says Close is "last on its header line's trailing end", from ask_f57d6d31 (2026-11-30). DESIGN.md needs the change his pick names.
- **Rule scope for kit arbitrary values.** In the kit, `no-arbitrary-length` refuses every arbitrary value, including 79 that are no length: grid templates, transitions, clip paths, transforms and keywords. Either each one gets a named utility, or the rule narrows to lengths and colours. This is a rules card.
- **New colour roles.** 16 colour shares have no role (person-reads). Each needs a new role named in `theme.css` or another existing role.
