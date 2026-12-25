/**
 * The dashboard's half of keeping what the person types and picks on a page
 * (core typed-words.ts, which says how and why): it answers the page's
 * witness with a port, on which the page's worker says each field as it is
 * typed and a worker of the dashboard's own writes it to this device's disk
 * (typed-keepers.ts), and hands the next load what earlier ones left.
 *
 * The page is believed only as the document this dashboard loaded: the first
 * word of each load is its witness's, said before any script of the page's
 * runs, and only the worker it was made for can say it again on the port. So
 * nothing a script writes is ever kept as the person's, nor read by one.
 *
 * Each load's records are its own, whatever other tab or panel shows the same
 * page, until that load is gone: only then are they another's to put back.
 */
import { newId } from "@cawco/core/comments/model";
import { detach } from "@cawco/core/detach";
import { isRecord } from "@cawco/core/is-record";
import { KEEPER, KEEPS_ASKED, type TypedRecord } from "@cawco/core/typed-words";
import { z } from "zod";
import {
  readJson,
  storedKeys,
  unstore,
  writeJson,
} from "#lib/platform/storage.js";
import type { FromTypedDisk } from "./typed-disk";
import TypedDisk from "./typed-disk.ts?worker";
import { type FromDisk, type ToDisk, typedKeepers } from "./typed-keepers";
import { drafted, type TypedKept, typedOf } from "./unsent-store";

/** How long the other tabs have to say which loads still stand there, ms. A tab the browser has put to sleep says nothing, and its page's words are as they were when it slept. Our call. */
const STANDS_MS = 250;

/** One load of a page here, and the window it stands in. */
interface Load {
  artifact: string;
  /** Another load stands in its window now. */
  over: boolean;
  window: Window;
}
/** The loads made here, by name. */
const loads = new Map<string, Load>();
const standsHere = (name: string): boolean => {
  const load = loads.get(name);
  return load !== undefined && !load.over && !load.window.closed;
};

/** The other tabs, asked which of some loads stand there. */
type Asked = { ask: string; loads: string[] } | { of: string; stand: string[] };
let tabs: BroadcastChannel | null = null;
const answers = new Map<string, (stand: string[]) => void>();
const channel = (): BroadcastChannel => {
  if (!tabs) {
    const opened = new BroadcastChannel("cawco-typed");
    opened.onmessage = ({ data }: MessageEvent<Asked>) => {
      if ("of" in data) {
        answers.get(data.of)?.(data.stand);
        return;
      }
      const stand = data.loads.filter(standsHere);
      if (stand.length > 0) {
        opened.postMessage({ of: data.ask, stand } satisfies Asked);
      }
    };
    tabs = opened;
  }
  return tabs;
};
/** Those of `names` that stand in no tab of this browser. */
const goneOf = async (names: string[]): Promise<Set<string>> => {
  const gone = new Set(names.filter((name) => !standsHere(name)));
  if (gone.size === 0) {
    return gone;
  }
  const ask = newId();
  answers.set(ask, (stand) => {
    for (const name of stand) {
      gone.delete(name);
    }
  });
  channel().postMessage({ ask, loads: [...gone] } satisfies Asked);
  await new Promise((resolve) => setTimeout(resolve, STANDS_MS));
  answers.delete(ask);
  return gone;
};

/** The loads asked to be kept, their own worker not heard yet, by name. */
const waiting = new Map<string, Load>();

/**
 * What a record is while it waits behind a write of the disk's that hasn't
 * landed: noted where the browser keeps it at once, for a page that goes
 * meanwhile takes every write in line with it. Let go once it stands on disk.
 */
const NOTED = "cawco-typed:";
const NotedSchema = z.object({
  ids: z.object({ entry: z.string(), pin: z.string() }),
  load: z.string(),
  record: z.custom<TypedRecord>(isRecord),
}) satisfies z.ZodType<TypedKept>;
/** The records of artifact `id` noted so, each by its key. */
const notedOf = (id: string): { key: string; typed: TypedKept }[] =>
  storedKeys("local").flatMap((at) => {
    const typed = at.startsWith(`${NOTED}${id}:`)
      ? readJson(at, NotedSchema.nullable(), null)
      : null;
    return typed ? [{ key: at.slice(NOTED.length), typed }] : [];
  });

