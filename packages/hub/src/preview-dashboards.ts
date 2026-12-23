/**
 * Where a browser that has a preview open reaches the dashboard, for a tab
 * sent on to it (preview-stale.ts, preview-server/serve.ts `sentRound`).
 *
 * The hub knows a dashboard's address once a page of it opened a socket
 * since the hub started (preview.ts `noteParent`), so a hub that just
 * restarted knows none but the loopback's and the operator's own. A preview
 * reached at its port stands beside the dashboard, though: both listen on
 * the hub machine's every name, over the tailnet's https too
 * (preview-server/listeners.ts, tailnet-https.ts), so the dashboard answers
 * on the preview's own host, at its port.
 */
import { isLoopbackHost } from "@cawco/core/hub-listens";
import { DASHBOARD_PORT } from "./config";

/**
 * The dashboards a browser that reached a preview at `at` reaches, the
 * likeliest first: those the hub knows (`known`) on that same host, the one
 * beside a preview reached at its port (`byPort`; a name of host mode's has
 * none beside it), then the others it knows, but the loopback's, which is
 * another computer's to any browser elsewhere.
 */
export const dashboardsAt = (
  at: URL,
  known: readonly string[],
  byPort: boolean
): string[] => {
  const hostOf = (origin: string) => new URL(origin).hostname;
  const beside = new URL(`${at.protocol}//${at.hostname}:${DASHBOARD_PORT}`);
  return [
    ...new Set([
      ...known.filter((one) => hostOf(one) === at.hostname),
      ...(byPort ? [beside.origin] : []),
      ...known.filter((one) => !isLoopbackHost(hostOf(one))),
    ]),
  ];
};
