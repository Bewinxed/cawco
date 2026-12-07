/**
 * A machine's menu (MachineMenu) over the parts' fleet, opened on the away
 * machine's row of the machines' list as a right-click opens it: its acts,
 * and Remove machine asking first in the menu itself (the kit's AskFirst),
 * naming the sessions it reaches.
 */
import MachineMenuPart from "./machine-menu-part.svelte";

export default {
  title: "Parts/Machine menu",
  component: MachineMenuPart,
  args: { ask: false },
};

/** The away machine's menu open on its row: its acts, Remove machine last. */
export const Open = {};

/** Remove machine picked: the menu is its question, the sessions it reaches named, Cancel and Remove machine. */
export const RemoveAsked = { args: { ask: true } };
