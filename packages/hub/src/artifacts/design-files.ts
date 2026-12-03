/**
 * A folder's files read off a machine: a design folder's `dir`
 * (design-folder.ts), a folder preview's (preview-folder.ts), or a folder
 * preview's copy a hub from before it kept them left there
 * (folder-move.ts). Every file of it is admitted as a delegate's inputs are
 * (agent inputs.ts `admitInputs`: a session in a workspace hands only what
 * it reads itself, never what every boundary hides), then read range by
 * range as inputs cross between machines (core `inputBatches`), held to its
 * limits before a byte of it is read.
 */
import type { InstanceRow } from "@cawco/core/protocol";
import {
  CONTROL_INPUTS_ADMIT,
  CONTROL_INPUTS_READ,
  type InputNamed,
  type InputWant,
  inputBatches,
  type WorkspaceRef,
} from "@cawco/core/workspace/controls";
import { problem } from "elysia";
import { type MachineCall, MachineProblem } from "../machine-answers";
import type { DesignFile } from "./design-folder";

/** What reading a folder needs of the hub. */
export interface DesignFilesDeps {
  call: MachineCall;
  /** The workspace a session's commands are bound to, when it runs in one. */
  workspaceOf: (row: InstanceRow) => WorkspaceRef | undefined;
}

/**
 * Who reads a folder, and on which machine: a session, with its
 * workspace's and project's reach, on its own machine (or `machineId`,
 * where its workspace's clone is not, so only its project's reach goes
 * with it); a place's own sessions, with the reach `reach` names (its
 * clone, or none on a host, and its project's: place-reads.ts `folderAt`);
 * or the hub itself on machine `machineId`, with the reach of a session in
 * no workspace and no project.
 */
export type FolderReader =
  | { instance: InstanceRow; machineId?: string }
  | { machineId: string; reach?: [WorkspaceRef | null, string | null] };

/** A folder that wasn't read, in the machine's words. */
const unread = (dir: string, why: string) =>
  problem(400, {
    code: "artifact-folder-unread",
    detail: `${dir} wasn't read: ${why}`,
  });

/** Why files weren't read: the machine's refusal, or its not answering. */
type FolderUnread = ReturnType<typeof unread> | MachineProblem["problem"];

export const createDesignFiles = (deps: DesignFilesDeps) => {
  /** Admitted `files` read off `machineId` whole, by their names; or the machine's refusal. */
  const readAll = async (
    machineId: string,
    reach: [bound: WorkspaceRef | null, project: string | null],
    files: readonly InputNamed[]
  ): Promise<Map<string, Buffer[]> | string> => {
    const pieces = new Map<string, Buffer[]>();
    for (const batch of inputBatches(files)) {
      const read = await deps.call(machineId, CONTROL_INPUTS_READ, [
        ...reach,
        batch.map(({ file, at, length }): InputWant => ({
          from: file.from,
          at,
          length,
          size: file.size,
        })),
      ]);
      if ("refused" in read) {
        return read.refused;
      }
      for (const [index, { file }] of batch.entries()) {
        const held = pieces.get(file.name) ?? [];
        held.push(Buffer.from(read.contents[index] ?? "", "base64"));
        pieces.set(file.name, held);
      }
    }
    return pieces;
  };
  /** Where `reader` reads, and with what reach (agent inputs.ts `reachOf`). */
  const placeOf = (
    reader: FolderReader
  ): {
    machineId: string;
    reach: [WorkspaceRef | null, string | null];
  } => {
    if (!("instance" in reader)) {
      return {
        machineId: reader.machineId,
        reach: reader.reach ?? [null, null],
      };
    }
    const { instance } = reader;
    const machineId = reader.machineId ?? instance.machineId;
    return {
      machineId,
      reach: [
        machineId === instance.machineId
          ? (deps.workspaceOf(instance) ?? null)
          : null,
        instance.projectId ?? null,
      ],
    };
  };
  /**
   * The files `path` names as `reader` reads them: a file, or a folder's
   * at any depth, each by the name it lands under (agent inputs.ts: a
   * file's own name, a folder's `<folder's name>/<its path in it>`), its
   * bytes whole. Refused in words.
   */
  const read = async (
    reader: FolderReader,
    path: string
  ): Promise<{ bytes: Buffer; name: string }[] | FolderUnread> => {
    const { machineId, reach } = placeOf(reader);
    try {
      const admitted = await deps.call(machineId, CONTROL_INPUTS_ADMIT, [
        [path],
        ...reach,
      ]);
      if ("refused" in admitted) {
        return unread(path, admitted.refused);
      }
      const { files } = admitted;
      const pieces = await readAll(machineId, reach, files);
      if (typeof pieces === "string") {
        return unread(path, pieces);
      }
      return files.map((file) => ({
        name: file.name,
        bytes: Buffer.concat(pieces.get(file.name) ?? []),
      }));
    } catch (error) {
      if (error instanceof MachineProblem) {
        return error.problem;
      }
      throw error;
    }
  };
  /** Every file of folder `dir` as `reader` reads it ({@link read}), by its path from `dir`; refused in words. */
  const folder = async (reader: FolderReader, dir: string) => {
    const files = await read(reader, dir);
    return Array.isArray(files)
      ? files.map((file): DesignFile => ({
          path: file.name.split("/").slice(1).join("/"),
          bytes: file.bytes,
        }))
      : files;
  };
  return { folder, read };
};

/** What reads files off a machine ({@link createDesignFiles}): a folder whole, or what a path names. */
export type MachineFiles = ReturnType<typeof createDesignFiles>;
