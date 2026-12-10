<script lang="ts">
  // The desk's sidebar toggle (Shell `rail-toggle`): Solar's panel-left, one
  // glyph whose frame stands still while its chevron turns. The paths are
  // Solar's own panel-left-close, the frame, the divider and the chevron
  // pointing into the panel (Hide sidebar), in its two cuts (CutGlyph): the
  // bold duotone's panel at full ink beside the rest of the frame at half
  // ink everywhere, and the linear's open strokes inside a bar's item
  // (@cawco/icons/cut). `away` turns the chevron half a turn about its own
  // centre to point out of the panel, which is panel-left-open's chevron
  // exactly in either cut (Show sidebar). The turn is a transform on the
  // chevron's group alone, on the clock its host sets (`--turn-dur`, on
  // `--ease-drawer`); with less motion it turns at once.
  import type { SVGAttributes } from "svelte/elements";
  import CutGlyph from "./CutGlyph.svelte";

  let {
    away = false,
    ...rest
  }: SVGAttributes<SVGSVGElement> & {
    /** The sidebar is away: the chevron points out of the panel. */
    away?: boolean;
  } = $props();

  const turn =
    "transform-fill origin-center transition-transform duration-(--turn-dur) ease-drawer data-away:rotate-180 motion-reduce:transition-none";
</script>

<CutGlyph {...rest}>
  {#snippet linear()}
    <path
      d="M14 21H10C6.22876 21 4.34315 21 3.17157 19.8284C2 18.6569 2 16.7712 2 13V11C2 7.22876 2 5.34315 3.17157 4.17157C4.34315 3 6.22876 3 10 3H14C17.7712 3 19.6569 3 20.8284 4.17157C22 5.34315 22 7.22876 22 11V13C22 16.7712 22 18.6569 20.8284 19.8284C19.6569 21 17.7712 21 14 21Z"
    />
    <path d="M9 21L9 3" />
    <g class={turn} data-away={away || undefined} data-slot="chevron">
      <path d="M16.7832 9L14.2118 12L16.7832 15" />
    </g>
  {/snippet}
  {#snippet duotone()}
    <g fill="currentColor">
      <path
        clip-rule="evenodd"
        d="M20.8284 19.8284C22 18.6568 22 16.7712 22 13L22 11C22 7.22873 22 5.34312 20.8284 4.17154C19.6569 2.99997 17.7712 2.99997 14 2.99997L10 2.99997C9.91573 2.99997 9.0824 2.99992 9 2.99994L9 20.9999C9.0824 21 9.91573 21 10 21L14 21C17.7712 21 19.6569 21 20.8284 19.8284Z"
        fill-rule="evenodd"
        opacity=".5"
      />
      <path
        d="M9.00004 20.9941C6.36416 20.9665 4.14623 20.8024 3.17191 19.8281C2.00037 18.6565 2.00004 16.7712 2.00004 13L2.00004 11C2.00004 7.2288 2.00038 5.34345 3.17191 4.17187C4.14623 3.19755 6.36416 3.03348 9.00004 3.00586L9.00004 20.9941Z"
      />
      <g class={turn} data-away={away || undefined} data-slot="chevron">
        <path
          d="M17.2715 15.5693C16.9571 15.8388 16.4835 15.8026 16.2139 15.4883L13.6426 12.4883C13.4019 12.2074 13.4019 11.7926 13.6426 11.5117L16.2139 8.51172C16.4835 8.19739 16.9571 8.16118 17.2715 8.43066C17.5859 8.70025 17.6221 9.17384 17.3526 9.48828L15.2002 12L17.3526 14.5117C17.6221 14.8262 17.5859 15.2997 17.2715 15.5693Z"
        />
      </g>
    </g>
  {/snippet}
</CutGlyph>
