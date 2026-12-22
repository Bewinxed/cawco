/**
 * The script of the page at core `UNSENT_PATH`, which a dashboard opens
 * unseen on each origin that kept the person's unsent words before the
 * update core unsent-words.ts names: this move's alone, and deleted with it.
 * It reads the origin's old stores, says what it found to the dashboard
 * that frames it, and lets go of what the dashboard says it has on disk.
 * Whatever it says, a script of a page on this origin could have written:
 * the dashboard makes drafts of it, and nothing more.
 *
 * Opened by itself it hands over what the person kept unsent on this origin
 * in a tab of its own, which a browser may keep apart from what the
 * dashboard's frame reads here (WebKit does), in two steps: a tab found at
 * the artifact's address here goes by it to the artifact's own tab on the
 * dashboard, its words along ({@link handOver}); and the dashboard, once it
 * has them on disk, sends the tab back to let go of them
 * ({@link handedOver}).
 */
import { artifactTabPath } from "@cawco/core/preview/routes";
import {
  draftsIn,
  OLD_COPY,
  refusedKeys,
  UNSENT_ASKED,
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

/**
 * The tab goes on to artifact `id`'s own tab on dashboard `to`, with what
 * this origin kept unsent of it (hub preview-server/serve.ts `toOwnTab`).
 * Any site can open this address, so it goes to a dashboard alone, which
 * takes what it brings for drafts. Words that couldn't be read stay here.
 */
const handOver = async (id: string, to: string) => {
  if (!parents.includes(to)) {
    return;
  }
  const { drafts } = await readOne(id, (await oldCopies()).includes(id)).catch(
    (error: unknown) => {
      console.warn(`[cawco] ${OLD_COPY}${id} couldn't be read:`, error);
      return { drafts: [] };
    }
  );
  location.replace(
    `${to}${artifactTabPath(id)}${
      drafts.length > 0
        ? `?${UNSENT_ASKED}#${encodeURIComponent(JSON.stringify(drafts))}`
        : ""
    }`
  );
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
  location.replace(`${from}${artifactTabPath(id)}`);
};

/** A tab of its own here: on its way to the dashboard, or sent back by it. */
const alone = () => {
  const on = new URLSearchParams(location.hash.slice(1));
  const [of, to] = [on.get("of"), on.get("to")];
  return of && to ? handOver(of, to) : handedOver();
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
(window.parent === window ? alone() : main()).catch((error: unknown) => {
  console.warn("[cawco] this origin's unsent words couldn't be read:", error);
});
