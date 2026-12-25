/**
 * The pictures and clips a question shows (core ask-card.ts `Shown`: a
 * still `{ image }`, a clip `{ video }`), held by the hub under the ask's id
 * so every surface draws them while the asking machine is away (tsk-676).
 * Each is read once as the question is asked ({@link AskShown.hold}), from
 * where its name points (core inline-blocks.ts `blockFile`: an absolute
 * path on the asker's machine, or a path in its project's folder), and
 * kept on the hub's disk beside its media type. `GET /api/asks/:id/shown`
 * serves the held copy, reading and holding it then when the first read
 * found the machine away. They stay as long as the ask's row does. A design
 * a question shows is its artifact, which the hub holds already: it is kept
 * by its whole id ({@link AskShown.designs}).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { CardQuestion, Shown } from "@cawco/core/ask-card";
import type { AskRecord } from "@cawco/core/asks";
import { blockFile } from "@cawco/core/inline-blocks";
import type { InstanceRow } from "@cawco/core/protocol";
import { MEDIA_LIMIT_BYTES } from "@cawco/core/protocol";
import { writeStateFileSync } from "@cawco/core/state-file";
import { unstopped } from "@cawco/core/words/ask-lines";
import { ElysiaStatus } from "elysia";
import { readFolderBytes } from "./project-folder";
import type { AnyProblem } from "./refusal";

/** A held picture or clip: its bytes and its media type. */
interface ShownFile {
  bytes: Uint8Array<ArrayBuffer>;
  mediaType: string;
}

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
  /** A file off a machine's disk (fleet-sources.ts `readMachineMedia`). */
  readonly readMachineMedia: (
    machineId: string,
    path: string
  ) => Promise<
    | { bytes: Uint8Array<ArrayBuffer>; mediaType: string }
    | "offline"
    | "timeout"
    | { refused: string }
  >;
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

export const createAskShown = (deps: AskShownDeps) => {
  const folder = (id: string) => join(deps.root, id);

  /** The held copy of `key` in ask `id`'s folder; null while none is held. */
  const held = (id: string, key: string): ShownFile | null => {
    try {
      const bytes = Uint8Array.from(readFileSync(join(folder(id), key)));
      const mediaType = readFileSync(join(folder(id), `${key}.type`), "utf8");
      return { bytes, mediaType };
    } catch {
      return null;
    }
  };

  /** A path in the asker's project's folder, read, or why it can't be. */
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
    const read = await readFolderBytes(
      asker.projectId,
      path,
      MEDIA_LIMIT_BYTES
    );
    if (read instanceof ElysiaStatus) {
      return { status: 404, detail: read.response.detail };
    }
    return {
      bytes: Uint8Array.from(read.bytes),
      mediaType,
    };
  };

  /** A path on the asker's machine, read, or why it can't be now. */
  const fromMachine = async (
    asker: InstanceRow | undefined,
    path: string
  ): Promise<ShownFile | ShownMissing> => {
    if (!asker) {
      return { status: 404, detail: "The session that asked is gone." };
    }
    const read = await deps.readMachineMedia(asker.machineId, path);
    if (read === "offline" || read === "timeout") {
      return {
        status: 503,
        detail: `${path} is on a machine that is ${read === "offline" ? "offline" : "not answering"}, and the hub holds no copy yet.`,
      };
    }
    return "refused" in read ? { status: 404, detail: read.refused } : read;
  };

  /** `file` read where its name points for `asker`, or why it can't be now. */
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
      : fromMachine(asker, named.path);
  };

  /** `file` of ask `ask` at `key`, read and held; or why it wasn't. */
  const take = async (
    ask: AskRecord,
    key: string,
    file: string
  ): Promise<ShownFile | ShownMissing> => {
    const read = await readSource(deps.instance(ask.instanceId), file);
    if ("bytes" in read) {
      writeStateFileSync(join(folder(ask.id), key), read.bytes);
      writeStateFileSync(join(folder(ask.id), `${key}.type`), read.mediaType);
    }
    return read;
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
        const read = await readSource(asker, file);
        if (!("bytes" in read) && read.status === 404) {
          missing.push(read.detail);
        }
      }
      return missing.length > 0
        ? `What a question shows can't be read: ${missing.map(unstopped).join("; ")}. Name each by its absolute path on your machine, or its path in the project's folder. Nothing was asked.`
        : undefined;
    },

    /**
     * Every still and clip `ask` shows, read and held now; each one that
     * can't be read is said in the hub's log, and its route reads it again
     * when it is asked for.
     */
    hold: async (ask: AskRecord): Promise<void> => {
      const { asked } = ask;
      const files = asked.kind === "question" ? filesOf(asked.questions) : [];
      for (const { at, file } of files) {
        const read = await take(ask, keyOf(at), file);
        if (!("bytes" in read)) {
          console.warn(
            `[asks] ${ask.id} holds no copy of ${file}: ${read.detail}`
          );
        }
      }
    },

    /** What ask `id` shows at `at`, as held, else read and held now; or why it can't be served. */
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
      return (
        held(id, key) ??
        (await take(ask, key, "image" in shown ? shown.image : shown.video))
      );
    },
  };
};

export type AskShown = ReturnType<typeof createAskShown>;
