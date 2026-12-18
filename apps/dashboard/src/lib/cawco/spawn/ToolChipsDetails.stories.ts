/**
 * A session's run settings as its details draw them (workspace/
 * SessionDetails): ToolChips at the compact size, each chip its mark and
 * its whole words.
 */
import ToolChipsDetailsLive from "./tool-chips-details-live.svelte";

export default {
  title: "Spawn/Session details chips",
  component: ToolChipsDetailsLive,
  args: { effort: "high", permission: "acceptEdits", readonly: false },
  parameters: { crop: { selector: '[data-slot="details-chips"]' } },
};

/** High effort and Accept edits, both changeable. */
export const Settable = {};

/** No level chosen: the harness's own default. */
export const DefaultEffort = { args: { effort: null, permission: null } };

/** A session that can't change them where it runs. */
export const Readonly = { args: { readonly: true } };
