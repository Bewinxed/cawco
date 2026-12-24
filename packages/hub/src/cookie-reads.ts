/**
 * What a paired browser's cookie reaches with no page key beside it
 * (hub-auth.ts, a `reader`): the one list of what a browser asks the hub for
 * with no script of the dashboard's to add the key. A route that is not here
 * is refused to the cookie alone, so one that is added needs the key until
 * someone reads it and lists it.
 *
 * Each one listed changes nothing and answers nothing that lets its reader
 * act: no install or pairing code, no ticket, no pass, no credential. The
 * sign-in returns are the exception that proves itself: each acts once, on a
 * `state` only a sign-in the person started holds (connections.ts).
 */

/** The page's server render, which has the browser's cookies alone (the dashboard's `+layout.server.ts`, `+page.server.ts`). */
const RENDER: readonly RegExp[] = [
  /^\/api\/accounts(?:\/forecast)?$/u,
  /^\/api\/actions\/waiting$/u,
  /^\/api\/agents$/u,
  /^\/api\/areas$/u,
  /^\/api\/first-run$/u,
  /^\/api\/fleet-watch\/notices$/u,
  /^\/api\/instances$/u,
  /^\/api\/instances\/[^/]+$/u,
  /^\/api\/instances\/[^/]+\/(?:away-note|pane|parked|questions|transcript)$/u,
  /^\/api\/machines\/waiting$/u,
  /^\/api\/moves$/u,
  /^\/api\/needs-rows$/u,
  /^\/api\/offers\/waiting$/u,
  /^\/api\/pending$/u,
  /^\/api\/previews$/u,
  /^\/api\/project-offers$/u,
  /^\/api\/projects$/u,
  /^\/api\/projects\/[^/]+\/(?:stages|tasks)$/u,
  /^\/api\/pulses$/u,
  /^\/api\/stored$/u,
  /^\/api\/stream-relay$/u,
  /^\/api\/tailnet-https$/u,
  /^\/api\/usage\/limits$/u,
  /^\/api\/work-items$/u,
];

/** What an element loads or a link saves: a picture, a clip, a file. */
const FILES: readonly RegExp[] = [
  /^\/api\/agents\/[^/]+\/media$/u,
  /^\/api\/artifacts\/[^/]+\/(?:pictures|stills|thumbnail)\/[^/]+$/u,
  /^\/api\/favicon$/u,
  /^\/api\/files\/[^/]+(?:\/named)?$/u,
  /^\/api\/media\/[^/]+$/u,
  // PDF.js's own files, which its worker asks for as a PDF names them.
  /^\/api\/pdfjs\/[^/]+\/[^/]+$/u,
  /^\/api\/projects\/[^/]+\/folder\/(?:copy|raw)$/u,
  /^\/api\/projects\/[^/]+\/repository-file$/u,
  /^\/api\/projects\/[^/]+\/tasks\/[^/]+\/outputs\/file$/u,
  /^\/api\/workspaces\/[^/]+\/file$/u,
];

/** A sign-in coming back from its service, a navigation from another site. */
const SIGN_IN_RETURNS: readonly RegExp[] = [
  /^\/api\/connections\/oauth\/callback$/u,
  /^\/api\/github-sign-in\/app(?:\/(?:created|installed))?$/u,
];

/** A project's view alone (`/project/<id>/view/<name>`), which the iOS app shows with its token as the cookie and no key. */
const VIEW: readonly RegExp[] = [/^\/api\/projects\/[^/]+\/views$/u];

/** Reads made with a POST: the render's titles, and a view's tools (views.ts, "there are no mutations"). */
const POSTED: readonly RegExp[] = [
  /^\/api\/instances\/titles$/u,
  /^\/api\/projects\/[^/]+\/view-tools\/[^/]+$/u,
];

const GOT = [...RENDER, ...FILES, ...SIGN_IN_RETURNS, ...VIEW];

/** Whether a paired browser's cookie alone may make this request. */
export const cookieReads = (method: string, path: string): boolean => {
  if (method === "GET" || method === "HEAD") {
    return GOT.some((pattern) => pattern.test(path));
  }
  return method === "POST" && POSTED.some((pattern) => pattern.test(path));
};
