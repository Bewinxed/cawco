import { madeWords } from "@cawco/core/words/made";
import type { ServedFile } from "#lib/platform/hub-file.js";
import { failureWords, hubAsk, hubRefusal } from "#lib/platform/hub-read.js";

/**
 * Why the hub didn't serve picture, clip or sound `name`, in its words; null
 * where it did, and this browser could not draw it. The platform says
 * nothing of why it could not, so the file its element shows is asked once
 * more, to read the hub's refusal.
 */
export const mediaRefused = (
  file: ServedFile,
  name: string
): Promise<string | null> =>
  hubAsk(file.ask()).then(
    (asked) =>
      asked.ok
        ? null
        : failureWords(hubRefusal(asked.refused, madeWords.notShownThen(name))),
    (error: unknown) => failureWords(error)
  );

/** Why `name` didn't show, in a line said in its place (TaskOutput, MediaPlayer). */
export const mediaProblem = async (
  file: ServedFile,
  name: string
): Promise<string> =>
  (await mediaRefused(file, name)) ?? madeWords.notShown(name);
