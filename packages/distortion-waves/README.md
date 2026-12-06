# @cawco/distortion-waves

The framework-free parts of [Distortion Waves](https://libraries.dev/waves)
by Jakub Antalik, MIT (LICENSE, beside this file, kept as published).

Taken from github.com/Jakubantalik/Libraries.dev at commit
a1b5bde2fb00fcecc4143f0f1d516f3bb5e5759a (2026-12-03),
`packages/distortion-waves/src/`, version 0.1.0:

- `renderer.ts` (the WebGL 2 wave) and `model.ts` (the front, its style and
  palettes): unchanged.
- `capture.ts` (the picture of the element the wave bends): upstream's, with
  one fix (2026-12-06): a line's width (a border side's, the outline's, a
  column rule's) is written wherever its style draws it, even where it
  equals the initial value. Upstream writes only what differs from a blank
  element's computed style, and under the initial `none` style every width
  computes to 0, so a page that sets `border: 0 solid` (Tailwind's
  preflight) wrote its `solid` style and no width, and the copy drew the
  initial `medium` width: 3px round every box, the whole picture shifted
  and wrapped (141,073 of 1,244,160 pixels apart from the live pane before,
  8 after, at 1440 by 864).
- `index.ts`: upstream's own, less the React component (`DistortionWave.tsx`)
  and the controller (`controller.ts`), and exporting `forgetFonts` from
  `capture.ts`, which the controller called.

The controller is ported to Svelte 5 in the dashboard, as an attachment whose
state is runes (apps/dashboard/src/lib/cawco/wave/distortion-wave.svelte.ts),
under the same licence. The published npm build is one file that imports
`react` at its top, so none of it is used from there.

To take a newer release, copy the three files from upstream's
`packages/distortion-waves/src/` over these, keep `index.ts` in step with
upstream's, carry upstream's controller changes into the dashboard's port, and
name the new commit here and in the port's header.

The dashboard loads it only once a conversation loses its connection.
