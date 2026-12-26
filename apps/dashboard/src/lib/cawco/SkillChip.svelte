<script lang="ts">
  /**
   * A skill named in a message (`/name`, skill-chips.ts), as the transcript
   * draws it (the markdown's code spans): the inline chip (ui/chip `inline`)
   * with the skill's glyph, the suggestion chips' own, and its name, a
   * button that opens the house hover panel beside it (chip-panel.svelte.ts)
   * with the skill's description and where it came from. Written in a field
   * it is the same chip with nothing to press (SkillName).
   *
   * Copied, it is what it stands for, `/name` (chip-copy.ts `data-copies`).
   */
  import { Chip } from "#lib/components/ui/chip/index.js";
  import { IconToolSkill } from "#lib/icons.js";
  import { copyChips } from "./chip-copy";
  import { ChipPanel } from "./chip-panel.svelte";
  import HoverPanel from "./HoverPanel.svelte";
  import { type Skill, sourceWords } from "./skill-chips";

  let { skill }: { skill: Skill } = $props();

  const panelId = $props.id();
  const panel = new ChipPanel(panelId);
  const said = $derived(`/${skill.name}`);
  copyChips();
</script>

{#snippet skillLead()}
  <IconToolSkill aria-hidden="true" class="size-full text-tx-2" />
{/snippet}
<!-- Nothing stands between the chip and the panel's portal, or the line
       would draw a space after it. -->
<Chip
  aria-controls={panelId}
  aria-expanded={panel.open}
  aria-haspopup="dialog"
  aria-label={`${skill.name}, ${sourceWords(skill)}`}
  as="button"
  data-copies={said}
  data-skill-chip={skill.name}
  lead={skillLead}
  name={skill.name}
  onclick={panel.press}
  type="button"
  variant="inline"
  bind:ref={panel.chip}
/>
<HoverPanel
  aria-label={skill.name}
  id={panelId}
  key={panel.open ? skill.name : null}
  onclose={() => panel.close(false)}
  role="dialog"
  side="beside"
  style="--room: var(--container-xs); --span: var(--hover-span)"
>
  {#snippet children()}
    <div data-slot="skill-card" class="grid min-w-0 gap-items">
      <div data-slot="head" class="mark-line flex items-center mark-inside">
        <IconToolSkill
          aria-hidden="true"
          class="size-icon-16 flex-none text-tx-2"
        />
        <span
          data-slot="title"
          class="min-w-0 overflow-clip text-ellipsis whitespace-nowrap type-label text-tx"
          >{skill.name}</span
        >
      </div>
      {#if skill.description}
        <p data-slot="description" class="m-0 type-body text-pretty text-tx">
          {skill.description}
        </p>
      {/if}
      <p data-slot="source" class="m-0 type-meta text-tx-2">
        {sourceWords(skill)}
      </p>
    </div>
  {/snippet}
</HoverPanel>
