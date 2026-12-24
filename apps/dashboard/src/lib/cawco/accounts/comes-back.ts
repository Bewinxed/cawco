/**
 * A sign-in finished in a browser on the machine that signs in: Claude
 * Code's and Codex's own logins each listen there for the approval, so
 * nothing is copied back. Whether this browser is that one is asked, never
 * assumed.
 */
import { readWithin } from "@cawco/core/bounded";
import { isLoopbackSource } from "@cawco/core/fleet";

/** Whether this page is this computer's own: only then can what listens on it answer. */
export const onThisComputer = (): boolean => isLoopbackSource(location.href);

/** How long the login's own listener has to answer this browser, on one machine with it. Our call. */
const REACH_MS = 1000;

/**
 * Whether this browser is on the machine that signs in: the page is this
 * computer's own, and what listens for `link`'s approval answers it (a page
 * forwarded from another computer finds nothing there). Asked nothing but
 * whether it is there: any path but the approval's own is a 404 to it.
 */
export async function comesBack(link: string): Promise<boolean> {
  const back = URL.parse(
    URL.parse(link)?.searchParams.get("redirect_uri") ?? ""
  );
  if (!(back && onThisComputer())) {
    return false;
  }
  const asked = await readWithin(REACH_MS, (signal) =>
    fetch(back.origin, { mode: "no-cors", signal })
  ).catch(() => null);
  return asked?.kind === "answered";
}
