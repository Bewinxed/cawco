/**
 * The mock files of this checkout as the checks read them: the states files
 * and their helpers in a workspace member's `.cawco/ui-mocks` (core
 * ui-mocks.ts), which the repository's git ignores and the hub keeps. Each
 * stands at the path it would have beside its component, so a check judges
 * it by that path ({@link besideOf}): a rule, an allowance or a list that
 * names `apps/dashboard/src/…` holds a file in either place.
 *
 * Node's own modules alone: Golar's lint loads this under Node
 * (golar.config.ts, lint/design/feature-code.mjs), the checks under Bun.
 */
import { existsSync, readdirSync } from "node:fs";
import { join, matchesGlob, relative } from "node:path";
import { UI_MOCKS_DIR } from "../../packages/core/src/ui-mocks.ts";

const ROOT = join(import.meta.dirname, "..", "..");

const INSIDE = `${UI_MOCKS_DIR}/`;

/** Whether `path` (from the repository's root, or a member's) is a mock file's. */
export const isMockFile = (path: string): boolean =>
  path.startsWith(INSIDE) || path.includes(`/${INSIDE}`);

/** `path` as it would be beside its component; any other file's as it is. */
export const besideOf = (path: string): string =>
  isMockFile(path) ? path.replace(INSIDE, "") : path;

/** The folders that may hold mock files: the repository's root and each workspace member's. */
const members = (): string[] => [
  "",
  ...["apps", "packages"].flatMap((group) =>
    readdirSync(join(ROOT, group), { withFileTypes: true })
      .filter((member) => member.isDirectory())
      .map((member) => `${group}/${member.name}/`)
  ),
  "site/",
];

/** Each member that holds mock files, and its folder of them. */
const folders = (): { folder: string; member: string }[] =>
  members()
    .map((member) => ({ folder: `${member}${UI_MOCKS_DIR}`, member }))
    .filter(({ folder }) => existsSync(join(ROOT, folder)));

/** Every mock file of the checkout, from the repository's root. */
export const mockFiles = (): string[] =>
  folders()
    .flatMap(({ folder }) =>
      readdirSync(join(ROOT, folder), {
        recursive: true,
        withFileTypes: true,
      })
        .filter((entry) => entry.isFile())
        .map((entry) =>
          join(entry.parentPath, entry.name).slice(ROOT.length + 1)
        )
    )
    .sort();

/** The mock files whose place beside their component one of `globs` names, `**` any folders. */
export const mockFilesOf = (globs: readonly string[]): string[] =>
  mockFiles().filter((path) =>
    globs.some((glob) => matchesGlob(besideOf(path), glob))
  );

/**
 * Tailwind's `sources` (each under a folder, absolute), and beside each the
 * mock files that stand for it: Tailwind reads no file git ignores unless a
 * source names it, and the stage names these (agent stage-host/ui-mocks.ts).
 */
export const withMocks = <Source extends { base: string }>(
  sources: readonly Source[]
): Source[] => [
  ...sources,
  ...folders().flatMap(({ folder, member }) =>
    sources.flatMap((source) => {
      const from = relative(join(ROOT, member), source.base);
      const base = join(ROOT, folder, from);
      return from.startsWith("..") || !existsSync(base)
        ? []
        : [{ ...source, base }];
    })
  ),
];
