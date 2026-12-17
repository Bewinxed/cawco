---
version: 1
slug: "src-lib-cawco-usagemeter-svelte"
primary_target: "src/lib/cawco/UsageMeter.svelte"
related_targets: []
---

# Usage popover

The owner's picks for the phone home's usage strip and its popover (`UsageMeter.svelte`, `usage/`).

The sidebar's meter is its own (`usage/Runway.svelte`, his pick of 2026-12-17, "Next 5 hours"): one row of dot lanes, an account each in its colour, with no legend. Pointing at a lane names its account, by one tooltip that glides between lanes. It draws only what the hub's forecast says.

- The accounts are the dial wall: a grid of cells, one dial each, so one glance says which accounts still have room in the next five hours and in this week. The relay head above it stays.
- Accounts shown together never share a colour.
- Every word follows the house copy rules (DESIGN.md, Words).