/** What loads gone since left on `load`'s page, handed to it: as it opens, and as its tab is shown again. */
const hand = async (name: string): Promise<void> => {
  const load = loads.get(name);
  if (!(load && standsHere(name))) {
    return;
  }
  const noted = notedOf(load.artifact);
  const kept = (await typedOf(load.artifact)).filter(
    ({ key }) => !noted.some((one) => one.key === key)
  );
  const all = [...kept, ...noted].filter(({ typed }) => typed.load !== name);
  const gone = await goneOf([...new Set(all.map(({ typed }) => typed.load))]);
  const left = all.filter(({ typed }) => gone.has(typed.load));
  if (left.length > 0) {
    disk({ left, load: name });
  }
};

/** Load `name` is the page's own: its words are kept from now on. */
const believed = (name: string): void => {
  const load = waiting.get(name);
  waiting.delete(name);
  if (!load) {
    return;
  }
  loads.set(name, load);
  channel();
  const again = () => {
    if (!standsHere(name)) {
      document.removeEventListener("visibilitychange", again);
      loads.delete(name);
    } else if (document.visibilityState === "visible") {
      detach(hand(name), "what was typed on a page read again");
    }
  };
  document.addEventListener("visibilitychange", again);
  detach(hand(name), "what was typed on a page read");
};

const heardDisk = (data: FromDisk): void => {
  if ("believed" in data) {
    believed(data.believed);
  } else if ("waits" in data) {
    writeJson(`${NOTED}${data.waits}`, data.typed);
  } else if ("stand" in data) {
    for (const key of data.stand) {
      unstore("local", `${NOTED}${key}`);
    }
  } else {
    drafted(data.drafted);
  }
};

/** How long the worker has to say it runs, ms: the page's own worker holds what is typed meanwhile, which a page gone takes with it. Our call: it starts in some tens. */
const STARTS_MS = 2000;

/** Tells what writes them, with the port that comes with it. */
type Tell = (message: ToDisk, port?: MessagePort) => void;
let writes: Tell | null = null;
/**
 * Tells what writes them (typed-keepers.ts), started with the first page
 * that asks: a worker of the dashboard's own, or this page itself where the
 * worker doesn't start (its file not served as the dashboard restarts, a
 * policy that refuses it). What is said before either runs waits for it.
 */
const disk: Tell = (message, port) => {
  writes ??= startDisk();
  writes(message, port);
};
const startDisk = (): Tell => {
  const early: Parameters<Tell>[] = [];
  let to: Tell = (...said) => early.push(said);
  const runs = (tell: Tell) => {
    to = tell;
    for (const said of early.splice(0)) {
      tell(...said);
    }
  };
  const worker = started();
  let settled = false;
  const here = () => {
    if (!settled) {
      settled = true;
      worker?.terminate();
      runs(typedKeepers(heardDisk));
    }
  };
  if (worker) {
    worker.onmessage = ({ data }: MessageEvent<FromTypedDisk>) => {
      if (!("up" in data)) {
        heardDisk(data);
      } else if (!settled) {
        settled = true;
        runs((message, port) =>
          worker.postMessage(message, port ? [port] : [])
        );
      }
    };
    worker.onerror = here;
    setTimeout(here, STARTS_MS);
  } else {
    here();
  }
  return (...said) => to(...said);
};
/** The worker, on its way; null where this page may start none. */
const started = (): Worker | null => {
  try {
    return new TypedDisk();
  } catch {
    return null;
  }
};

/** The loads whose first word came: any after it is not the witness's. */
const heardFrom = new WeakSet<object>();

/**
 * `event`, from the page's own frame and origin, where it is the witness's
 * asking for what is typed on artifact `artifact` to be kept; `load` stands
 * for the address the frame was given, one load's alone. Whether it was.
 */
export const keepsTyped = (
  event: MessageEvent,
  artifact: string,
  load: object
): boolean => {
  const { data, origin, source } = event;
  if (data?.type !== KEEPS_ASKED || typeof data.own !== "string") {
    return false;
  }
  if (heardFrom.has(load) || !source) {
    return true;
  }
  heardFrom.add(load);
  const { own } = data;
  const page = source as Window;
  for (const one of loads.values()) {
    one.over ||= one.window === page;
  }
  const name = newId();
  waiting.set(name, { artifact, over: false, window: page });
  const { port1, port2 } = new MessageChannel();
  disk({ artifact, load: name, own }, port1);
  page.postMessage({ type: KEEPER }, origin, [port2]);
  return true;
};
