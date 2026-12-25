# The kit: mount, never redraw

`design_map` is the project's kit, read from its source with nothing installed or started: every component of each toolchain root (its `src/`, routes left out) by folder, each with how many places use it and how many states its states files hold. **Used in** and **made of** come from each file's imports, barrels and namespace imports (`<Dialog.Content>`) followed to the component file behind them, routes counted among the users, each with its first call site (`file:line`).

- `design_map()`: the whole kit by folder. In a repository with several apps, every root's; `dir` narrows to one app or one folder.
- `design_map({ query: "card" })`: find by name.
- `design_map({ component: "apps/web/src/lib/Card.svelte" })`: its card: props as its source declares them (type, default, options, description), its states files and stories, moves, used in and made of with each call site.

**Unlanded work** ends the card where another folder of the project, live or held, changed the component or its states files and has not landed it: the session by its link, its commits, whether some of it is uncommitted, and when it last changed. That is a design already under way. Read it before you change the component: message its session (`handoff`) where you reach it, start from it (`delegate` with `from`), or ask your parent for either; then build on what it holds. No such line, no such work; a machine that did not answer is named, and may hold some.

**Kit first.** Every part of what you build is one of two things before you write its markup:

- **In the kit**: the map lists a component that draws it. Import it and pass its props; its card says which.
- **A gap**: nothing the map lists draws it. Add it to the kit first: its own component in the kit's folder, on the design system's tokens, with a states file of its states, then mounted like any other. A part drawn inline inside a screen is a gap left open.

**The screen rule.** A screen is a real component that composes components. Its states file imports the screen; the screen imports its parts. A frame's `parts` (in `artifact_read` with `state`) is the proof: a screen whose frame shows a button's markup with no `Button` in its parts redrew it. `parts` reads the story's root: a part drawn only inside a layer portalled out of it (a popover's rows) is listed in that part's own states file.

**Used in is where a piece ships.** Follow used in up from the piece as far as its context reaches (`SKILL.md` step 3): the live story mounts that surface with the piece in its place, so the person meets it where the product has it.

A part changed once changes everywhere it is used: an instance is an import. Check used in before changing a part's props, and read each screen that uses it again.
