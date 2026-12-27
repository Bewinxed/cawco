/**
 * The page behind a WebAuthn ceremony. Chromium hands its proxy extension a
 * request's origin and nothing of the page that asked, and tells it when a
 * page aborts a request, never when its time runs out or when the page itself
 * goes: reloaded, left, closed or crashed, its request is dropped without a
 * word (content authenticator_common_impl.cc, whose destructor cancels
 * nothing). So the page in front of the person is read for a document that
 * could have asked, and followed until that document is gone.
 */
import { isRecord } from "@cawco/core/is-record";
import { Deferred, Effect } from "effect";
import { z } from "zod";
import { CdpLink } from "./cdp-takeover";

/** A request, as far as it says who asked. */
export interface Asked {
  /** When it was made, on this process's `performance.now()` clock. */
  at: number;
  /** The asking document's origin. */
  origin: string;
  /** Whether every frame above the asking one is of its origin; false for a cross-origin frame's. */
  sameOriginWithAncestors: boolean;
}

/** A page's document that asked, followed. */
export interface Asker {
  /** Settles once the document is gone: its page or frame reloaded, left, closed or crashed, or the browser itself ended. */
  gone: Deferred.Deferred<void>;
  /** Stops following it. */
  letGo: () => void;
}

const Frame = z.object({
  id: z.string(),
  loaderId: z.string(),
  securityOrigin: z.string(),
});

/** A document of the page: its frame's, on the DevTools session that frame answers on. */
interface Doc extends z.infer<typeof Frame> {
  session: string;
}

/** `Page.getFrameTree`'s frames, a parent before its children. */
const framesIn = (tree: unknown): z.infer<typeof Frame>[] => {
  if (!isRecord(tree)) {
    return [];
  }
  const frame = Frame.safeParse(tree.frame);
  const children = Array.isArray(tree.childFrames) ? tree.childFrames : [];
  return [
    ...(frame.success ? [frame.data] : []),
    ...children.flatMap(framesIn),
  ];
};

const Attached = z.object({
  sessionId: z.string(),
  targetInfo: z.object({ type: z.literal("iframe") }),
});

/** A frame's `Page.frameNavigated`: the document it holds from here. */
const Navigated = z.object({
  frame: z.object({ id: z.string(), loaderId: z.string() }),
});

/** The world a document's age is read in: its own, so no script of the page's answers for it. */
const WORLD = "cawco-passkey";

/** How long the document has stood, ms: since it was made, as the page before it still ran while its navigation loaded. */
const AGE =
  "performance.now() - (performance.timing.domLoading - performance.timing.navigationStart)";

const Aged = z.object({ result: z.object({ value: z.number() }) });

/** Page `targetId`'s frames, those of other sites on sessions of their own, read and followed on one connection. */
class PageDocs {
  readonly gone = Deferred.makeUnsafe<void>();
  readonly #link: CdpLink;
  /** The cross-site frames attached under each session. */
  readonly #under = new Map<string, string[]>();
  /** The document each frame last went to, as its events say. */
  readonly #moved = new Map<string, string>();
  /** Frames and sessions that ended. */
  readonly #ended = new Set<string>();
  /** The documents followed; undefined until some are. */
  #followed: Doc[] | undefined;

  constructor(link: CdpLink) {
    this.#link = link;
    link.onClose = () => this.#end();
    link.onEvent = ({ method, params, sessionId = "" }) => {
      if (method === "Target.attachedToTarget") {
        const attached = Attached.safeParse(params);
        if (attached.success) {
          const under = this.#under.get(sessionId) ?? [];
          this.#under.set(sessionId, [...under, attached.data.sessionId]);
        }
        return;
      }
      if (method === "Page.frameNavigated") {
        const to = Navigated.safeParse(params);
        if (to.success) {
          this.#moved.set(to.data.frame.id, to.data.frame.loaderId);
        }
      } else if (method === "Page.frameDetached") {
        this.#ended.add(String(params?.frameId));
      } else if (method === "Target.detachedFromTarget") {
        this.#ended.add(String(params?.sessionId));
      } else if (method === "Inspector.targetCrashed") {
        this.#ended.add(sessionId);
      }
      this.#check();
    };
  }

