# The drain: one codemod per rule

Each codemod lives in `scripts/codemods/` and follows `icon-scale.ts`'s pattern:

- `bun scripts/codemods/<name>.ts --dry` writes nothing and prints, per pattern, `from -> to  count`, then the findings it left unmapped, with their file:line and the reason.
- Without `--dry`, it writes, and a second run changes nothing.
- It reads class lists through the lint's own reader (`scripts/lint/design/classes.mjs` `sitesOf`, `tailwind.mjs` `splitVariants`), so it sees exactly what the rule sees, variants kept on the class they came with.
- After a run, `bun run lint:held` lowers `held.json`. The run's commit holds the codemod, the rewrite, the lowered counts and any token it added to `theme.css`.

Each runs over the whole dashboard, one rule at a time. Counts below are this ledger's classifier at 74c28725a2; the dry run is the exact count.

## lengths-to-tokens.ts: `house/no-arbitrary-length` (810) and `house/no-style-sums` (360)

These are one codemod because they are one pattern seen from two ends. A sum is written where a variable is set (`style:--w="calc(var(--spacing) * 24)"`, a `no-style-sums` finding), and a utility reads that variable (`w-(--w)`, a `no-arbitrary-length` finding). Fixing the definition fixes its readers. The codemod pairs each reader with the definition on its own element first, then its component, then the file that sets it for its children.

