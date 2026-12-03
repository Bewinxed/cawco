<script lang="ts">
  /**
   * Configure › Models CawCo uses, as its page stands with no machine
   * joined: its frame (SectionFrame), the fleet watch group, and Images,
   * whose machines group is the section's empty (NoMachines). Its reads
   * arrive as props; a press goes nowhere.
   */
  import type { imageReadiness } from "@cawco/core/image-readiness";
  import ImageDefault from "#lib/cawco/config/models/ImageDefault.svelte";
  import SectionFrame from "#lib/cawco/config/SectionFrame.svelte";
  import SwitchField from "#lib/cawco/config/SwitchField.svelte";
  import { sectionOf } from "#lib/cawco/config/sections.js";
  import {
    ConfigStore,
    provideConfig,
  } from "#lib/cawco/config/store.svelte.js";
  import { SectionHeader } from "#lib/components/ui/section-header/index.js";
  import { IconRules } from "#lib/icons.js";

  let { readiness }: { readiness: ReturnType<typeof imageReadiness> } = $props();

  provideConfig(new ConfigStore());
  const section = sectionOf("models");
  const none = () => undefined;
</script>

<SectionFrame {section}>
  <div
    class="flex flex-col gap-space-2 border-t border-ui pt-space-4"
    data-slot="group"
  >
    <SectionHeader
      hue={section.hue}
      icon={IconRules}
      label="Fleet watch"
      level={2}
    />
    <SwitchField
      checked
      hint="Every session is watched. Nothing spends until a signal opens."
      id="fleet-watch"
      label="Enabled"
      onchange={none}
    />
  </div>
  <ImageDefault
    fault={null}
    hue={section.hue}
    onchoose={none}
    phase="idle"
    {readiness}
    value={{ provider: "chatgpt", model: null }}
  />
</SectionFrame>
