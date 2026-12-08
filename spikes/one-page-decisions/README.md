# One page: decision cards and live components in one document

A spike, not the product. It answers whether a decision page that shows UI
can be one page built by the project's own Vite: CawCo's cards as custom
elements beside the project's real components, every option live from load,
at its natural size, with no frame, no measuring and no rewriting of the
project's CSS.

## Run it

```sh
bun spikes/one-page-decisions/build.js              # the page, the cards' sheet, the overlay (dist/, git-ignored)
bun spikes/one-page-decisions/serve.js 4610         # http://<host>:4610/ (or the port in $PORT)
```

- `/`: the decision page. Two cards: the Sidebar on a desk and as the
  phone's sheet, then three reference chips.
- `/own?s=desk` (or `sheet`, `chip`): that story alone in its own page.
  `/own?f=<states file under src/lib>&story=<Name>` is any story alone.
- `/compare`: the decision page beside the Sidebar's own page.
- `/sweep`: every states file's stories in one page, with what each does to
  the page it shares.
- `/?n=67&s=desk`: 67 options of one story, five to a card.
- `/?restore=0`: the page's tokens not given back at each option's root.

The overlay is the branch's own, bundled by the hub's `bundleOverlay`. Under
CawCo ($PORT set) the preview proxy puts in its own overlay instead.

## The parts

| Part | File | What it does |
|---|---|---|
| The cards | `cards/Decisions.element.svelte` | `<cawco-decisions>`, compiled with Svelte's `customElement` option. Inside its shadow root it draws the program with today's renderer and decision library, unchanged. The one part it swaps is Preview. |
| A Preview | `cards/StoryPreview.svelte` | Today's `Well` around a DOM `<slot>` named for the story. The program's own `width`, when it has one, is the width the card lays its options out by. |
| The cards' sheet | `cards/sheet.js` | The house sheet made for a shadow root (hub `shadowSheet`, the dials' `dials.css`), parsed once and adopted by every card. Also the page's own part of it (see below). |
| The page writer | `page/Page.svelte`, `page/Live.svelte`, `page/story.js` | Each option's real component, as a light-DOM child of the cards slotted by name. Each one sits in its own `<svelte:boundary>` with `contain: layout paint` and its bits-ui portals aimed into it (`BitsConfig defaultPortalTo`). Links and form submits are stopped at the option's root. Stories mount by the stage's own rule (args, decorators, the project's `.storybook/preview`, `beforeEach`). |
| The build | `build.js` | apps/dashboard's own Vite config, minus SvelteKit's app build, as the stage builds a states file. Adds SvelteKit's client modules stood in and vite-plugin-svelte's `dynamicCompileOptions` (`*.element.svelte` gets `customElement: true`). |

## What the shadow boundary does not carry

- Svelte context does not cross into or out of a custom element. Every card
  part stands inside one element, so the parts share context as they do
  today. The project's component gets nothing from the card and needs
  nothing.
- A snippet cannot be passed in. The project's component goes in as a
  light-DOM child through a named DOM `<slot>`, written
  `<svelte:element this="slot">`, because Svelte's own `<slot>` is its
  legacy content slot.
- Props are attributes or properties. `program` is a string.
- The document's sheets do not reach the shadow root:
  - The house sheet is adopted.
  - `@font-face` loads nothing in a shadow root, so the house faces stand in
    the page's head.
  - `@property` registers nothing there, so `shadowSheet` writes Tailwind's
    fallbacks as declarations.
  - A library that puts its `<style>` in the head reaches no card. torph
    (MorphText) drew the foot's Send and count twice until its sheet was
    mirrored in.
- `rem` in a shadow root is the project's root size. The house sheet writes
  rem through `--cawco-dials-rem`, which is set from the browser's own font
  size. That is one style read per card. Nothing is laid out for it.
- The overlay's pick protection read `event.target`. At the window that is
  the card's host, so no press inside a card picked. witness.ts and pick.ts
  now read the press's composed path (its first node; the overlay's own
  layer's host where the press was on that layer), and the protection works
  unchanged.

## Inheritance through a slot

A slotted component inherits from the slot's ancestors, and those are the
card's elements. Every custom property the card sets reaches the project's
component. For this project that is 520 house tokens; without the
containment, 100+ of them differ from the page's (`?restore=0`). The page
sheet captures each of those names at the body (`--cawco-page<name>`) and
gives it back at each option's root, which contains them all.

Two things still leak:

- Standard inherited properties: `color-scheme` and `line-height` here. No
  CSS reads a parent's value back.
- The custom properties the card sets inline (`--picture-w`, `--row`,
  `--span`, `--story-w`, `--page-room`, `--cawco-dials-rem`).

Both need a change to the card's own parts: no inherited declaration on the
media's ancestors.
