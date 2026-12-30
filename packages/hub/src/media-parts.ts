/**
 * A picture, video or sound of any size, read a part at a time: off a
 * machine, each part one `fs media` frame of at most core
 * `MEDIA_PART_BYTES` (agent fs.ts); off the hub's own disk, as its file
 * reads. Neither a frame nor the hub ever holds a file whole.
 *
 * The shape is SFTP's read (draft-ietf-secsh-filexfer, SSH_FXP_READ) and
 * 9P's Tread, how established servers move a large file over a framed
 * transport: the reader asks for the bytes at an offset, up to a size the
 * transport bounds, the server answers with at most that, and the reader
 * asks on from where the answer stopped. Here the asker is the hub, which
 * asks for the next part only as whoever it serves reads on: a browser
 * (a `ReadableStream` pulled as its socket drains) or a copy on the hub's
 * disk.
 */
import { open, unlink } from "node:fs/promises";
import { dirname } from "node:path";
import { makeFolder } from "@cawco/core/folders";
import { MEDIA_PART_BYTES } from "@cawco/core/protocol";
import { placeStreamedFile, temporaryFor } from "@cawco/core/state-file";
import { Effect, Option, Schema, Stream } from "effect";

/** Bytes of a file by their places, `end` among them. */
export interface MediaRange {
  end: number;
  start: number;
}

/** One part of a file: its bytes, where they start, the whole file's size, and what the file is. */
export interface MediaPart {
  bytes: Uint8Array<ArrayBuffer>;
  mediaType: string;
  size: number;
  start: number;
}

/** A part read, or why none was: its machine not connected, not answering, or refusing (with its own words). */
export type PartRead = MediaPart | "offline" | "timeout" | { refused: string };

/** Reads the part of one file a range asks for (fleet-sources.ts `readMachineMedia`, for one file). */
export type ReadPart = (range: MediaRange) => Promise<PartRead>;

/** Why a file read by parts stopped: its first part's reason, or the file changing between two parts. */
export class MediaUnread extends Schema.TaggedError<MediaUnread>()(
  "MediaUnread",
  {
    reason: Schema.Literals(["offline", "timeout", "refused", "changed"]),
    detail: Schema.String,
  }
) {}

/** Where a copy is made from: a file read a part at a time, a file on the hub's disk, or bytes in hand. */
export type MediaSource =
  | { readonly parts: ReadPart }
  | { readonly file: string; readonly mediaType: string }
  | { readonly bytes: Uint8Array; readonly mediaType: string };

/** Whether a read gave a part. */
export const isPart = (read: PartRead): read is MediaPart =>
  typeof read === "object" && "bytes" in read;

/** The range of one part from `start`, `end` at most. */
const partFrom = (
  start: number,
  end = Number.POSITIVE_INFINITY
): MediaRange => ({
  start,
  end: Math.min(end, start + MEDIA_PART_BYTES - 1),
});

/** `read` of `range`, its failure a {@link MediaUnread}. */
const partAt = (read: ReadPart, range: MediaRange) =>
  Effect.promise(() => read(range)).pipe(
    Effect.flatMap((part) => {
      if (isPart(part)) {
        return Effect.succeed(part);
      }
      return Effect.fail(
        typeof part === "string"
          ? new MediaUnread({
              reason: part,
              detail: `its machine is ${part === "offline" ? "not connected" : "not answering"}`,
            })
          : new MediaUnread({ reason: "refused", detail: part.refused })
      );
    })
  );

/**
 * The bytes of the file `first` is a part of, from where `first` stops to
 * `end`: each next part read as the one before is taken. A part that finds
 * the file at another size, or none of it before `end`, ends it: the file
 * was rewritten between two parts, and its bytes would be two files'.
 */
const partsAfter = (
  read: ReadPart,
  first: MediaPart,
  end: number
): Stream.Stream<Uint8Array, MediaUnread> =>
  Stream.paginate(first.start + first.bytes.byteLength, (start) =>
    start > end
      ? Effect.succeed([[], Option.none()] as const)
      : partAt(read, partFrom(start, end)).pipe(
          Effect.flatMap((part) => {
            const next = start + part.bytes.byteLength;
            return part.size === first.size && next > start
              ? Effect.succeed([
                  [part.bytes],
                  next > end ? Option.none() : Option.some(next),
                ] as const)
              : Effect.fail(
                  new MediaUnread({
                    reason: "changed",
                    detail: "it changed while it was read",
                  })
                );
          })
        )
  );

/** A file read whole as a stream of its parts, with its size and what it is. */
export interface OpenedMedia {
  chunks: Stream.Stream<Uint8Array, MediaUnread>;
  mediaType: string;
  size: number;
}

/** `source` opened for a read from its first byte to its last ({@link MediaSource}). */
export const openMedia = (
  source: MediaSource
): Effect.Effect<OpenedMedia, MediaUnread> => {
  if ("bytes" in source) {
    return Effect.succeed({
      chunks: Stream.make(source.bytes),
      mediaType: source.mediaType,
      size: source.bytes.byteLength,
    });
  }
  if ("file" in source) {
    const file = Bun.file(source.file);
    return Effect.succeed({
      chunks: Stream.fromReadableStream({
        evaluate: () => file.stream(),
        onError: (error) =>
          new MediaUnread({ reason: "refused", detail: String(error) }),
      }),
      mediaType: source.mediaType,
      size: file.size,
    });
  }
  return partAt(source.parts, partFrom(0)).pipe(
    Effect.map((first) => ({
      chunks: Stream.concat(
        Stream.make(first.bytes),
        partsAfter(source.parts, first, first.size - 1)
      ),
      mediaType: first.mediaType,
      size: first.size,
    }))
  );
};

