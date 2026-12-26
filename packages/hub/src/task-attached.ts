/**
 * A picture or a file the person attached to a comment on a task, found by
 * the path its line in the task's file gives it (`/api/files/<sha256>`, core
 * words-with-files.ts): readable by whoever reads the project's tasks, so
 * only one a task file of that project names.
 */
import { existsSync } from "node:fs";
import { fileHash } from "@cawco/core/attachments";
import type { CommentAttachment } from "@cawco/core/comments/attachment";
import { attachedIn } from "@cawco/core/words-with-files";
import { ElysiaStatus, problem } from "elysia";
import { storedFilePath } from "./media";
import {
  eachFile,
  folderFileNames,
  folderFileRaw,
  readPage,
} from "./project-folder";
import type { AnyProblem } from "./refusal";
import { ARCHIVE_DIR } from "./task-file";

const TASK_FILE = /\.md$/u;

export const taskAttached = async (projectId: string, ref: string) => {
  const paths: string[] = [];
  for (const dir of ["tasks", ARCHIVE_DIR]) {
    const names = await folderFileNames(projectId, dir);
    if (names instanceof ElysiaStatus) {
      return names;
    }
    paths.push(
      ...names.flatMap((name) => (TASK_FILE.test(name) ? `${dir}/${name}` : []))
    );
  }
  const found = await eachFile(paths, async (path) => {
    const file = await folderFileRaw(projectId, path);
    if (file instanceof ElysiaStatus) {
      return;
    }
    const text = await Bun.file(file.real).text();
    return text.includes(ref)
      ? attachedIn(text).find((each) => each.ref === ref)
      : undefined;
  });
  const one: CommentAttachment | undefined = found.find(Boolean);
  return (
    one ??
    problem(404, {
      code: "task-attached-unknown",
      detail: `No comment on a task of this project carries ${ref}. task_read lists what a task's comments carry, each with its path.`,
    })
  );
};

/** An attachment no reading shows (a PDF, an archive), copied where the session that asked opens it itself. */
export interface AttachedHanded {
  at: string;
  /** Its name. */
  handed: string;
}

/**
 * What `folder_read` answers for an attachment's path: its text or its
 * picture as a file of the folder is read ({@link readPage}); any other
 * kind of file put on the asker's own disk (`hand`), where it is.
 */
export const readAttached = async <Refused extends AnyProblem>(
  projectId: string,
  ref: string,
  offset: number | undefined,
  hand: () => Promise<Refused | string>
) => {
  const one = await taskAttached(projectId, ref);
  if (one instanceof ElysiaStatus) {
    return one;
  }
  const real = storedFilePath(fileHash(ref));
  if (!(real && existsSync(real))) {
    return problem(404, {
      code: "task-attached-gone",
      detail: `The hub holds no copy of ${one.name} any more.`,
    });
  }
  const page = await readPage(one.name, real, offset);
  if (!(page instanceof ElysiaStatus && page.response.code === BINARY)) {
    return page;
  }
  const at = await hand();
  if (typeof at !== "string") {
    return at;
  }
  const handed: AttachedHanded = { at, handed: one.name };
  return handed;
};

/** How {@link readPage} refuses a file that is neither text nor a picture it shows. */
const BINARY = "folder-file-binary";
