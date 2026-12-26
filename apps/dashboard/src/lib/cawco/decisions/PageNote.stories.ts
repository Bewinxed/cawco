/**
 * A decision page's own note (Component Story Format 3, live components):
 * the composer at the page's foot, one line until it is written in.
 */
import PageNote from "./PageNote.svelte";

export default {
  title: "Decisions/Page note",
  component: PageNote,
  args: {
    name: "retry-policy",
    onsent: () => undefined,
    projectId: "launch",
    writer: null,
  },
  parameters: { viewport: 720 },
};

/** Nothing written yet. */
export const Empty = {};
