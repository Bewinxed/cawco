/**
 * A folder cloned on macOS, on a thread of its own: the loop's side. The
 * calls that clone hold the thread that makes them (tree-clone-parts.ts), so
 * none is made here. One thread for one caller's folders, one after the
 * other, ended with them; ended early, it leaves what it had made, which is
 * its caller's to know for unfinished.
 */
import { standalone } from "@cawco/core/runtime";
import type { KeptOut } from "./kept-out";
import type { CloneAsk, CloneSaid } from "./tree-clone-parts";
import type { CloneAnswer } from "./tree-clone-worker";

/** Where the thread is: the binary's own entry when compiled, the source beside this file otherwise. */
const WORKER_URL = new URL(
  standalone
    ? "./scripts/binary/tree-clone-worker.js"
    : "./tree-clone-worker.ts",
  import.meta.url
);

/** Leaves nothing out. */
const NOTHING: KeptOut = {
  above: new Set(),
  coming: new Set(),
  out: new Set(),
};

/** What is asked of the thread for one folder, all but `from` and `into` as {@link CloneAsk} has them when they are left out: nothing left out, and copied where it can't be cloned. */
type Asked = Pick<CloneAsk, "from" | "into"> & Partial<CloneAsk>;

/** Clones one folder; fails when the thread does, or a disk has no room. */
export type CloneTree = (ask: Asked) => Promise<CloneSaid>;

/** `work` with a thread to clone on, ended as `work` ends or `signal` says: what it was cloning then fails, once the call under way is over. */
export const withCloner = async <T>(
  work: (clone: CloneTree) => Promise<T>,
  signal?: AbortSignal
): Promise<T> => {
  const thread = new Worker(WORKER_URL, { ref: false });
  let waiting: PromiseWithResolvers<CloneSaid> | undefined;
  let ended: Error | undefined;
  const lost = (why: string): void => {
    ended ??= new Error(`cloning stopped: ${why}`);
    waiting?.reject(ended);
    waiting = undefined;
  };
  thread.onmessage = ({ data }: MessageEvent<CloneAnswer>) => {
    if ("error" in data) {
      waiting?.reject(
        Object.assign(
          new Error(data.error),
          data.code ? { code: data.code } : {}
        )
      );
    } else {
      waiting?.resolve(data);
    }
    waiting = undefined;
  };
  thread.addEventListener("error", (event) => lost(event.message));
  thread.addEventListener("close", () => lost("its thread ended"));
  const stop = (): void => {
    thread.terminate();
  };
  signal?.addEventListener("abort", stop);
  const clone: CloneTree = (ask) => {
    if (ended || signal?.aborted) {
      return Promise.reject(ended ?? new Error("cloning stopped: let go"));
    }
    waiting = Promise.withResolvers<CloneSaid>();
    thread.postMessage({
      copies: true,
      isMade: false,
      kept: NOTHING,
      last: [],
      skip: [],
      ...ask,
    } satisfies CloneAsk);
    thread.ref();
    return waiting.promise.finally(() => thread.unref());
  };
  try {
    return await work(clone);
  } finally {
    signal?.removeEventListener("abort", stop);
    thread.terminate();
  }
};
