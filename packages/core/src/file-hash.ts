import type { SkillFile } from "./fleet";

/**
 * Sorted `path\0mode\0content` triples, so the same skill or plugin hashes the
 * same everywhere and a file that gains or loses its execute bit re-syncs. The
 * hub hashes what it resolved with this, and a machine hashes what it holds on
 * disk with it, so the two agree on what "the same bytes" means.
 */
/**
 * What {@link hashFiles} hashes, named: a change to what it hashes changes
 * this too, and the hub then rehashes every stored row once (hub db
 * `rehashStoredFilesOnce`, keyed `file_hashes:<scheme>` in
 * `data_migrations`). a1c94e85 put the execute bit in.
 */
export const FILE_HASH_SCHEME = "path-exec-content";

export const hashFiles = (files: SkillFile[]): string => {
  const hasher = new Bun.CryptoHasher("sha256");
  for (const file of [...files].sort((a, b) => a.path.localeCompare(b.path))) {
    hasher.update(`${file.path}\0${file.executable ? "x" : "-"}\0`);
    hasher.update(file.contentBase64);
  }
  return hasher.digest("hex");
};

/** The SHA-256 of `blob`'s bytes, hex, read a chunk at a time: a file on disk is never held whole. */
export const blobSha256 = async (blob: Blob): Promise<string> => {
  const hasher = new Bun.CryptoHasher("sha256");
  for await (const piece of blob.stream()) {
    hasher.update(piece);
  }
  return hasher.digest("hex");
};
