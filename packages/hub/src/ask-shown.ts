/**
 * The pictures and clips a question shows (core ask-card.ts `Shown`: a
 * still `{ image }`, a clip `{ video }`), held by the hub under the ask's id
 * so every surface draws them while the asking machine is away (tsk-676).
 * Each is copied once as the question is asked ({@link AskShown.hold}),
 * a part at a time (media-parts.ts), from where its name points (core
 * inline-blocks.ts `blockFile`: an absolute path on the asker's machine,
 * or a path in its project's folder), and kept on the hub's disk beside
 * its media type. `GET /api/asks/:id/shown` serves the held copy; until
 * one is held (its copy under way, or the first found the machine away)
 * it serves the file where it is, the way the transcript does, and starts
 * the copy. They stay as long as the ask's row does. A design
 * a question shows is its artifact, which the hub holds already: it is kept
 * by its whole id ({@link AskShown.designs}).
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { CardQuestion, Shown } from "@cawco/core/ask-card";
import type { AskRecord } from "@cawco/core/asks";
import { detach } from "@cawco/core/detach";
import { blockFile } from "@cawco/core/inline-blocks";
import { makeKeyedLock } from "@cawco/core/keyed-lock";
import type { InstanceRow } from "@cawco/core/protocol";
import { writeStateFile } from "@cawco/core/state-file";
import { unstopped } from "@cawco/core/words/ask-lines";
import { Effect, Result } from "effect";
import { ElysiaStatus } from "elysia";
import type { HubLifetimeShape } from "./lifetime";
import {
  isPart,
  type MediaRange,
  openMedia,
  type PartRead,
  placeMedia,
  type ReadPart,
} from "./media-parts";
import { folderFileRaw } from "./project-folder";
import type { AnyProblem } from "./refusal";

/**
 * Where a shown picture or clip is served from: a file on the hub's disk
 * (its held copy, or its project folder's file), or its machine's file, a
 * part at a time.
 */
export type ShownFile =
  { file: string; mediaType: string } | { machineId: string; parts: ReadPart };

/** Why a shown file can't be served: none such, or its source can't be read now. */
interface ShownMissing {
  detail: string;
  status: 404 | 503;
}

export interface AskShownDeps {
  /** The whole id of the artifact a session names by its name, handle or id, or why it names none. */
  readonly artifactNamed: (
    instanceId: string,
    asked: string
  ) => string | AnyProblem;
  /** The ask, as the hub keeps it. */
  readonly ask: (id: string) => AskRecord | undefined;
  /** The session that asked, as the hub holds it now. */
  readonly instance: (instanceId: string) => InstanceRow | undefined;
  /** The hub's lifetime, which a copy runs on: the hub's close ends one under way. */
  readonly lifetime: Pick<HubLifetimeShape, "run">;
  /** A part of a file off a machine's disk (fleet-sources.ts `readMachineMedia`). */
  readonly readMachineMedia: (
    machineId: string,
    path: string,
    range: MediaRange
  ) => Promise<PartRead>;
  /** The folder held pictures are kept under, one folder per ask. */
  readonly root: string;
}

/** Where a shown thing stands in its ask: its question, and its option when an option's. */
interface ShownAt {
  option?: number;
  question: number;
}

/** The media types a card draws. */
const SEEN = /^(?:image|video)\//u;

/** The file name a shown thing is held under. */
const keyOf = (at: ShownAt): string =>
  at.option === undefined ? `q${at.question}` : `q${at.question}-o${at.option}`;

/** What `ask` shows at `at`; undefined for none. */
const shownOf = (ask: AskRecord, at: ShownAt): Shown | undefined => {
  if (ask.asked.kind !== "question") {
    return;
  }
  const question = ask.asked.questions[at.question];
  return at.option === undefined
    ? question?.shows
    : question?.options[at.option]?.shows;
};