  #stands({ id, loaderId, session }: Doc): boolean {
    return (
      (this.#moved.get(id) ?? loaderId) === loaderId &&
      !this.#ended.has(id) &&
      !this.#ended.has(session)
    );
  }

  #check(): void {
    if (this.#followed && !this.#followed.some((doc) => this.#stands(doc))) {
      this.#end();
    }
  }

  #end(): void {
    Deferred.doneUnsafe(this.gone, Effect.void);
  }

  /** The documents of `session`'s frame and those under it, their events heard from here on. */
  read(session: string): Effect.Effect<Doc[], Error> {
    return Effect.gen({ self: this }, function* () {
      const link = this.#link;
      yield* link.request("Page.enable", {}, session);
      yield* link.request("Inspector.enable", {}, session);
      // Each cross-site frame there now is attached before this answers.
      yield* link.request(
        "Target.setAutoAttach",
        {
          autoAttach: true,
          waitForDebuggerOnStart: false,
          flatten: true,
          filter: [{ type: "iframe" }],
        },
        session
      );
      const { frameTree } = yield* link.request(
        "Page.getFrameTree",
        {},
        session
      );
      // A frame that went as it was read has no documents to tell.
      const under = yield* Effect.forEach(
        this.#under.get(session) ?? [],
        (child) => this.read(child).pipe(Effect.orElseSucceed(() => [])),
        { concurrency: "unbounded" }
      );
      return [
        ...framesIn(frameTree).map((frame) => ({ ...frame, session })),
        ...under.flat(),
      ];
    });
  }

  /** When `doc` was made, on this process's `performance.now()` clock; never, for one that went as it was asked. */
  madeAt({ id, session }: Doc): Effect.Effect<number> {
    return Effect.gen({ self: this }, function* () {
      const { executionContextId } = yield* this.#link.request(
        "Page.createIsolatedWorld",
        { frameId: id, worldName: WORLD },
        session
      );
      const now = performance.now();
      const read = yield* this.#link.request(
        "Runtime.evaluate",
        { expression: AGE, contextId: executionContextId },
        session
      );
      const age = Aged.safeParse(read);
      return age.success
        ? now - age.data.result.value
        : Number.POSITIVE_INFINITY;
    }).pipe(Effect.orElseSucceed(() => Number.POSITIVE_INFINITY));
  }

  /** Follows `docs`: {@link PageDocs.gone} settles once none stands. */
  follow(docs: Doc[]): void {
    this.#followed = docs;
    this.#check();
  }
}

/**
 * The document of page `targetId` that made the request `asked`, in the
 * Chromium whose DevTools answer at `devtools`; undefined when the page has
 * none that could have: none of its origin where the request says it
 * stands, or none as old as the request, whose own document is gone.
 */
export const askerIn = Effect.fnUntraced(function* (
  devtools: string,
  targetId: string,
  { at, origin, sameOriginWithAncestors }: Asked
) {
  const link = yield* CdpLink.opened(devtools);
  const letGo = () => link.close();
  const docs = new PageDocs(link);
  return yield* Effect.gen(function* () {
    const { sessionId } = yield* link.request("Target.attachToTarget", {
      targetId,
      flatten: true,
    });
    const all = yield* docs.read(String(sessionId));
    // A page's main frame is named as the page is.
    const top = all.find(({ id }) => id === targetId);
    const could = all.filter(
      (doc) =>
        doc.securityOrigin === origin &&
        (sameOriginWithAncestors ? top?.securityOrigin === origin : doc !== top)
    );
    const askers = yield* Effect.filter(
      could,
      (doc) => Effect.map(docs.madeAt(doc), (made) => made <= at),
      { concurrency: "unbounded" }
    );
    if (askers.length === 0) {
      letGo();
      return;
    }
    docs.follow(askers);
    return { gone: docs.gone, letGo } satisfies Asker;
  }).pipe(Effect.onError(() => Effect.sync(letGo)));
});
