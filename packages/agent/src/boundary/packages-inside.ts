/**
 * Whether a workspace's packages install into its own folder, or link from
 * the host's stores (package-managers.ts `writeInstallSettings`).
 */
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { WorkspaceRef } from "@cawco/core/workspace/controls";
import { z } from "zod";
import { ownFolderSync, REMADE_IN_COPY } from "../layer";

/**
 * Each package whose bundler refuses a dependency whose real path is outside
 * the project's root, where a store's links lead. A row goes once `source`
 * says the bundler follows them by default, in every version still in use.
 */
const NEEDS_INSIDE: readonly {
  readonly name: string;
  readonly reason: string;
  readonly source: string;
}[] = [
  {
    name: "next",
    reason:
      "Turbopack, Next's bundler since 16, resolves no file outside its root",
    source: "https://github.com/vercel/next.js/issues/93556",
  },
  {
    // Every Expo app names it too: Expo's own Metro follows such links since
    // SDK 56, and failed on Bun's in 58 (github.com/expo/expo/issues/54420).
    name: "react-native",
    reason:
      'Metro: "Symlink targets must also be within watchFolders", the project\'s root by default',
    source: "https://metrobundler.dev/docs/configuration/#watchfolders",
  },
];

/** The folders no manifest of the project's own lies in. */
const PASSED_OVER: ReadonlySet<string> = new Set([...REMADE_IN_COPY, ".git"]);

const NamesSchema = z.record(z.string(), z.unknown()).optional();
const ManifestSchema = z.object({
  dependencies: NamesSchema,
  devDependencies: NamesSchema,
});

/** The packages the `package.json` in `dir` depends on; none where it has none, or one no tool could read. */
export const dependenciesIn = async (dir: string): Promise<string[]> => {
  try {
    const { dependencies, devDependencies } = ManifestSchema.parse(
      JSON.parse(await readFile(join(dir, "package.json"), "utf8"))
    );
    return Object.keys({ ...dependencies, ...devDependencies });
  } catch {
    return [];
  }
};

/**
 * The packages every `package.json` of workspace `ref` depends on. A person's
 * own folder, a place's or a view's, may hold their whole home, and is read
 * at its root alone.
 */
const dependenciesOf = async (ref: WorkspaceRef): Promise<Set<string>> => {
  const names = new Set<string>();
  const whole = ownFolderSync(ref.id, ref.path);
  const folders = [ref.path];
  for (let dir = folders.pop(); dir !== undefined; dir = folders.pop()) {
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      if (entry.isFile() && entry.name === "package.json") {
        for (const name of await dependenciesIn(dir)) {
          names.add(name);
        }
      } else if (whole && entry.isDirectory() && !PASSED_OVER.has(entry.name)) {
        folders.push(join(dir, entry.name));
      }
    }
  }
  return names;
};

/**
 * Whether workspace `ref`'s packages stay inside it: one of its projects
 * needs them there ({@link NEEDS_INSIDE}), or none names a dependency yet,
 * so whatever is made there first runs on its first install.
 */
export const packagesInside = async (ref: WorkspaceRef): Promise<boolean> => {
  const names = await dependenciesOf(ref);
  return names.size === 0 || NEEDS_INSIDE.some(({ name }) => names.has(name));
};

/** The packages that keep a workspace's packages inside it, in words. */
export const NEEDS_INSIDE_NAMES = NEEDS_INSIDE.map(({ name }) => name).join(
  " or "
);