/** Each still and clip `questions` show, with where it stands. */
const filesOf = (
  questions: readonly CardQuestion[]
): { at: ShownAt; file: string }[] => {
  const fileIn = (shown: Shown | undefined) => {
    if (shown && "image" in shown) {
      return shown.image;
    }
    if (shown && "video" in shown) {
      return shown.video;
    }
  };
  return questions.flatMap((question, at) => {
    const own = fileIn(question.shows);
    return [
      ...(own ? [{ at: { question: at }, file: own }] : []),
      ...question.options.flatMap((option, place) => {
        const file = fileIn(option.shows);
        return file ? [{ at: { question: at, option: place }, file }] : [];
      }),
    ];
  });
};

/** The first byte of a file: what tells it is there, read off its machine. */
const FIRST_BYTE: MediaRange = { start: 0, end: 0 };

export const createAskShown = (deps: AskShownDeps) => {
  const folder = (id: string) => join(deps.root, id);
  /** One copy of a shown file at a time: a look while the question's own copy is under way waits on it, and copies nothing again. */
  const copies = makeKeyedLock<string>();

  /** The held copy of `key` in ask `id`'s folder; null while none is held. */
  const held = (id: string, key: string): ShownFile | null => {
    const file = join(folder(id), key);
    const type = join(folder(id), `${key}.type`);
    // The type is written once the copy is whole.
    return existsSync(type) && existsSync(file)
      ? { file, mediaType: readFileSync(type, "utf8") }
      : null;
  };

  /** A path in the asker's project's folder, or why it can't be read. */
  const fromFolder = async (
    asker: InstanceRow | undefined,
    file: string,
    path: string
  ): Promise<ShownFile | ShownMissing> => {
    if (!asker?.projectId) {
      return {
        status: 404,
        detail: `${file} is a project folder's path, and its session is in no project.`,
      };
    }
    const mediaType = Bun.file(path).type;
    if (!SEEN.test(mediaType)) {
      return { status: 404, detail: `${file} is no picture or clip.` };
    }
    // Served and copied from the disk as it reads: no size bounds it.
    const found = await folderFileRaw(
      asker.projectId,
      path,
      Number.POSITIVE_INFINITY
    );
    if (found instanceof ElysiaStatus) {
      return { status: 404, detail: found.response.detail };
    }
    return { file: found.real, mediaType };
  };

  /** A path on the asker's machine, read a part at a time. */
  const fromMachine = (
    asker: InstanceRow | undefined,
    path: string
  ): ShownFile | ShownMissing =>
    asker
      ? {
          machineId: asker.machineId,
          parts: (range) => deps.readMachineMedia(asker.machineId, path, range),
        }
      : { status: 404, detail: "The session that asked is gone." };

  /** Where `file` is read for `asker`, or why it can't be. */
  const readSource = (
    asker: InstanceRow | undefined,
    file: string
  ): Promise<ShownFile | ShownMissing> => {
    const named = blockFile(file);
    if (!named) {
      return Promise.resolve({
        status: 404,
        detail: `${file} names no file a card shows.`,
      });
    }
    return named.on === "folder"
      ? fromFolder(asker, file, named.path)
      : Promise.resolve(fromMachine(asker, named.path));
  };

  /** Why `file` can't be shown for `asker` now: a 404 when it isn't there, a 503 when its machine is away; undefined when it is there. */
  const unreadable = async (
    asker: InstanceRow,
    file: string
  ): Promise<ShownMissing | undefined> => {
    const source = await readSource(asker, file);
    if ("status" in source) {
      return source;
    }
    if (!("parts" in source)) {
      return;
    }
    const first = await source.parts(FIRST_BYTE);
    if (isPart(first)) {
      return;
    }
    return typeof first === "string"
      ? { status: 503, detail: `${file}'s machine is ${first}.` }
      : { status: 404, detail: first.refused };
  };

  /** `file` of ask `ask` at `key`, copied to the hub's disk a part at a time and held; or why it wasn't. */
  const take = (
    ask: AskRecord,
    key: string,
    file: string
  ): Promise<ShownFile | ShownMissing> =>
    copies.run(`${ask.id}/${key}`, async () => {
      const kept = held(ask.id, key);
      if (kept) {
        return kept;
      }
      const source = await readSource(deps.instance(ask.instanceId), file);
      if ("status" in source) {
        return source;
      }
      const to = join(folder(ask.id), key);
      const placed = await deps.lifetime.run(
        openMedia(source).pipe(
          Effect.flatMap((opened) =>
            placeMedia(opened, to).pipe(Effect.as(opened.mediaType))
          ),
          Effect.result
        )
      );
      if (Result.isFailure(placed)) {
        const { reason, detail } = placed.failure;
        return {
          status: reason === "offline" || reason === "timeout" ? 503 : 404,
          detail: `${file}: ${detail}`,
        };
      }
      await writeStateFile(join(folder(ask.id), `${key}.type`), placed.success);
      return { file: to, mediaType: placed.success };
    });

  /** {@link take}, its failure said in the hub's log. */
  const holdOne = async (ask: AskRecord, key: string, file: string) => {
    const read = await take(ask, key, file);
    if ("status" in read) {
      console.warn(`[asks] ${ask.id} holds no copy of ${file}: ${read.detail}`);
    }
  };

  /** `shows` with its design named by its whole id, or why it names none added to `unnamed`. */
  const designOf = (
    asker: InstanceRow,
    { shows }: { shows?: Shown },
    unnamed: string[]
  ): { shows?: Shown } => {
    if (!(shows && "artifact" in shows)) {
      return {};
    }
    const id = deps.artifactNamed(asker.id, shows.artifact);
    if (typeof id !== "string") {
      unnamed.push(id.response.detail);
      return {};
    }
    return { shows: { ...shows, artifact: id } };
  };

  return {
    /** `questions` with each design they show named by its whole id; a sentence their asker reads when one names none. */
    designs: (
      asker: InstanceRow,
      questions: readonly CardQuestion[]
    ): CardQuestion[] | string => {
      const unnamed: string[] = [];
      const named = questions.map((question) => ({
        ...question,
        ...designOf(asker, question, unnamed),
        options: question.options.map((option) => ({
          ...option,
          ...designOf(asker, option, unnamed),
        })),
      }));
      return unnamed.length > 0
        ? `${unnamed.join(" ")} Nothing was asked.`
        : named;
    },

    /**
     * Why `questions` can't be asked for a still or clip that isn't where it
     * is named, in a sentence its asker reads; undefined when each is there,
     * or its machine only is away, which the first look reads it from.
     */
    unread: async (
      asker: InstanceRow,
      questions: readonly CardQuestion[]
    ): Promise<string | undefined> => {
      const missing: string[] = [];
      for (const { file } of filesOf(questions)) {
        const read = await unreadable(asker, file);
        if (read?.status === 404) {
          missing.push(read.detail);
        }
      }
      return missing.length > 0
        ? `What a question shows can't be read: ${missing.map(unstopped).join("; ")}. Name each by its absolute path on your machine, or its path in the project's folder. Nothing was asked.`
        : undefined;
    },

    /**
     * Every still and clip `ask` shows, copied and held now; each one that
     * can't be is said in the hub's log, and its route reads it where it
     * is when it is asked for.
     */
    hold: async (ask: AskRecord): Promise<void> => {
      const { asked } = ask;
      const files = asked.kind === "question" ? filesOf(asked.questions) : [];
      for (const { at, file } of files) {
        await holdOne(ask, keyOf(at), file);
      }
    },

    /**
     * Where what ask `id` shows at `at` is served from: its held copy; else
     * the file where it is, its copy started; or why it can't be served.
     */
    read: async (
      id: string,
      at: ShownAt
    ): Promise<ShownFile | ShownMissing> => {
      const ask = deps.ask(id);
      const shown = ask ? shownOf(ask, at) : undefined;
      if (!(ask && shown && ("image" in shown || "video" in shown))) {
        return {
          status: 404,
          detail: `${id} shows no picture or clip there.`,
        };
      }
      const key = keyOf(at);
      const kept = held(id, key);
      if (kept) {
        return kept;
      }
      const file = "image" in shown ? shown.image : shown.video;
      const source = await readSource(deps.instance(ask.instanceId), file);
      if (!("status" in source)) {
        // The copy runs on without the look that started it.
        detach(holdOne(ask, key, file), `ask ${id}'s pictures`);
      }
      return source;
    },
  };
};

export type AskShown = ReturnType<typeof createAskShown>;
