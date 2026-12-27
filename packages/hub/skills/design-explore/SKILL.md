---
name: design-explore
description: "Explores a design's directions on CawCo's design graph: one axis, three named directions as the args each sets over one live states file, flipped in place and picked with the graph's Pick, read back as `picked`; a pick between values of one look token or motion value; a choice made inside one live UI, picked by using it; the states a stateful component is judged in. Triggers when a design has two or more directions to pick between, when asked for design options or variants, when a stateful component must be judged in use, and when a design brief moves to explore."
---

# Design explore

Directions are the top bar of the `show` skill's three parts: each the args it sets over one states file, the person flipping between them in place and picking one with the head's Pick, which `artifact_read` answers as `picked`. The `design-graph` skill is the loop that builds and reads the graph: load it with this one. Where the graph runs on this stack is `design-graph/references/stack.md`; on a stack with no stage, each direction is a design folder.

The method for both modes is Jakub Krehel's `variant` and `state-machine` skills (github.com/jakubkrehel/skills), MIT, Copyright (c) 2026 Jakub Krehel, with one departure: the person gets one recommendation with its reason.

## The gate

A design graph exists for one of two things:

- **Variants:** two or more real directions for one piece, and the person picks.
- **States:** a stateful component the person must judge in use.

A change with one right answer is built, proved by its check, and said in words. A choice between values one element of a screen takes (its words, its colour, its class), on a screen with an artifact, is `artifact_ask` on that artifact: asked on the element in its live preview, no directions. A choice that is no design goes on a decision page (`decision-page`).

## Variants

Each variant is a different answer to the same brief. Pick **one primary axis**, and give each variant a different position on it:

| Axis | What varies |
| --- | --- |
| Structure | Grouping, order, column count, what collapses |
| Density | Spacing scale, how much fits |
| Emphasis | Where filled colour goes, what recedes |
| Type | Scale steps, weight contrast, measure |
| Voice | Labels, tone, how much copy |

Secondary choices follow from the axis: a dense variant may take a smaller type step, which is coherence, not a second axis. Three named directions by default, five when asked; **Today**, the piece as it ships, is one of them when keeping it is a real answer.

All of them live in **one states file** (`Row.stories.ts`), beside the component, or in `.cawco/ui-mocks` where the repository's top has `.cawco/ui-mocks.json` (`design-graph`'s `references/stack.md`). Each direction is `{ name, line, args }`: one arg the component, or the story's `render`, branches on (`look: "quiet" | "editorial" | "dense"`), named for the direction (`Quiet`, `Editorial`, `Dense`). A switch sets those args on the live instance, so the person sees the next direction in the state they stood at. A direction the props cannot express is a variant component (`HomeQuiet.svelte` beside `Home.svelte`) that mounts the real component's parts and writes anew only what the direction changes; the story's `render` mounts it for its arg's value. A direction gets a states file of its own (`{ file, name, line }`) only when it needs another component, mocks, decorators or viewport than one meta holds; say why in your report.

Every variant clears the same floor:

- Every control has an accessible name and a visible focus indicator, and the keyboard reaches everything a pointer does.
- Motion respects `prefers-reduced-motion`; every state reads by more than colour or motion.
- Everything stays clear and reachable at 320px width and 200% zoom.
- Body and control text pass their contrast ratio; semantic colours keep their meaning.
- A destructive action has a confirmation, an undo or a distinct treatment; every error names a way to recover.
- Truncated content can reach its full value, and a scroll edge shows a cue.

Drop a direction that only works by breaking the floor, with the reason.

## A look value

A pick between values of one look token, font or radius, or a motion value (a duration, a curve), is directions: the value changes every component that uses it, so each direction shows those components in it.

1. **Find the components.** Search where the value is used: the token's CSS variable or name across the components. One states file mounts those real components with the token set from one arg, and each direction is that arg's value (`args: { grey: "neutral-5" }`). Done when every component the value reaches is mounted, or named in your report with why it is left out.
2. **Say where.** Each direction's `line` says where in the product the person sees the value ("Hovered rows and buttons on the dark side"), and the `ask` says it in one line.
3. **Tune after.** Once one is picked, a bounded dial on its live story tunes the value (`design-graph` step 8).

## A choice inside one UI

