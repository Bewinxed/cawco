/**
 * The kit's Table (Component Story Format 3, live components) in a frame of
 * its own (table-frame): a header band over the fleet's machines, its rows
 * cards in a ledger under 424px. The meta's args are every story's.
 */
import TableFrame from "./table-frame.svelte";

export default {
  title: "Kit/Table",
  component: TableFrame,
  args: {
    label: "Machines",
    columns: [
      { head: "Machine" },
      { head: "System", width: 24 },
      { head: "Sessions", width: 26 },
      { head: "Last seen", width: 28 },
    ],
    rows: [
      ["build-box", "Linux", "3", "Now"],
      ["studio-mac", "macOS", "0", "2 hours ago"],
      ["nimbus-build-02", "Linux", "1", "Now"],
    ],
  },
};

/** The fleet's machines. */
export const Machines = {};
