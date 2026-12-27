/** Signed release discovery and immutable archive verification. */
import { readFile, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { GitHubOctokit } from "@cawco/providers/github/client";
import type { Octokit } from "@octokit/rest";
import { z } from "zod";
import { versionDirectory } from "./binary-installation";
import type { BinaryUpdatePolicy } from "./binary-updates";
import { readWithin } from "./bounded";
import { makeFolder } from "./folders";
import { problemWords } from "./hub-refusal";
import { type ReleaseManifest, verifyManifest } from "./release-manifest";
import {
  type Answered,
  type DownloadProgress,
  downloadResumably,
  fileMatches,
  type HostAnswer,
} from "./resumable-download";
import { parseRecord } from "./state-file";
import { ArchiveFetchingShape } from "./stored-shapes";
import { secondsOf } from "./time";
import { unhandled } from "./unhandled";
import { downloadWords } from "./words/downloads";

export interface SignedRelease {
  manifest: ReleaseManifest;
  /** Base64 DER ECDSA signature over the manifest's exact JSON. */
  signature: string;
}
export interface LocatedRelease extends SignedRelease {
  /** Directory URL the archives sit beside the manifest in. */
  assetBaseUrl: string;
}

/**
 * Build `version`'s release as this machine holds it, staged or installed:
 * checked over the stored file's own bytes, the signed text and the line end
 * its write adds, so it can be passed on under its signature (the hub offers
 * one to machines) as well as read.
 */
export async function storedRelease(version: string): Promise<SignedRelease> {
  const folder = versionDirectory(version);
  const signatureFile = join(folder, "release.signature.json");
  const { signature } = parseRecord(
    signatureFile,
    await readFile(signatureFile, "utf8"),
    z.object({ signature: z.string() })
  );
  const text = await readFile(join(folder, "release.json"), "utf8");
  return { manifest: verifyManifest(text.trimEnd(), signature), signature };
}

interface GithubRelease {
  assets: { browser_download_url: string; name: string }[];
  draft: boolean;
  prerelease: boolean;
  tag_name: string;
}

const NIGHTLY_VERSION = /-nightly\.(\d+)\+([0-9a-f]+)$/u;
const NIGHTLY_TAG = /^nightly-(\d+)-[0-9a-f]+$/u;
const TRAILING_SLASH = /\/$/u;

export const RELEASE_REPOSITORY = "Bewinxed/cawco";
/**
 * CawCo's own repository by its root commit (the one HEAD reaches by first
 * parents), which every clone of it has on any machine (hub-repo.ts): a
 * project whose repository has it develops CawCo, and takes the defect
 * tasks a broken law opens (hub law-tasks.ts).
 */
export const CAWCO_ROOT_COMMIT = "01d2d93bd4535f060ce8972b3d85bd120bbcca7f";

/** Whether a project develops CawCo: one of its places is a checkout whose root commit is {@link CAWCO_ROOT_COMMIT}. */
export const developsCawco = (
  places: readonly { root?: string | null }[]
): boolean => places.some((place) => place.root === CAWCO_ROOT_COMMIT);
export const NIGHTLY_TAG_PREFIX = "nightly-";

/** The release repository as Octokit names it. */
const RELEASES = (() => {
  const [owner = "", repo = ""] = RELEASE_REPOSITORY.split("/");
  return { owner, repo };
})();

/** The build count a nightly tag (`nightly-<count>-<commit>`) carries, or undefined for any other tag. */
function nightlyTagCount(tag: string): number | undefined {
  const count = NIGHTLY_TAG.exec(tag)?.[1];
  return count === undefined ? undefined : Number(count);
}

/**
 * How long one read of the release host's metadata is given, its body with
 * it: a tag list, a release, a manifest and its signature, each a few KB.
 * An archive has no such deadline ({@link archiveFor}).
 */
const RELEASE_HOST_MS = 15_000;

/**
 * One read of the release host within `ms`. A host that did not answer in
 * time throws saying so: never read as a host with no release.
 */
async function fromReleaseHost<T>(
  ms: number,
  what: string,
  read: (signal: AbortSignal) => Promise<T>
): Promise<T> {
  const got = await readWithin(ms, read);
  switch (got.kind) {
    case "answered":
      return got.value;
    case "unanswered":
      throw new Error(
        `The release host did not answer ${what} within ${secondsOf(got.after)}s`
      );
    default:
      unhandled("read", got);
  }
}

/**
 * `url` read past every cache between here and its host, by the rule
 * {@link uncachedOctokit} gives GitHub's API: a query no one asked before,
 * and no store of its own (`cache: "no-store"`). A mirror's `release.json`
 * sits at one URL for every release, so a CDN in front of it could answer
 * with the one before.
 */
function fetchUncached(url: string, signal: AbortSignal): Promise<Response> {
  const fresh = new URL(url);
  fresh.searchParams.set("uncached", crypto.randomUUID());
  return fetch(fresh, { signal, cache: "no-store" });
}

/**
 * An Octokit whose every read reaches GitHub itself. GitHub's edge keeps an
 * answer to a request signed in as no one for up to a minute
 * (`cache-control: public, max-age=60, s-maxage=60`), and `Cache-Control:
 * no-cache` on the request does not pass it; a query no one asked before
 * does. 2026-10-28 13:37:03: the hub's check, read just after nightly 6120
 * was published, was answered with the tag list from before it and named
 * 6119, which the hub then served for its 15-minute release cache.
 */
function uncachedOctokit(): Octokit {
  const octokit = new GitHubOctokit({ userAgent: "CawCo" });
  octokit.hook.before("request", (options) => {
    // A GET's parameters that fill no part of its path go to its query.
    options.uncached = crypto.randomUUID();
  });
  return octokit;
}

/**
 * One read of the release repository through Octokit, signed in as no one
 * (it is public): its data, or undefined where GitHub answered 404. Octokit
 * throws any other refusal with its status (@octokit/request-error
 * `RequestError`).
 */
function github<T>(
  what: string,
  ask: (
    octokit: Octokit,
    request: { signal: AbortSignal }
  ) => Promise<{ data: T }>
): Promise<T | undefined> {
  return fromReleaseHost(
    RELEASE_HOST_MS,
    what,
    async (signal): Promise<T | undefined> => {
      try {
        return (await ask(uncachedOctokit(), { signal })).data;
      } catch (error) {
        // Octokit's refusal carries the host's status and its response.
        const status =
          error instanceof Object && "status" in error
            ? error.status
            : undefined;
        const response =
          error instanceof Object && "response" in error
            ? error.response
            : undefined;
        if (typeof status === "number" && response) {
          if (status === 404) {
            return;
          }
          throw new Error(`The release host answered ${status}`, {
            cause: error,
          });
        }
        throw error;
      }
    }
  );
}

/**
 * The newest nightly: of the repository's `nightly-<count>-<commit>` tags,
 * highest count first, the first whose release is published and a
 * pre-release. The tag listing is complete and unpaged, and its size grows
 * with the tags alone, not with release notes; release-by-tag serves
 * published releases only, so a draft answers 404 and the next tag is tried.
 * The install script's shell pick mirrors this rule.
 */
async function newestNightly(): Promise<GithubRelease | undefined> {
  const refs =
    (await github("the release tags", (octokit, request) =>
      octokit.rest.git.listMatchingRefs({
        ...RELEASES,
        ref: `tags/${NIGHTLY_TAG_PREFIX}`,
        request,
      })
    )) ?? [];
  const tags = refs
    .map(({ ref }) => ref.slice("refs/tags/".length))
    .flatMap((tag) => {
      const count = nightlyTagCount(tag);
      return count === undefined ? [] : [{ tag, count }];
    })
    .sort((a, b) => b.count - a.count);
  for (const { tag } of tags) {
    const release: GithubRelease | undefined = await github(
      `the release ${tag}`,
      (octokit, request) =>
        octokit.rest.repos.getReleaseByTag({ ...RELEASES, tag, request })
    );
    if (release && !release.draft && release.prerelease) {
      return release;
    }
  }
  return undefined;
}

/**
 * The release tag of a build: `v<version>` for stable, and for a nightly the
 * build count and commit (`0.1.0-nightly.1810+abc` is `nightly-1810-abc`), which
 * keeps nightly tags out of the `v*` namespace stable releases own.
 */
export function releaseTag(manifest: ReleaseManifest): string {
  if (manifest.channel === "stable") {
    return `v${manifest.version}`;
  }
  const [, count, commit] = NIGHTLY_VERSION.exec(manifest.version) ?? [];
  if (!(count && commit)) {
    throw new Error(`Not a nightly version: ${manifest.version}`);
  }
  return `${NIGHTLY_TAG_PREFIX}${count}-${commit}`;
}

/**
 * The newest published release of a channel, signature checked and channel
 * confirmed. `host` names a mirror laid out as `<host>/<channel>/release.json`;
 * without it the GitHub release host is read.
 */
/** The release host answered, and has no release for the channel. */
export class NoReleaseError extends Error {}

export async function discoverRelease(
  channel: BinaryUpdatePolicy["channel"],
  host?: string
): Promise<LocatedRelease> {
  let manifestUrl: string;
  let signatureUrl: string;
  if (host) {
    const base = `${host.replace(TRAILING_SLASH, "")}/${channel}`;
    manifestUrl = `${base}/release.json`;
    signatureUrl = `${base}/release.json.sig`;
  } else {
    const release =
      channel === "stable"
        ? await github("the latest release", (octokit, request) =>
            octokit.rest.repos.getLatestRelease({ ...RELEASES, request })
          )
        : await newestNightly();
    if (!release) {
      throw new NoReleaseError(`No published ${channel} release`);
    }
    const manifest = release.assets.find((a) => a.name === "release.json");
    const signature = release.assets.find((a) => a.name === "release.json.sig");
    if (!(manifest && signature)) {
      throw new NoReleaseError(
        `No published ${channel} release with a signed manifest`
      );
    }
    manifestUrl = manifest.browser_download_url;
    signatureUrl = signature.browser_download_url;
  }
  const { text, signature } = await fromReleaseHost(
    RELEASE_HOST_MS,
    `${manifestUrl} and its signature`,
    async (signal) => {
      const [manifestResponse, signatureResponse] = await Promise.all([
        fetchUncached(manifestUrl, signal),
        fetchUncached(signatureUrl, signal),
      ]);
      if (host && manifestResponse.status === 404) {
        throw new NoReleaseError(`No published ${channel} release`);
      }
      if (!(manifestResponse.ok && signatureResponse.ok)) {
        throw new Error(
          "The release manifest or its signature could not be read"
        );
      }
      // The manifest's bytes as published: what its signature is over.
      return {
        text: await manifestResponse.text(),
        signature: (await signatureResponse.text()).trim(),
      };
    }
  );
  const manifest = verifyManifest(text, signature);
  if (manifest.channel !== channel) {
    throw new Error(`The signed release belongs to ${manifest.channel}`);
  }
  return {
    manifest,
    signature,
    assetBaseUrl: manifestUrl.slice(0, manifestUrl.lastIndexOf("/") + 1),
  };
}

/** Where a release's archives are: beside a mirror's manifest, or under its GitHub release tag. */
export function assetBase(
  manifest: ReleaseManifest,
  releaseHost?: string
): string {
  return releaseHost
    ? `${releaseHost.replace(TRAILING_SLASH, "")}/${manifest.channel}/`
    : `https://github.com/${RELEASE_REPOSITORY}/releases/download/${releaseTag(manifest)}/`;
}

/** Where the hub stands with one archive, as a machine's ask of it is answered. */
export type ArchiveHeld =
  /** On disk, whole and verified: served from `path`. */
  | { kind: "held"; path: string }
  /** Being fetched from the release host now: how far it is. */
  | { kind: "fetching"; received: number; total: number }
  /** The last fetch gave up or was refused, within {@link FAILURE_KEPT_MS}: why. */
  | { kind: "failed"; error: string };

/** One fetch from the release host, shared by every ask of its archive while it runs. */
interface Fetch {
  /** Settles once the copy on disk has been looked at: the first ask is answered after it, so an archive already held is served at once. */
  looked: Promise<null>;
  progress: DownloadProgress;
}

/**
 * How long a failed fetch is the answer to every ask of its archive before
 * an ask starts the next one: no longer than an agent waits before its own
 * first retry (agent binary-update.ts `RETRIES`), so the agents
 * that waited on the failed fetch each hear why, rather than the first
 * starting another under the rest.
 */
const FAILURE_KEPT_MS = 60_000;

/** Each archive being fetched now, by its path ({@link archiveFor}). */
const fetching = new Map<string, Fetch>();
/** Each archive this process has verified whole on disk, by its path. */
const held = new Set<string>();
/** Each archive whose last fetch failed: why, and when. */
const failed = new Map<string, { at: number; error: string }>();

/**
 * Where the hub stands with one target's archive, kept in `root/<version>/`
 * and verified against the signed manifest: held, being fetched, or failed.
 * An ask while nothing holds or fetches it starts the one fetch every ask
 * shares: three machines of one target updating at once cost the release
 * host one download, not three (2026-10-23: build-box and both VPSes,
 * linux-x64 each, drew three copies of one 120 MB archive at the same
 * moment). Nothing here waits on the download: a machine is answered at
 * once, and asks again while it runs.
 *
 * The fetch streams to `<archive>.partial` ({@link downloadResumably}),
 * attempt after attempt while each brings bytes, and goes on from that
 * file after a fetch that gave up, in this process or the one before. The
 * whole file takes the archive's name only once it matches the signed
 * manifest; one that does not is deleted. `say` takes each log line.
 */
export async function archiveFor(
  release: LocatedRelease,
  target: string,
  root: string,
  say: (line: string) => void
): Promise<ArchiveHeld> {
  const artifact = release.manifest.artifacts.find(
    (row) => row.target === target
  );
  if (!artifact) {
    throw new Error(`This release has no build for ${target}`);
  }
  const dir = join(root, release.manifest.version);
  const path = join(dir, artifact.archive);
  const standing = (): ArchiveHeld | undefined => {
    if (held.has(path)) {
      return { kind: "held", path };
    }
    const going = fetching.get(path);
    if (going) {
      return { kind: "fetching", ...going.progress };
    }
    const last = failed.get(path);
    if (last && Date.now() - last.at < FAILURE_KEPT_MS) {
      return { kind: "failed", error: last.error };
    }
    return undefined;
  };
  if (held.has(path) && !(await Bun.file(path).exists())) {
    // Pruned since it was verified.
    held.delete(path);
  }
  const now = standing();
  if (now) {
    return now;
  }
  failed.delete(path);
  const { promise: lookedAt, resolve: looked } = Promise.withResolvers<null>();
  const entry: Fetch = {
    looked: lookedAt,
    progress: { received: 0, total: artifact.size },
  };
  fetching.set(path, entry);
  const source = new URL(artifact.archive, release.assetBaseUrl);
  const what = `${artifact.archive} from ${source.origin}`;
  (async () => {
    await makeFolder(dir);
    if (await fileMatches(path, artifact.size, artifact.sha256)) {
      return;
    }
    looked(null);
    const partial = `${path}.partial`;
    await downloadResumably({
      ask: (init) => fetch(source, init),
      partial,
      size: artifact.size,
      what,
      log: say,
      onProgress: (progress) => {
        entry.progress = progress;
      },
    });
    if (!(await fileMatches(partial, artifact.size, artifact.sha256))) {
      await rm(partial, { force: true });
      throw new Error(downloadWords.mismatch(what));
    }
    await rename(partial, path);
  })()
    .then(
      () => {
        held.add(path);
      },
      (error: unknown) => {
        const said = error instanceof Error ? error.message : String(error);
        say(
          `the hub could not fetch ${artifact.archive} of ${release.manifest.version} from its release host: ${said}`
        );
        failed.set(path, { at: Date.now(), error: said });
      }
    )
    .finally(() => {
      fetching.delete(path);
      looked(null);
    });
  await entry.looked;
  return standing() ?? { kind: "fetching", ...entry.progress };
}

/** How long a machine waits before it asks again for an archive its hub is still fetching: the hub's 503 `Retry-After`. */
export const ARCHIVE_ASK_AGAIN_S = 5;

/**
 * The member the hub's 503 problem carries beside its
 * code and detail, for an archive it is still fetching from its release
 * host: how far it is. At the body's top level, where every agent reads it.
 */
export interface ArchiveFetching {
  fetching: DownloadProgress;
}

/**
 * What a machine's updater makes of its hub's refusal of an archive's ask,
 * `value` its body as the hub's client read it. A 503 with `Retry-After` is "not yet" (RFC
 * 9110 §10.2.3: the service is expected back after that delay): a wait of
 * that many seconds, outside the download's no-progress count, with the
 * hub's progress said on the way (`hubFetching`) when its problem carries
 * it ({@link ArchiveFetching}). The hub's fetch ends held or failed, so the
 * wait ends too. A 416, or a 503 or above without `Retry-After`, is the
 * download's to read (start over, or retry); any other refusal (the hub's
 * fetch failed, 502; a build it does not offer, 404) is this attempt's
 * failure, said with the problem's detail. The agent's download reads every
 * refusal through it (agent binary-update.ts `#download`).
 */
export function archiveRefused(
  refusal: { headers: Headers; status: number; value: unknown },
  hubFetching: (progress: DownloadProgress) => void
): HostAnswer | Answered {
  const { headers, status, value } = refusal;
  const again = Number(headers.get("retry-after"));
  if (status === 503 && again > 0) {
    const progress = ArchiveFetchingShape.safeParse(value).data?.fetching;
    if (progress) {
      hubFetching(progress);
    }
    return { waitMs: again * 1000 };
  }
  if (status === 416 || status >= 503) {
    return { body: null, headers, status };
  }
  return {
    refuse: downloadWords.hubRefused(status, problemWords(value, status)),
  };
}
