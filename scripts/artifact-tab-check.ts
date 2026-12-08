/**
 * `bun scripts/artifact-tab-check.ts` (part of `bun run check`): an
 * artifact's own tab loads nothing of the dashboard. Its address on the
 * dashboard, `/artifact/<id>`, is a server route alone
 * (routes/artifact/[id]/+server.ts), which sends the browser on to the
 * artifact's own served address, where the overlay draws its comment tools
 * (preview overlay/alone.ts). A page, a layout or a load under it would
 * bring the dashboard's code and its sockets back into that tab, which the
 * owner refused (2026-12-08: "only the preview and the annotation/comment
 * tools").
 *
 * Prints each file under `routes/artifact/` that is not the one server
 * route; exits 1 on any.
 */

import { repoFiles } from "./lib/repo-files";

// Read at run time beyond its imports; check.ts keys the check on them.
export const checkReads = ["apps/dashboard/src/routes/artifact/"];

const ROUTE = "apps/dashboard/src/routes/artifact/";
const SERVER_ROUTE = `${ROUTE}[id]/+server.ts`;

const others = repoFiles([ROUTE]).filter((file) => file !== SERVER_ROUTE);
for (const file of others) {
  console.log(
    `${file}: an artifact's own tab loads nothing of the dashboard; /artifact/<id> is ${SERVER_ROUTE} alone.`
  );
}
console.log(
  others.length === 0
    ? "/artifact/<id> sends the browser on, and loads no page of the dashboard"
    : `/artifact/<id>: ${others.length} files besides its server route`
);
process.exit(others.length === 0 ? 0 : 1);