Directions laid side by side ask the person to compare copies. Where the difference is one part of a UI they would operate (which density a list takes, which of four swatches a control wears, where a handle stops), write **one live story** that holds the choice in real components, designed as the choice needs, and let them answer by using it. Copies stay the form for answers that differ as wholes: a layout, a tone, a structure.

1. **Write the story.** The component takes `answer` as a prop and calls it with the option's value as the person presses it: `onclick={() => answer("compact")}`. Pressing an option shows it in the piece at the same moment, and each option carries its name on screen, since the piece is all they see.
2. **Name every value.** One direction per value, with the words the record keeps: `file: "src/lib/DensityPick.stories.ts:Live", directions: [{ answer: "compact", name: "Compact", line: "Rows 28px tall" }, { answer: "roomy", name: "Roomy", line: "Rows 40px tall" }]`.
3. **Say where it is made.** `pick: "quick"` puts it in the composer, for a piece that is used whole at the composer's width; `enlarged` puts it on the graph.

The stage hands `answer` to that story wherever it draws it. Only the person's own press answers: a call as the story mounts, from a timer or from a `play` picks nothing, so your readings and moves can press every option. A value no direction names picks nothing, and comes back to you as an error of the story. Done when a `play` has pressed each option on your reading with no such error.

## States

The states are the branches the component has: data (loading, empty, error, one item, a typical set, a set long enough to scroll, partly resolved, stale and refetching), account (plan, role, permission), feature (flags, limits, locked). Each is a branch you can point at in the code; a state the design adds is the branch you write for it in the real component, and a state the code lacks is listed as missing. Combine kinds only where the code branches on the combination. Feed each through the component's props with product-shaped data (real names, times, amounts, real counts), and mock what it takes from elsewhere at that source (`design-graph/references/mocks.md`). The person's graph names the states the judgement needs; the rest is your reading (`design-graph` step 4).

## Steps

1. **Read the kit.** `design_map` for the piece's folder, then `component` for the piece and each part a direction might use. Done when every direction is made of kit components, and each part none draws is a gap you asked the person about or added to the kit first (the `design-graph` skill's `references/map.md`).
2. **Read the ground.** The brief (`task_read` when it is a task), the design system (`design/DESIGN.md` and its tokens: the Tailwind theme `design/manifest.json` names in `tailwind`, else `design/tokens.css`, else the repository's own) and the component: its props, its branches, its data. Done when you can say in one sentence what the piece is, where it renders, its production width, and what it must do.
3. **Name the set before any code.** Write the axis and each variant's position, or the state list and the kinds you dropped and why. Done when no two variants share a position and every state maps to a branch.
4. **Write the states file** (`design-graph` step 3). The directions' arg is one no story sets, so each direction's value reaches every story. Done when every story from step 3 is an export and the build and type-check pass.
5. **Draw it.** Follow `design-graph` steps 4 to 6 with `artifact_create({ kind: "component", name, title, does: "judge", ask, pick, file: "<path>:<its live story>", directions: [{ name: "Quiet", line: "<what it tries, one line>", args: { look: "quiet" }, recommended: true }, …] })`, `recommended` on the one you recommend, an ask that names what to judge and to pick ("Judge the three card directions, pick one, and pin what reads wrong"), and `pick` quick or enlarged for what the directions show. Done when every frame is `drawn` and the readability check passes.
6. **Hand it up** with the axis in plain words, each direction by its name, and your recommendation with its reason from how often the piece is seen and the product's personality ("Quiet, Editorial or Dense: I'd take Quiet, the card stands in every list"). A state that raises a choice (what an empty list says) is a direction of its own. Then end your turn.
7. **Read what comes back.** `artifact_read`'s `picked` (the direction's name, file, and its args or answer; null while none); one direction's frame with `state: { story, direction: "<its name>" }`; pins from `comment_read`, each a change at its line, answered in its thread once the graph shows it. Another round adds new values of the arg beside the one they leaned toward, `artifact_create` again under its `name`. Done when every pin is answered in its thread.
8. **Build the pick.** In a task flow, file the build with `task_create` once picked: `waits_on` this task, `acceptance` listing every state of the picked variant. Otherwise build it in place with the values they tuned. Then delete the losing directions' values, branches and variant components, and create the graph again under its `name` without them.
