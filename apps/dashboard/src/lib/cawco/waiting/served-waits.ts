/**
 * What a conversation waits on the person for, as the session page's server
 * load read it with the first screen ((app)/session/[[id]]/+page.server.ts):
 * the hub's list of what its tree asked him (`questions`, SessionWaiting)
 * and the picks it parked (`parked`, ParkedQueue), and the recap of their
 * return standing over its composer (`recap`, core return-recap.ts), which
 * lists them. Each pane's own reads
 * start from it, on the server and in the page that hydrates it alike, so
 * the composer's minimized ask and the tray row it and the list stand on
 * are drawn from the first paint: read once the page was up, they grew the
 * composer twice by a row (a real desk, 3s into the load).
 */
import type { ParkedItem } from "@cawco/core/parked";
import type { StandingRecap } from "@cawco/core/return-recap";
import type { SessionQuestion } from "@cawco/core/session-questions";
import { page } from "$app/state";

export interface ServedWaits {
  parked: ParkedItem[];
  questions: SessionQuestion[];
  recap: StandingRecap | null;
  viewId: string;
}

/** What `viewId` waits on as this page's server load read it; none where it read nothing. */
export const servedWaitsOf = (viewId: string): ServedWaits | undefined =>
  page.data.waits?.find((waits) => waits.viewId === viewId);
