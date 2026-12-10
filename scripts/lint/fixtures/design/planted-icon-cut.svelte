<script lang="ts">
  import { BarGlass, BarItem } from "#lib/components/ui/bar-glass/index.js";
  import {
    IconFilterLinear,
    IconOsLinuxLinear,
    IconTune,
    IconTuneLinear,
  } from "#lib/icons.js";
</script>

<!-- house/icon-cut's planted mistake (scripts/lint/design/icon-cut.mjs), with the places the linear cut stands beside it: a bar's item, the funnel drawn in line, an OS mark of another set. -->
<button type="button"><IconTuneLinear /></button>
<button type="button"><IconTune /></button>
<BarGlass form="group"><BarItem icon={IconTuneLinear} label="Tune" /></BarGlass>
<button type="button"><IconFilterLinear /></button>
<IconOsLinuxLinear />
