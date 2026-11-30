# vendor/anatomy

`iso-kit.mjs` is the core of the Anatomy skill's kit (github.com/wheresryan22/anatomy,
`kit/iso-kit.mjs`, MIT, LICENSE beside it), as the skill ships it, unchanged. Anatomy is
published as a skill, not on npm, and its own instructions are to copy `kit/` into the
project that draws with it. `iso-kit.d.mts` is its declarations, emitted by `tsc` from the
kit's own `kit/iso-kit.ts`, less `holdStill` (it takes a DOM `Element`, and the scripts
that draw have no DOM).

The dashboard draws its empty states' figures with it at build time
(`bun run empty-figures`, apps/dashboard/scripts/empty-figures.ts); nothing in the page
imports it. To take a newer kit, copy the skill's `kit/iso-kit.mjs` here, emit the
declarations again, and run `bun run empty-figures`.
