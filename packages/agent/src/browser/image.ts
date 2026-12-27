/**
 * The browser's image, built on the machine through the Engine API from the
 * files under `packages/agent/browser/` (embedded in the binary as the
 * boundary's scripts are, scripts/build-binary.ts). Its tag is the hash of
 * those files, so a CawCo update that changes one builds anew and one that
 * changes none reuses what is there. The base image is pulled first, so the
 * pull and the build each report how far they are.
 */
import { createHash } from "node:crypto";
import { join } from "node:path";
import { Readable } from "node:stream";
import { embeddedFile, standalone } from "@cawco/core/runtime";
import type Docker from "dockerode";
import { Effect } from "effect";
import { runPromise } from "../daemon-runtime";

/** The passkey extension's files, by their name in `packages/agent/browser/` ({@link browserFile}): in the image, and beside a local Chromium's profile (local-host.ts). */
export const PASSKEY_EXTENSION_FILES = [
  "passkey-extension/background.js",
  "passkey-extension/manifest.json",
] as const;

/** The image's inputs, by their name in the build context. */
const BROWSER_IMAGE_FILES = [
  "Dockerfile",
  "chromium.conf",
  ...PASSKEY_EXTENSION_FILES,
  "policies.json",
  "preferences.json",
  "xorg.conf",
] as const;

/** One file of `packages/agent/browser/`: as the binary embedded it, or the checkout's. */
export const browserFile = (name: string): Promise<string> =>
  Bun.file(
    standalone
      ? embeddedFile(`browser/${name}`)
      : join(import.meta.dir, "..", "..", "browser", name)
  ).text();

/** How far a pull or a build is. */
export interface ImageProgress {
  done: number;
  stage: "pulling" | "building";
  total: number;
}

/** One line of the Engine API's JSON progress stream. */
interface ProgressEvent {
  error?: string;
  errorDetail?: { message?: string };
  id?: string;
  status?: string;
  stream?: string;
}

/** Follows a pull's or build's stream to its end; its events as they come, its error as a throw. */
const follow = (
  docker: Docker,
  stream: NodeJS.ReadableStream,
  onEvent: (event: ProgressEvent) => void
): Promise<void> =>
  runPromise(
    Effect.callback<void, Error>((resume) => {
      docker.modem.followProgress(
        stream,
        (error: Error | null, events: ProgressEvent[]) => {
          const failed = events.find((event) => event.error);
          resume(
            error || failed
              ? Effect.fail(
                  error ??
                    new Error(
                      failed?.errorDetail?.message ?? failed?.error ?? "failed"
                    )
                )
              : Effect.void
          );
        },
        onEvent
      );
    })
  );

/** Whether the runtime holds `tag`. */
const hasImage = (docker: Docker, tag: string): Promise<boolean> =>
  docker
    .getImage(tag)
    .inspect()
    .then(
      () => true,
      () => false
    );

/**
 * `ref` pulled when the runtime lacks it, its layers counted as they land.
 * The browser's base and the stream relay's images (coturn, certbot) come
 * this way.
 */
export const pullImage = async (
  docker: Docker,
  ref: string,
  onProgress: (progress: { done: number; total: number }) => void
): Promise<void> => {
  if (await hasImage(docker, ref)) {
    return;
  }
  const layers = new Map<string, boolean>();
  await follow(docker, await docker.pull(ref), (event) => {
    if (!event.id || event.id === ref) {
      return;
    }
    const finished =
      event.status === "Pull complete" || event.status === "Already exists";
    layers.set(event.id, (layers.get(event.id) ?? false) || finished);
    onProgress({
      done: [...layers.values()].filter(Boolean).length,
      total: layers.size,
    });
  });
  if (!(await hasImage(docker, ref))) {
    throw new Error(`The pull of ${ref} ended without the image.`);
  }
};

/**
 * What the browser image is built with, as the Engine API's build takes it.
 * It names no network (`networkmode`, Podman's `nsoptions`), on purpose: the
 * Dockerfile's RUN steps fetch from the internet, and Podman's
 * Docker-compatible build, given no `nsoptions`, runs them in the host's
 * network namespace (pkg/api/handlers/compat/images_build.go, 5.3 to 6.2:
 * "Name: string(specs.NetworkNamespace), Host: true"), the namespace its
 * service runs in, which is the machine's own: a rootless Podman's service
 * makes a user namespace, not a network one. So a build never stands in the
 * shared rootless namespace whose routes a boot can leave stale (egress.ts).
 * Its `networkmode` is buildah's network policy, not a mode: anything but
 * `NetworkDisabled` or `NetworkEnabled` reads as `NetworkDefault`
 * (`parseNetworkConfigurationPolicy`), so `pasta` would change nothing.
 * Docker builds on its default bridge, in the machine's namespace when
 * rootful and RootlessKit's fixed one when rootless.
 */
const browserBuildOptions = (
  tag: string
): { labels: Record<string, string>; t: string } => ({
  t: tag,
  labels: { "dev.cawco.browser.image": "1" },
});

/** A build's step line: Docker's `Step 2/5 :`, Podman's `STEP 2/5:`. */
const STEP = /step (\d+)\/(\d+)/iu;

/** The base image the Dockerfile names. */
const FROM = /^FROM\s+(\S+)/mu;

/**
 * The browser image's tag, pulled and built when the runtime lacks it.
 * `prefix` is the repository (`cawco-browser`).
 */
export const ensureImage = async (
  docker: Docker,
  prefix: string,
  onProgress: (progress: ImageProgress) => void
): Promise<string> => {
  const files = Object.fromEntries(
    await Promise.all(
      BROWSER_IMAGE_FILES.map(
        async (name) => [name, await browserFile(name)] as const
      )
    )
  );
  const hash = createHash("sha256");
  for (const name of BROWSER_IMAGE_FILES) {
    hash
      .update(name)
      .update("\0")
      .update(files[name] ?? "")
      .update("\0");
  }
  // @limit measured: 12 hex characters are 48 bits of SHA-256; the browser image tags one machine holds, so two collide after about 2^24 names
  const tag = `${prefix}:${hash.digest("hex").slice(0, 12)}`;
  if (await hasImage(docker, tag)) {
    return tag;
  }
  const base = FROM.exec(files.Dockerfile ?? "")?.[1];
  if (base) {
    await pullImage(docker, base, (step) =>
      onProgress({ stage: "pulling", ...step })
    );
  }
  const context = await new Bun.Archive(files).bytes();
  onProgress({ stage: "building", done: 0, total: 1 });
  await follow(
    docker,
    await docker.buildImage(
      Readable.from(Buffer.from(context)),
      browserBuildOptions(tag)
    ),
    (event) => {
      const step = event.stream ? STEP.exec(event.stream) : null;
      if (step) {
        onProgress({
          stage: "building",
          done: Number(step[1]) - 1,
          total: Number(step[2]),
        });
      }
    }
  );
  if (!(await hasImage(docker, tag))) {
    throw new Error(`The build of ${tag} ended without the image.`);
  }
  return tag;
};
