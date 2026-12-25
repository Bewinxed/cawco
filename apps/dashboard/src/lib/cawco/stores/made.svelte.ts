/**
 * What each work item made (core linked.ts `MadeView`), as the hub last
 * said it: read the first time a surface asks (`GET
 * /api/work-items/:id/made`), kept current by the hub's word
 * (`made.changed`), and read again once the socket comes back, what is held
 * standing meanwhile.
 */
import { detach } from "@cawco/core/detach";
import type { MadeView } from "@cawco/core/linked";
import { SvelteMap } from "svelte/reactivity";
import { hub } from "#lib/platform/hub.js";
import { hubAsk } from "#lib/platform/hub-read.js";
import type { FrameOf } from "../hub/frames";

/** Each item's made things, and the socket's coming they were read for; null for an item the hub does not hold, or could not say. */
const held = new SvelteMap<string, { socket: number; view: MadeView | null }>();
const asking = new Set<string>();
/** How many times the socket came: a view read for an earlier one is read again. */
let socket = $state(0);

/** One read of what `item` made. One that failed leaves what was held, or nothing, until the socket comes back. */
const read = async (item: string, at: number): Promise<void> => {
  let view = held.get(item)?.view ?? null;
  try {
    const answer = await hubAsk(hub.api["work-items"]({ id: item }).made.get());
    view = answer.ok ? answer.value : null;
  } finally {
    held.set(item, { socket: at, view });
    asking.delete(item);
  }
};

/** What work item `item` made; undefined while first read, null when the hub holds no such item or could not say. */
export function madeOf(item: string): MadeView | null | undefined {
  const at = socket;
  const known = held.get(item);
  if (known?.socket !== at && !asking.has(item)) {
    asking.add(item);
    detach(read(item, at), "made");
  }
  return known?.view;
}

/** The hub's word that what an item made reads otherwise now. */
export function takeMadeChanged(frame: FrameOf<"made.changed">): void {
  held.set(frame.item, { socket, view: frame.made });
}

/** The socket came back: what is held is read again as a surface asks for it. */
export function madeSocketBack(): void {
  socket += 1;
}
