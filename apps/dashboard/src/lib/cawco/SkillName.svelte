<script lang="ts">
  /**
   * A skill named in words, as the chip alone: the skill's glyph and its
   * name, with nothing to press. A message field holds it as one atom, sent
   * as exactly `/name` (MentionField, `field`), whose tip the field draws
   * from its `data-tip` and `data-handle`; words drawn where nothing in them
   * can be pressed (SaidWords) hold it as it is. The transcript's, which
   * opens the skill's panel, is SkillChip. It reads no store.
   *
   * Copied, it is what it stands for, `/name` (chip-copy.ts `data-copies`).
   */
  import { Chip } from "#lib/components/ui/chip/index.js";
  import { IconToolSkill } from "#lib/icons.js";
  import { type Skill, sourceWords } from "./skill-chips";

  let {
    skill,
    field = false,
  }: {
    skill: Skill;
    /** An atom of a message field. */
    field?: boolean;
  } = $props();

  const said = $derived(`/${skill.name}`);
</script>

{#snippet lead()}
  <IconToolSkill aria-hidden="true" class="size-full text-tx-2" />
{/snippet}
<Chip
  aria-label={`${skill.name}, ${sourceWords(skill)}`}
  atom={field}
  contenteditable={field ? "false" : undefined}
  data-copies={said}
  data-handle={field ? said : undefined}
  data-mention={field ? said : undefined}
  data-mention-chip={field || undefined}
  data-skill-chip={skill.name}
  data-tip={field
    ? [skill.description, sourceWords(skill)].filter(Boolean).join(". ")
    : undefined}
  {lead}
  name={skill.name}
  role="img"
  variant="inline"
/>
