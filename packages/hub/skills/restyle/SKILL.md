---
name: restyle
description: Apply a project's DESIGN.md and tokens to existing UI without redesigning it, keeping its layout and flow and bringing only its values onto the system. Use when asked to restyle, re-theme, re-skin or bring a page onto the design system, or after DESIGN.md or its tokens changed.
---

# Restyle

A **restyle** changes values, not design. Layout, structure, copy, flow and behaviour stay exactly as they are; each colour, type size, spacing, radius, shadow, curve and duration moves onto the token or recipe DESIGN.md names for that role. When a change needs a new layout to work, stop and propose it to the person as its own task.

## Steps

1. **Read the kit.** `design_map` for the folder in scope. Done when each element in scope is either a kit component, or markup drawn by hand where the map lists a component that draws it: list each such copy as its own task for the person, since mounting the component changes markup, and restyle its values onto that component's recipe meanwhile.
2. **Read the system**: `design/DESIGN.md` (its tokens, named rules, component recipes) and its tokens: the Tailwind theme stylesheet `design/manifest.json` names in `tailwind` (each `@theme` variable a token); else `design/tokens.json` and the themes `design/tokens.resolver.json` names, DTCG 2025.10 (each token's custom property is its last name segment, its CSS in `design/tokens.css`); else the repository's own token file. Done when you can name the token for each role the UI uses: surface, text, action, border, status, every spacing step, every radius.
3. **Map each value.** Go through the styles in scope and pair each literal or off-system value with its token, by role rather than by nearest number: a muted label takes the muted-text token even when another token is closer in hex. A component that matches a recipe takes the recipe whole. Done when every value in scope is paired, or listed as having no token yet.
4. **Change only the values.** Swap each one in place; leave the markup, the order and the classes that carry layout alone. A value with no token gets one: add it to the token file first (in a Tailwind theme, in your own commit; DTCG files in `design/` with `design_write`), then use it. Done when the build, the lint and the type-check pass.
5. **Show the change.** The diff is the proof: every changed line swaps a value for its token, and no markup, order or layout class changed. Show before and after on the design graph (the `design-graph` skill): a `Before` story on the old values beside the `After` story, `artifact_create({ kind: "component", name, title, does: "judge", ask, file: ["<path>.stories.ts:Before", "<path>.stories.ts:After"] })`, each state's delta naming what changed; your checklist of the other states stays on a graph of your own with `reading: true`. Done when the diff holds only value swaps and the person has the graph.