/**
 * The file `read` reads, as a source to copy and its size, from its first
 * part: that part itself when it is the file whole, else the file read on
 * a part at a time; or why its first part couldn't be read.
 */
export const mediaSourceOf = async (
  read: ReadPart
): Promise<{ size: number; source: MediaSource } | PartUnread> => {
  const first = await read(partFrom(0));
  if (!isPart(first)) {
    return first;
  }
  return {
    size: first.size,
    source:
      first.bytes.byteLength >= first.size
        ? { bytes: first.bytes, mediaType: first.mediaType }
        : { parts: read },
  };
};

/** A copy written: the SHA-256 of its bytes, and how many there are. */
export interface PlacedMedia {
  sha256: string;
  size: number;
}

/**
 * `opened` written to `to` a part at a time, whole or not at all (core
 * state-file.ts `placeStreamedFile`): its fingerprint taken as its parts
 * go by, so nothing reads it again to know it.
 */
export const placeMedia = (
  opened: OpenedMedia,
  to: string
): Effect.Effect<PlacedMedia, MediaUnread> =>
  Effect.gen(function* () {
    yield* Effect.promise(() => makeFolder(dirname(to)));
    const temporary = temporaryFor(to);
    const hasher = new Bun.CryptoHasher("sha256");
    let size = 0;
    yield* Effect.acquireUseRelease(
      Effect.promise(() => open(temporary, "wx")),
      (handle) =>
        Stream.runForEach(opened.chunks, (chunk) =>
          Effect.promise(async () => {
            hasher.update(chunk);
            size += chunk.byteLength;
            await handle.write(chunk);
          })
        ),
      (handle) => Effect.promise(() => handle.close())
    ).pipe(
      Effect.andThen(Effect.promise(() => placeStreamedFile(temporary, to))),
      Effect.onError(() =>
        Effect.promise(() => unlink(temporary).catch(() => undefined))
      )
    );
    return { sha256: hasher.digest("hex"), size };
  });

/** A range of one part, from a named byte. */
const RANGE = /^bytes=(\d+)-(\d*)$/u;

/**
 * The bytes a `Range` header asks for, at most one part from where it
 * starts; undefined for none, and for any other form of one (a suffix, a
 * set of ranges), which is answered as none: the file whole (RFC 9110,
 * 14.2: a server may ignore a Range).
 */
const rangeOf = (header: string | null): MediaRange | undefined => {
  const asked = RANGE.exec(header?.trim() ?? "");
  if (!asked) {
    return;
  }
  const start = Number(asked[1]);
  const end = asked[2] ? Number(asked[2]) : Number.POSITIVE_INFINITY;
  return start <= end ? partFrom(start, end) : undefined;
};

/** Why a first part wasn't read: its machine not connected, not answering, or refusing. */
export type PartUnread = Exclude<PartRead, MediaPart>;

/** Whether a read gave no part. */
export const isUnread = (answer: Blob | PartUnread): answer is PartUnread =>
  typeof answer === "string" || "refused" in answer;

/**
 * `response`, typed as the file its body carries: how every reader of the
 * route takes it (Eden's types, the wire's `application/octet-stream`, the
 * dashboard's hub-read.ts `fileOf`), which type a route's answer by what
 * its handler returns, while a body read on a part at a time is no Blob.
 */
const asFile = (response: Response): Blob => response as unknown as Blob;

const PARTIAL_CONTENT = 206;
const RANGE_NOT_SATISFIABLE = 416;

/**
 * The answer to a request for a file `read` reads by parts, with
 * `headers` beside its own; or why its first part couldn't be read.
 *
 * A range is answered with one part from where it starts: a browser
 * playing a clip asks for "the rest" (`bytes=0-`) as it starts and each
 * time it seeks, and asks on from where an answer stopped (RFC 9110,
 * 15.3.7: a 206 may hold a part of what was asked, and its Content-Range
 * says which). Safari plays nothing from a server that answers a range
 * with anything else, its first ask among them (`bytes=0-1`, two bytes).
 * No range: the file whole, its parts streamed as the browser reads them.
 * `close` lets go of what `read` holds open (a pipe) once the answer has
 * taken all it reads.
 */
export const mediaAnswer = async (
  read: ReadPart,
  header: string | null,
  headers: Record<string, string>,
  close: () => void = () => undefined
): Promise<Blob | PartUnread> => {
  const asked = rangeOf(header);
  const first = await read(asked ?? partFrom(0));
  if (!(isPart(first) && !asked && first.bytes.byteLength < first.size)) {
    close();
  }
  if (!isPart(first)) {
    return first;
  }
  const { bytes, size, start } = first;
  const own = {
    ...headers,
    "content-type": first.mediaType,
    "accept-ranges": "bytes",
  };
  if (asked && start >= size) {
    return asFile(
      new Response(null, {
        status: RANGE_NOT_SATISFIABLE,
        headers: { ...own, "content-range": `bytes */${size}` },
      })
    );
  }
  if (asked) {
    return asFile(
      new Response(bytes, {
        status: PARTIAL_CONTENT,
        headers: {
          ...own,
          "content-range": `bytes ${start}-${start + bytes.byteLength - 1}/${size}`,
        },
      })
    );
  }
  if (bytes.byteLength >= size) {
    return asFile(new Response(bytes, { headers: own }));
  }
  const whole = Stream.concat(
    Stream.make(bytes),
    partsAfter(read, first, size - 1)
  ).pipe(Stream.ensuring(Effect.sync(close)));
  return asFile(new Response(Stream.toReadableStream(whole), { headers: own }));
};
