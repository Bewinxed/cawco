import { madeWords } from "@cawco/core/words/made";
import type { ServedFile } from "#lib/platform/hub-file.js";
import {
  failureWords,
  hubFileAsk,
  hubRefusal,
} from "#lib/platform/hub-read.js";

/** Why a picture, clip or sound isn't shown: why its file could not be read, in the hub's words; or null, where it was read and this browser can't draw it. */
export interface MediaFault {
  refused: string | null;
}

/** An empty file's answer to a call for its first byte (RFC 9110, "416 Range Not Satisfiable"): it is served, and has none. */
const NO_SUCH_RANGE = 416;

/** Why the hub didn't serve `name`, in its words; null where it did. */
const refusedOf = (file: ServedFile, name: string): Promise<string | null> =>
  hubFileAsk(file.first()).then(
    (asked) =>
      asked.ok || asked.refused.response.status === NO_SUCH_RANGE
        ? null
        : failureWords(hubRefusal(asked.refused, madeWords.notShownThen(name))),
    (error: unknown) => failureWords(error)
  );

/** Loads what `node` shows once more, a clip or a sound from where it stood. */
const loadAgain = (node: HTMLImageElement | HTMLMediaElement, href: string) => {
  if (node instanceof HTMLImageElement) {
    node.src = href;
    return;
  }
  const { currentTime } = node;
  node.load();
  node.currentTime = currentTime;
};

/** The file each element was loaded once more for. */
const loadedAgain = new WeakMap<Element, string>();

/**
 * What became of `file` once `node`, the element that shows it, has failed.
 * The platform doesn't say why, so the hub is asked for the file: refused,
 * that is why. Served, the element's own load may have been cut or refused
 * a moment before (a hub restarting, a machine slow to answer), so it is
 * loaded once more; failing again on a file the hub serves, this browser
 * can't draw it. Null while it loads again, and where the element has gone
 * or shows another file by now: nothing to say.
 */
export const mediaFault = async (
  node: HTMLImageElement | HTMLMediaElement,
  file: ServedFile,
  name: string
): Promise<MediaFault | null> => {
  const { href } = file;
  const refused = await refusedOf(file, name);
  if (!node.isConnected || node.getAttribute("src") !== href) {
    return null;
  }
  if (refused === null && loadedAgain.get(node) !== href) {
    loadedAgain.set(node, href);
    loadAgain(node, href);
    return null;
  }
  return { refused };
};
