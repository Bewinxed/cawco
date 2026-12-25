# CLAUDE.md

Guidance for Claude Code (and other agents) working in this repository.

## UI/UX analysis

When analyzing, critiquing, or reviewing UI/UX in this repository, use the
`interface-craft` skill (its Design Critique methodology) as the analytical
frame. It composes with, not replaces, the measurement tools: clearshot for
incoming screenshots; for a design graph frame's rendered layout,
`artifact_read` with `layout: true` and its `state` (each group's distinct
text edges, near-misses with their file:line, every padding and gap against
the spacing tokens, the guides drawn on its picture); for any other page,
the `ui-observer` skill.

## Project

Caw&Co (UI wordmark "Caw&Co", set in the landing's Nunito Variable face) is the agent canvas for any work, anywhere, in any harness: self-hosted, for code and more than code. A
`cawco` daemon runs on each machine, joins a hub over tailnet/LAN via mDNS, and a browser
dashboard gives one board across every machine, project, and running agent session. Harnesses:
Claude Code, OpenCode, pi. The iOS app is the operator's phone channel: its push answers
permissions and questions from the lock screen.

## Design Context

- **PRD**: `.design-foundations/plans/2026-10-06-projects.md` is the source of truth for the
  Projects features (Caw, tasks, routines, decisions, live-component sheets). Read it whole before
  briefing or building any of them.
- **Journey spec**: JOURNEY.md. Structural and IA decisions come from it.
- **Design spec**: `design/DESIGN.md` holds the design judgements that span screens and no
  check can hold; read it whole before UI work and follow each line, and the skill it names for
  a kind of work. `design/` is this repo's design system as CawCo reads it (`design/manifest.json`
  names the token source), and a file in it changes through `design_write`. A value several
  places share is a token in `apps/dashboard/src/lib/tokens/theme.css` (Tailwind's `@theme`; add
  it there first); padding, margin and gap use the house steps; a size only one place needs is
  written on Tailwind's number scale. A screen's own decisions live in its surface brief at
  `apps/dashboard/surfaces/`, one file per component path.
- **Product truth**: PRODUCT.md (users, principles, accessibility). **Copy**: the words the product shows live in `packages/core/src/words/**`, written to `design/DESIGN.md`'s Words section.

## Backend internals

`packages/hub` and `packages/agent` internals are written in Effect v4: services and layers,
typed errors, and `Schema` where the server needs a schema. Retries and polls are `Schedule`;
one key's work at a time is a `Semaphore` per key held in an `RcMap` (`PartitionedSemaphore` is
a shared pool, not a per-key lock); a gate is a `Latch`; a caller that wants a promise gets one
from `Effect.runPromise` at its edge. Load the `effect-ts` skill before writing it. The SvelteKit
app stays as it is. `scripts/effect-ratchet.ts` (in `bun run check`) holds the hand-written
locks, promise chains and timed loops left in these packages to their count.

### Learning more about Effect

This repository uses the Effect Typescript library.

Before writing any Effect code, first read `node_modules/effect/AGENTS.md`
**completely**, and follow the links in the file when required.

If you need to learn more about particular Effect apis and concepts that the
guide doesn't cover, search through the source code in `node_modules/effect/src`.

## Tests

Run `bun run check` before `finish_item`: the hub rebases and pushes your commits as they are.
For type errors alone while you work, run `bun run typecheck`: every project, `.svelte` files included.

No unit tests, and no test under another name: no script that runs product code and asserts what it does, no new probe spec, no new scenario in the binary's tests. What the code shows is not tested: read it and prove the change from the diff. A check in `bun run check` is a rule a tool enforces on the source: lint, types, a banned pattern, a measured contrast, a generated file kept current. Three things stay because the code cannot show them: the migration check on a copy of a real database, the sweep of the session handover's interleavings (`scripts/protocol-sweep.ts`), and the binary's smoke and end-to-end tests (`bun run test:binary`), run by hand before a change to how the daemon installs, updates or rolls back.
