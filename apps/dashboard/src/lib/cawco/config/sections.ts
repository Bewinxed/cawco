import {
  CONFIG_GROUPS,
  CONFIG_SECTIONS,
  type ConfigSectionDefinition,
  type ConfigSlug,
} from "@cawco/core/words/configure";
import type { Component } from "svelte";
import { markColour, markOfNumber } from "#lib/cawco/mark.js";
import { ownToolsStore } from "#lib/cawco/stores/own-tools.svelte.js";
import {
  IconAccounts,
  IconBolt,
  IconBook,
  IconBug,
  IconConnection,
  IconCpu,
  IconDollar,
  IconDownload,
  IconExternal,
  IconGlobe,
  IconHandoff,
  IconHook,
  IconJev,
  IconLock,
  IconPhone,
  IconRules,
  IconSubagent,
  IconTerminal,
  IconToolMcp,
  IconTuning,
} from "#lib/icons.js";

/**
 * One entry of the Configure rail: core's definition (CONFIG_SECTIONS, which
 * the native app reads too), its Solar glyph as the component that draws
 * it, and its hue token as the colour it is.
 */
export interface ConfigSection extends Omit<
  ConfigSectionDefinition,
  "hue" | "icon"
> {
  hue: string;
  icon: Component;
}

export type SectionSlug = ConfigSlug;

/**
 * The component for each Solar name a section is drawn with. A name the
 * definition gains that is not here throws as this module loads, so every
 * page says so at once rather than one rail row drawing nothing. A contained
 * cut's name (`code-square`, `plug-circle`, `square-top-down`) is the key the
 * native app shares; the web draws its bare glyph (DESIGN.md, The Solar
 * Duotone Rule).
 */
const GLYPHS: Record<string, Component> = {
  "shield-check-bold-duotone": IconRules,
  "routing-2-bold-duotone": IconHook,
  "users-group-rounded-bold-duotone": IconAccounts,
  "branching-paths-down-bold-duotone": IconSubagent,
  "code-square-bold-duotone": IconTerminal,
  "plug-circle-bold-duotone": IconToolMcp,
  "link-bold-duotone": IconConnection,
  "bolt-bold-duotone": IconBolt,
  "book-bold-duotone": IconBook,
  "cpu-bold-duotone": IconCpu,
  "dollar-bold-duotone": IconDollar,
  "smartphone-bold-duotone": IconPhone,
  "lock-keyhole-minimalistic-bold-duotone": IconLock,
  "square-top-down-bold-duotone": IconExternal,
  "global-bold-duotone": IconGlobe,
  "inbox-in-bold-duotone": IconHandoff,
  "scale-bold-duotone": IconJev,
  "download-bold-duotone": IconDownload,
  "tuning-2-bold-duotone": IconTuning,
  "bug-bold-duotone": IconBug,
};

const glyphOf = (icon: string): Component => {
  const glyph = GLYPHS[icon];
  if (!glyph) {
    throw new Error(`no rail glyph for the Solar icon ${icon}`);
  }
  return glyph;
};

/** A section's hue as core words it: `mark-N`, N the hub's 1–8. */
const SECTION_HUE = /^mark-([1-8])$/u;

/** A section's hue as the colour it paints in. */
const colourOf = (hue: string): string => {
  const n = SECTION_HUE.exec(hue)?.[1];
  if (n === undefined) {
    throw new Error(`no identity hue for the Configure hue ${hue}`);
  }
  return markColour(markOfNumber(Number(n)));
};

export const SECTIONS: ConfigSection[] = CONFIG_SECTIONS.map((section) => ({
  ...section,
  icon: glyphOf(section.icon),
  hue: colourOf(section.hue),
}));

export const sectionOf = (slug: SectionSlug): ConfigSection => {
  const section = SECTIONS.find((one) => one.slug === slug);
  if (!section) {
    throw new Error(`Configure has no section "${slug}".`);
  }
  return section;
};

/** The rail's groups, in order, each with its sections. */
export const GROUPS = CONFIG_GROUPS.map((group) => ({
  group,
  sections: SECTIONS.filter((section) => section.group === group),
}));

/** Where the Configure sidebar link goes: the section last opened. */
export const LAST_KEY = "cawco.config.last";

/**
 * Whether a section is on the rail. Subagents show only while the fleet's
 * helpers are the agent's own subagents (Configure › Helpers & step lists);
 * a switch not yet chosen counts as CawCo's way.
 */
export const sectionShown = (slug: SectionSlug): boolean =>
  slug !== "subagents" || ownToolsStore.shown.helpers === "subagents";

/** The rail's groups with the sections shown; reads the switch, so call it in a reactive scope. */
export const shownGroups = () =>
  GROUPS.map(({ group, sections }) => ({
    group,
    sections: sections.filter((section) => sectionShown(section.slug)),
  }));
