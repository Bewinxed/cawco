/**
 * The hub as Eden's typed client, from this page (`@cawco/hub/client`, the
 * one client every caller of the hub builds from).
 *
 * Relative to this page (its domain kept as `""`): the dashboard's `/api`
 * proxy reaches the hub. Sent through `through` when given (a load's own
 * `fetch`, which has the browser's cookies and no key: it reads), else as
 * this page, with its key (page-key.ts), and held while the page is leaving
 * (leaving.ts `heldWhileLeaving`), the answer's JSON read with it; each
 * answer handed to Eden as it may read it ({@link readable}), a file's as
 * its Blob ({@link fileOf}).
 */
import { type HubClient, hubClient } from "@cawco/hub/client";
import { fileOf, fromHub, readable } from "./hub-read";
import { heldWhileLeaving } from "./leaving";
import { keyedFetch } from "./page-key";

export const hubThrough = (through?: typeof fetch): HubClient =>
  hubClient(
    "",
    (url, init) =>
      heldWhileLeaving(() =>
        (through ?? keyedFetch)(url, init).then(fromHub).then(readable)
      ),
    // A file answer is its Blob (hub-read.ts `fileOf`), not what Eden reads
    // by its type.
    { onResponse: fileOf }
  );

/** The hub, from this page. */
export const hub = hubThrough();
