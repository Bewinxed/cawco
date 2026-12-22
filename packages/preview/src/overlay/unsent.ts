/**
 * The script of the page at core `UNSENT_PATH`, which a dashboard opens
 * unseen on each origin that kept the person's unsent words before the
 * update core unsent-words.ts names: this move's alone, and deleted with it.
 * It reads the origin's old stores, says what it found to the dashboard
 * that frames it, and lets go of what the dashboard says it has on disk.
 * Whatever it says, a script of a page on this origin could have written:
 * the dashboard makes drafts of it, and nothing more.
 *
 * Opened by itself it is the last step of a page's own tab handing its
 * words over (alone.ts): the dashboard that has them on disk sent the tab
 * here, to where they stood, and is sent back to.
 */
import {
  draftsIn,
  OLD_COPY,
  refusedKeys,
  UNSENT_FOUND,
  UNSENT_KEPT,
  UNSENT_MOVED,
  type UnsentDraft,
} from "@cawco/core/unsent-words";
import { oldCopies, openOldCopy } from "./old-copy";
import { refusedOf } from "./refused-words";

/** The dashboards that may hear this page (preview proxy.ts `scriptText`). */
const parents: readonly string[] =
  (window as unknown as { __cawcoParents?: readonly string[] })
    .__cawcoParents ?? [];
/** This origin was one load's own: no page comes back to it for the rest of a copy. */
const last = document.currentScript?.hasAttribute("data-last") ?? false;

const tell = (message: object) => {
  for (const origin of parents) {
    window.parent.postMessage(message, origin);
  }
};

/** The artifacts whose refusals this origin kept. */
const refusedIds = (): string[] => {
  const { pins, replies } = refusedKeys("");
  return Object.keys(localStorage).flatMap((key) => {
    const prefix = [pins, replies].find((one) => key.startsWith(one));
    return prefix ? [key.slice(prefix.length)] : [];
  });
};

/** What this origin kept of artifact `id`'s, and how it is let go of. */
const readOne = async (
  id: string,
  copied: boolean
): Promise<{ drafts: UnsentDraft[]; letGo: () => Promise<void> }> => {
  const copy = copied ? await openOldCopy(id).catch(() => null) : null;
  const words = copy && !(await copy.wasTaken("words"));
  const drafts = [
    ...(words ? draftsIn(copy.doc, id) : []),
    ...refusedOf(id, copy?.doc),
  ];
  return {
    drafts,
    letGo: async () => {
      const keys = refusedKeys(id);
      localStorage.removeItem(keys.pins);
      localStorage.removeItem(keys.replies);
      if (words) {
        await copy.taken("words", last);
      }
    },
  };
};

/** The dashboard has what this tab handed it: let go here, and back to the dashboard. Only a dashboard's word is taken, for any site can open this address. */
const handedOver = async () => {
  const from = document.referrer && new URL(document.referrer).origin;
  const id = decodeURIComponent(location.hash.slice(1));
  if (!(parents.includes(from) && id)) {
    return;
  }
  const one = await readOne(id, (await oldCopies()).includes(id));
  await one.letGo();
  location.replace(`${from}/preview/${encodeURIComponent(id)}`);
};

const main = async () => {
  const copies = new Set(await oldCopies());
  const ids = new Set([...copies, ...refusedIds()]);
  const found = new Map<string, Awaited<ReturnType<typeof readOne>>>();
  for (const id of ids) {
    const one = await readOne(id, copies.has(id)).catch((error: unknown) => {
      console.warn(`[cawco] ${OLD_COPY}${id} couldn't be read:`, error);
      return null;
    });
    if (one && one.drafts.length > 0) {
      found.set(id, one);
    } else {
      await one?.letGo();
    }
  }
  addEventListener("message", async (event) => {
    const said = event.data as { artifacts?: unknown; type?: unknown } | null;
    if (
      event.source !== window.parent ||
      !parents.includes(event.origin) ||
      said?.type !== UNSENT_KEPT ||
      !Array.isArray(said.artifacts)
    ) {
      return;
    }
    for (const id of said.artifacts) {
      await found.get(String(id))?.letGo();
    }
    tell({ type: UNSENT_MOVED });
  });
  tell({
    type: UNSENT_FOUND,
    drafts: [...found.values()].flatMap((one) => one.drafts),
  });
};
(window.parent === window ? handedOver() : main()).catch((error: unknown) => {
  console.warn("[cawco] this origin's unsent words couldn't be read:", error);
});