It resolves every definition to a value first. A `const` it reads through, as `shadcn.mjs` `carriedText` does (`style:--tile-lead={rail ? TILE_LEAD : undefined}` reads `TILE_LEAD`'s string, about 28 such). A value built in script from run-time numbers it does not resolve. Then, in order:

### 1. A reader of a theme token by its variable (7)

`px-(--menu-text)`, `top-(--dot-off)`, `outline-offset-(--spacing-space-1)`.

- A `--spacing-X` token becomes its utility: `outline-offset-space-1`.
- A token outside the spacing namespace (`--menu-text`, `--menu-text-coarse`, `--dot-off`) moves into it in `theme.css` (`--spacing-menu-text`), so its utility exists: `px-menu-text`.
- Found at `menu-item/index.ts:56`, `dropdown-menu-label.svelte:6`, `TreeMark.svelte:301`, `Swatches.svelte:25`.

### 2. A definition that is one token (about 27 spacing, 8 other, 5 with a fallback)

`style:--cin-ctl="var(--spacing-control-md)"` with `h-(--cin-ctl)` becomes `h-control-md`, and the definition goes.

- A token outside spacing (`--float-foot`, `--leading-base`) takes step 1's move first.
- `var(--mark-size, var(--spacing-space-4))` (AskItems.svelte:50, a kit slot's default) becomes `size-(--mark-size)` and a `mark-size-space-4` on the slot's owner. With no owner, it stays as a measured exception (step 6).

### 3. A definition on the number scale (about 87: 44 sums, 43 readers)

`calc(var(--spacing) * N)`.

- On a size utility (`w h size min-* max-* basis inset top right bottom left start end translate-*`), it becomes `u-N`. DESIGN.md (System): "A size only one component needs is written in that component on Tailwind's number scale." `OutOfDate.svelte:155` `w-(--w)` with `--w: calc(var(--spacing) * 24)` becomes `w-24`, and :160 becomes `w-64`. Each reader pairs with its own element's definition.
- On a rhythm utility (`p* m* gap* space-*`), N snaps to a rhythm step (step 7).

### 4. A static sum of tokens (about 230)

`calc(…)`, `min()`, `max()` or `clamp()` over theme tokens and numbers alone:

- S11 76, S6 13 (a script picks between two static sums: each branch is mapped and the branch stays), K4 17, K8 23 and the readers of each.

Then:

- **Every token in it is the same at every width and pointer**, so it is not one of the tokens `theme.css` declares again in a media or pointer query: `--text-*`, `--leading-*`, `--spacing-row`, `--spacing-glass-item`, `--spacing-bar-float`, `--spacing-bar-band`, `--spacing-top-bar-glass`, `--spacing-block-acts`, `--menu-text*`, `--radius-pane`.
  - Read in one file: the codemod evaluates it to px and writes the number scale (`ps-8` for 32px).
  - Read in two or more files: the codemod declares it once in `theme.css` `@theme` as `--spacing-<variable name>`, keeping the sum as written ("declared once from `--spacing` or system tokens, with a comment naming who reads it", DESIGN.md System), with a comment that names each reader file. Readers become `u-<name>`.
  - `--fault-indent` (`calc(var(--spacing-space-2) * 2 + var(--spacing-icon-16))`, read by MachinesList, RowFault and SessionRow) becomes `--spacing-fault-indent` and `ps-fault-indent`.
- **It reads a responsive token** (about 9): it is always declared in `theme.css` under its variable's name, since no number holds at every width.
- **Its px is not a whole step of 4**: it goes to the person list as off the grid (DESIGN.md Alignment: "Every line-height, spacing step, control height … sits on the 4px grid").

The dry run prints each new token with its readers. If two components name different sums with one variable name (`--pad`, `--w`, `--side`), the token takes the component's name before it: `--spacing-peek-pad`.

### 5. Sheet constants (72 readers, 23 names)

`design.css` and `app.css` define variables that components read by hand: `--side` 8, `--composer-w` 7, `--mark-size` 6, `--x-hang` 6, `--safe-bottom` 5, `--page-in` 5, `--fault-indent` 4, `--x-text` 4, `--pad` 4, `--column-w` 3, `--fade-len` 3, `--line-gap` 2.

- A static one moves into `theme.css` by step 4's rule, and its readers take the utility.
- A kit part's variable with a functional utility keeps it: `--mark-size` becomes `mark-size-*`, and `--fade-len` becomes `fade-len-*`.
- `--safe-bottom` and every `env(safe-area-inset-*)` sum (15) become functional utilities on the `pb-safe-*` model (design.css:2143), one per side used: `ps-safe-*`, `pe-safe-*`, `pt-safe-*`, `end-safe-*`. `Shell.svelte:1674` `--top-end: calc(var(--spacing-space-6) + env(safe-area-inset-right, 0px))` becomes `end-safe-space-6`.

### 6. What stays, as an exception the rule gains (about 470)

A length measured or chosen at run time has no token. These stay:

- `style:--frame-h={`${height}px`}`, `--at={pct(length)}`, `--x`, `--span`;
- the sums over them that stay in CSS (S7 114: `calc(var(--dx) * var(--side))`);
- the readers of each;
- the variables a library writes (`--kit-anchor-width`, `--bits-*`: 5).

The rules learn the one shape: a variable written from script on the element or its component (a `style:` directive whose value is an expression that is not a string literal, or `setProperty`), or written by a library, may be read by a length utility and may be summed with tokens.

- The option is `measured` in `hand-rolled.mjs` `arbitraryLengths` and `shadcn.mjs` `styleSums`, each resolving the binding through `model.mjs` `bindingAt`.
- Planted fixture: `planted-hand-rolled.svelte` gains a measured reader that must pass (`style:--w={`${w}px`}` with `w-(--w)`) and a static one that must still fail (`style:--w="calc(var(--spacing) * 24)"` with `w-(--w)`).
- A sum over measured values that only adds a token (`calc(var(--y) + var(--spacing-space-2))`) is fine. A `±1px` or `±2px` in it is not (step 8).

### 7. Rhythm snapping

For step 3 on a rhythm utility, and for `rhythm-steps.ts` in lint-rules.md. The steps are `space-1` 4, `space-2` 8, `space-3` 12, `space-4` 16, `space-6` 24 and `space-8` 32px.

- A value snaps to the nearest step.
- A value exactly between two steps (6, 10, 20, 28px) snaps to the larger one. Evidence: the owner's pick on design-system-open-looks, "8px everywhere" for a field's text-to-glyph gap where the fields had 6px and 4px. He never stated a general tie rule, so the dry run prints every snap for him to see.
- Past 32px a rhythm value is no rhythm (`me-96`, `pe-96`, `pe-13`: 3). Those go to the person list as sizes.

### 8. To a person or a card (about 150)

- **Pixel nudges (13):** `CommentChip.svelte:553 … - 2px`, `UpdateCard.svelte:298,324`, `MovedLogins.svelte:110`, `FilesList.svelte:604`, `HoverPanel.svelte:335`. DESIGN.md says "Never write ±1px / ±2px spacing arithmetic", so each is a layout fixed at its cause.
- **Gradient and mask maths (12):** fades written as `linear-gradient(… calc(100% - var(--fade)) …)` in `OlderRows.svelte:264-265`, `decisions/host/Preview.svelte:893-894`, `tasks/OutputText.svelte:32`, and the `--hole-mask` in TreeMark and ArtifactCardBody.
  - The fades become the house edge fade (`fade-len-*`, `fade-under-end`, `edge-fade.css`). It is the same fade written twice, so a person confirms it reads the same.
  - The hole mask is one shape used twice, and becomes an `@utility hole-mask`.
- **Sums over a percentage (17):** these are three shapes, plus three one-offs. Each map is mechanical, but a person signs off each new utility's name. The dry run lists them; person-reads.md does not.
  - **A box a step past its column on each side (2):** `calc(100% + 2 * var(--spacing-space-1))` (SessionRow:422, FindPeek:107). It becomes `@utility bleed-x-*` (`--value(--spacing-*)`).
  - **A float hung a step past its anchor's edge (7):** `calc(100% + var(--spacing-space-2))` in PlanPane:154, DelegateTray:1432, SuggestionChips:174 and WaitingCard:89, MentionField:1062's `-100% - space-2`, and PaneDeck:53,55's `translate3d(0, ±(100% + space-3), 0)`. It becomes `@utility hang-off-*`: the bottom-hung ones as `bottom-hang-*`, the parks as `translate-y-park-*`.
  - **A grid of cards that fit (4):** `repeat(auto-fill|auto-fit, minmax(min(100%, calc(var(--spacing) * N)), 1fr))` in ConnectionsSection:891, HandOver:62, SuggestionCards:54 and ViewMade:41. These become the existing `grid-cols-fit-*` (design.css:1702). That utility takes a spacing token and lays its columns with `auto-fit`, so it gains `--value(number)` beside its token. SuggestionCards already uses `auto-fit`; the three `auto-fill` grids change how an unfilled last row stands, so a person checks each.
  - **One-offs (3):** MoveFace:1080, TaskBoard:249 and DesignGraph:2245 go to the person list. RoutineDetail:456's `100% - 1lh` is a fade, as in the gradient and mask item above.
- **Kit values that are no length (79) and kit literals (16):** see the rules card in decisions-ledger.md. person-reads.md lists them.
- **Kit variables set to one token (32) or to another kit variable (13):** `[--mark-size:var(--spacing-icon-16)]` (7) becomes `mark-size-icon-16`. That utility exists, so the codemod does it. The other 38 pass a token into a part's slot (`[--bar-room:var(--spacing-top-bar-glass)]`, `[--press-fill:var(--color-ui-3)]`). Either way is mechanical once picked, so the choice goes on the same rules card:
  - a functional utility per variable, on `mark-size-*`'s model;
  - or an exception: "a custom property set to exactly one theme token is that token".
- **Readers whose definition the codemod cannot find (45):** `pe-(--x-room)` in RebalanceNotices:47,80 and InstallNotice:33, and `max-h-(--sheet-room)`. Each reads a variable a parent sets by a path the codemod does not follow. The dry run lists them, and a person names the parent.

## shares-to-roles.ts: `house/no-color-share` (30)

A share maps only to a role declared as that ink at that share, and only for that role's purpose. Nothing snaps between shares, since a share between two roles is a role nobody has named.

| Pattern | Role | theme.css | Count |
| --- | --- | --- | --- |
| `bg-accent/20` | `bg-highlight` | `--color-highlight`, coral at 0.2 | 5: Marked:20, RuleTester:119, PinRow:130,149,231 |
| `outline-tx/10` on an image, video or canvas | `outline-image-edge` | `--color-image-edge`, neutral-0 at 0.1 | 7: Canvas:154, Image:126, AttachmentRows:112, RepoImage:7, BlockImage:97,115, BlockVideo:93 |
| `bg-bg/72` | `bg-veil` | `--color-veil`, at 0.72 | 1: PasskeyQr:120 |
| `outline-accent/35` | `outline-accent-halo` | `--color-accent-halo`, coral at 0.35 | 1: SideSurface:758 |

Unmapped (16, person-reads.md). Each needs either a new role or another existing one:

- `border-ui-2/50` ×3 (PeekPane:548,557,580) and `border-tx/5` (ModelCombobox:240): a faint rule. The candidate is the existing `--color-line` (hairline), but its share differs, so a person checks.
- `border-caution/30`, `/40` ×4 (graph/tune): a caution edge. The decided way to say a status by its edge is `lift-tint ink-caution` (theme.css `lift-tint`, pin 75).
- `bg-accent/10`, `bg-accent/60` (PeekPane:612,634): two coral washes no role holds.
- `can-hover:hover:bg-tx/5` (KindTile:191): a hover. It goes to `focus-to-recipe` / M4, as the control layer.
- `decoration-current/35` ×2 (Peer:152, SystemLine:336): a quiet underline. It needs a new role (`--color-underline`) or `tx-3`.
- `fill-tx-2/55`, `stroke-tx-2/55` (usage/Rings:124,143): spent usage. It needs a new role (`--color-spent`).
- `placeholder:text-current/50` (kit input:70): a placeholder. The candidate is `tx-3`, the faint text role, which must hold its contrast in token-contrast-check first.

The rule's own scope stops at classes. The 12 `color-mix()` calls in component code (FootFade:35-36, SuggestionChips:175, Composer:854, accounts/figure.ts:379, design.css ×4, app.css ×3) take the same reading. lint-rules.md `no-color-share` extends it.

## `house/no-level-by-hand` (5): by hand, one commit

All five are `level-pane`, the pane root saying its own rung (theme.css:817):

- `workspace/PaneLeaf.svelte:488`: the product's pane root;
- `transcript/connection-wave-frame.svelte:227`, `transcript/conversation-frame.svelte:39`, `workspace/fixtures/SessionTabsFrame.svelte:143`, `workspace/fixtures/WorkingAreaFrame.svelte:513`: fixtures that restate it.

The fix is a kit `ui/pane-root` that holds `level-pane`, mounted by PaneLeaf and by the four fixtures. The rule then lets `level-pane` stand only in that file. No codemod is needed for 5.

## Who runs what

- The codemods are mechanical once written. Write each one on the costly model, run it on a Sonnet delegate, and review its dry run before it writes.
- `lengths-to-tokens.ts` is the large one. Its dry run goes to the owner with the new token list (step 4) before it writes, since the tokens are his system.
- Order: `shares-to-roles` (small, proves the pattern), then `lengths-to-tokens`, then the new rules' codemods in lint-rules.md. No two runs at once, since each rewrites across the whole dashboard.
