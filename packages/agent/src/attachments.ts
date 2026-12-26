/**
 * Files a reader attached that are neither a picture nor text reach a
 * session as files on its own machine: each is fetched from the hub's file
 * store, written under `~/.cawco/attachments/<session>/`, and named by its
 * path in one line of the turn. Every harness reads it with its own tools.
 */
import { homedir } from "node:os";
import { join } from "node:path";
import {
  attachedFileLine,
  attachedFileName,
  type FileAttachment,
  type TextAttachment,
} from "@cawco/core/attachments";
import { heardBody, QUIET_MS, readWhileLive } from "@cawco/core/bounded";
import { isRecord } from "@cawco/core/is-record";
import type { SendPayload } from "@cawco/core/protocol";
import { isUserAnswers } from "@cawco/core/question";
import type {
  PermissionResult,
  SentMessage,
  UserAnswers,
} from "@cawco/core/session-messages";
import { writeStateFile } from "@cawco/core/state-file";
import { secondsOf } from "@cawco/core/time";
import { unhandled } from "@cawco/core/unhandled";
import { commentParts } from "@cawco/core/words-with-files";
import { delegationHubUrl } from "./delegation";
import { provenFetch } from "./hub-proof";

const attachmentsDir = (): string => join(homedir(), ".cawco", "attachments");

const fetchFailed = (file: Pick<FileAttachment, "name">, why: string): Error =>
  new Error(
    `Couldn't fetch the attached file ${file.name} from the hub: ${why}`
  );

/**
 * Puts one file on this machine for `sessionId` and answers the line that
 * names it. A file that cannot be fetched or written throws.
 */
async function deliverFile(
  sessionId: string,
  file: Pick<FileAttachment, "mediaType" | "name" | "ref">
): Promise<string> {
  const path = join(attachmentsDir(), attachedFileName(sessionId, file));
  // Waited on while its bytes arrive: its head, then each chunk.
  const read = await readWhileLive<{ bytes: Uint8Array } | { status: number }>(
    async (signal, alive) => {
      // As this machine, with its key's proof: a hub that requires paired
      // devices, and the door of an SSH-added machine, take no request
      // without one (hub hub-auth.ts).
      const response = await provenFetch(`${delegationHubUrl()}${file.ref}`, {
        signal,
      });
      alive();
      const whole = await heardBody(response, alive);
      return whole.ok
        ? { bytes: new Uint8Array(await whole.arrayBuffer()) }
        : { status: whole.status };
    }
  ).catch((error: unknown) => {
    throw fetchFailed(
      file,
      error instanceof Error ? error.message : String(error)
    );
  });
  let bytes: Uint8Array;
  switch (read.kind) {
    case "answered":
      if (!("bytes" in read.value)) {
        throw fetchFailed(file, `HTTP ${read.value.status}`);
      }
      ({ bytes } = read.value);
      break;
    case "unanswered":
      throw fetchFailed(
        file,
        `the hub sent nothing for ${secondsOf(QUIET_MS)} s`
      );
    default:
      unhandled("read", read);
  }
  await writeStateFile(path, bytes);
  return attachedFileLine(path, {
    size: bytes.byteLength,
    mediaType: file.mediaType,
  });
}

/**
 * The person's answer to a question a harness's own tool asked, as the tool
 * takes it: words alone, so each picture and file they attached to an answer
 * of their own (core words-with-files.ts) is put on this machine and named
 * after its words. One that cannot be fetched fails the answer rather than
 * reaching the session without it.
 */
export async function answerWithFiles(
  sessionId: string,
  result: PermissionResult
): Promise<PermissionResult> {
  if (!(result.behavior === "allow" && isRecord(result.updatedInput))) {
    return result;
  }
  const { answers } = result.updatedInput;
  if (!isUserAnswers(answers)) {
    return result;
  }
  const said = async (entry: string): Promise<string> => {
    const { attachments, words } = commentParts(entry);
    if (attachments.length === 0) {
      return entry;
    }
    const lines = await Promise.all(
      attachments.map((one) => deliverFile(sessionId, one))
    );
    return [words, lines.join("\n")].filter(Boolean).join("\n\n");
  };
  const told: UserAnswers = {};
  for (const [question, given] of Object.entries(answers)) {
    told[question] = Array.isArray(given)
      ? await Promise.all(given.map(said))
      : await said(given);
  }
  return {
    ...result,
    updatedInput: { ...result.updatedInput, answers: told },
  };
}

/**
 * A turn as its harness takes it: its files put on this machine and named
 * after its words, a blank line between, and the texts it folds in. A file
 * that cannot be fetched fails the send rather than reaching the session
 * without it.
 */
export async function withFiles(
  sessionId: string,
  message: SentMessage,
  attachments: SendPayload["attachments"] = []
): Promise<{ message: SentMessage; texts: TextAttachment[] }> {
  const texts = attachments.filter(
    (attachment): attachment is TextAttachment => attachment.kind === "text"
  );
  const files = attachments.filter(
    (attachment): attachment is FileAttachment => attachment.kind === "file"
  );
  if (!files.length) {
    return { message, texts };
  }
  const lines: string[] = [];
  for (const file of files) {
    lines.push(await deliverFile(sessionId, file));
  }
  const added = lines.join("\n");
  const { content } = message.message;
  return {
    texts,
    message: {
      ...message,
      message: {
        ...message.message,
        content:
          typeof content === "string"
            ? `${content}\n\n${added}`
            : [...content, { type: "text", text: added }],
      },
    },
  };
}
