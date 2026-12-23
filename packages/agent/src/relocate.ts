import { cp, rename, rm } from "node:fs/promises";

/** A rename, or across file systems a copy and then the original gone. */
export const relocate = async (from: string, to: string): Promise<void> => {
  try {
    await rename(from, to);
  } catch (error) {
    if (!(
      error instanceof Error &&
      "code" in error &&
      error.code === "EXDEV"
    )) {
      throw error;
    }
    await cp(from, to, {
      recursive: true,
      preserveTimestamps: true,
      verbatimSymlinks: true,
    });
    await rm(from, { recursive: true, force: true });
  }
};
