/**
 * Files the hub holds, sent to a machine: what a session hands another by
 * name (handed-inputs.ts) and a project's story files (ui-mocks.ts), into
 * the inputs folder a place has there (core `InputsPlace`).
 */
import { readRange } from "@cawco/core/file-range";
import { workWords } from "@cawco/core/words/work";
import {
  CONTROL_INPUTS_WRITE,
  type InputPiece,
  type InputsPlace,
  inputBatches,
} from "@cawco/core/workspace/controls";
import type { MachineCall } from "./machine-answers";

/** A file on the hub's disk a handed input is read from, range by range, as it is sent: an item's asset. */
export interface HandedOnDisk {
  /** Its real path. */
  real: string;
  /** Its bytes as it was resolved. */
  size: number;
}

/** A handed file's bytes once made for its reader: in hand, or on the hub's disk. */
export type HandedBytes = Buffer | HandedOnDisk;

/** How many bytes `bytes` holds. */
export const handedSize = (bytes: HandedBytes): number =>
  Buffer.isBuffer(bytes) ? bytes.length : bytes.size;

/**
 * `length` bytes of `bytes` from `at`, read off the disk only now, as they
 * are sent (core `readRange`); a throw in words when the file ends short of
 * them, having shrunk since it was resolved.
 */
const handedRange = async (
  bytes: HandedBytes,
  at: number,
  length: number
): Promise<Buffer> => {
  if (Buffer.isBuffer(bytes)) {
    return bytes.subarray(at, at + length);
  }
  const range = await readRange(bytes.real, at, length);
  if (range.length < length) {
    throw new Error(
      workWords.inputChanged(bytes.real, bytes.size, at + range.length)
    );
  }
  return range;
};

/** What the hub writes is its reader's to read and write. */
export const OWNER_ONLY_MODE = 0o600;

/** A file the hub holds, made and sized, as it goes to a machine. */
export interface HeldFile {
  bytes: HandedBytes;
  name: string;
  size: number;
}

/**
 * `held` written into the inputs folder of `place` on `machineId`, batch by
 * batch as core `inputBatches` plans them; the folder as that machine names
 * it, none for no file.
 */
export const sendHeld = async (
  call: MachineCall,
  machineId: string,
  place: InputsPlace,
  held: readonly HeldFile[]
): Promise<string | undefined> => {
  let folder: string | undefined;
  for (const batch of inputBatches(held)) {
    const pieces: InputPiece[] = [];
    for (const { file, at, length, last } of batch) {
      pieces.push({
        name: file.name,
        mode: OWNER_ONLY_MODE,
        at,
        last,
        content: (await handedRange(file.bytes, at, length)).toString("base64"),
      });
    }
    ({ folder } = await call(machineId, CONTROL_INPUTS_WRITE, [place, pieces]));
  }
  return folder;
};
