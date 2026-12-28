/**
 * Writes made on this machine with its own sign-in (docs/forge-adapters.md,
 * provider spec §2.8 D4): the hub's write door sends one
 * (`CONTROL_GIT_POST`: a session's `git_post`, a landing's pull or
 * merge request, usability feedback), and {@link gitPost} finds the forge
 * the repository's host is on and the host's sign-in there ({@link forgeOn},
 * each forge's CLI asked), makes that forge's provider's client from the
 * sign-in (GitHub's Octokit, GitLab's @gitbeaker/rest, Gitea's gitea-mcp)
 * and runs its provider's `writes.run`: the same writes the hub makes with
 * a connection. It answers what the write made, which the door records.
 * {@link forgeRead} reads an item with the same sign-in, for what finished
 * work made that no connection reads.
 *
 * The credential is read on the host, used here, and never sent anywhere but
 * its forge.
 */
import type {
  ForgeItemSaid,
  ForgeReadAsk,
  ForgeReadVerdict,
} from "@cawco/core/forge-read";
import {
  type ForgeAsk,
  type ForgeVerdict,
  isMachineWrite,
} from "@cawco/core/git-post";
import { externalItemWords } from "@cawco/core/words/external-items";
import { mayBeMadeWords } from "@cawco/core/words/forge";
import { giteaItems } from "@cawco/providers/gitea/items";
import {
  giteaPullIsOwn,
  giteaRepositoryId,
} from "@cawco/providers/gitea/repository";
import { giteaWrites } from "@cawco/providers/gitea/writes";
import {
  githubAnonymousClient,
  githubApiOf,
  githubTokenClient,
} from "@cawco/providers/github/client";
import { githubItems, githubPullDetails } from "@cawco/providers/github/items";
import { githubRepositoryId } from "@cawco/providers/github/repository";
import { githubWrites } from "@cawco/providers/github/writes";
import { gitlabClient } from "@cawco/providers/gitlab/client";
import { gitlabPullDetails } from "@cawco/providers/gitlab/details";
import { gitlabItems } from "@cawco/providers/gitlab/items";
import {
  gitlabPullIsOwn,
  gitlabRepository,
} from "@cawco/providers/gitlab/repository";
import { gitlabWrites } from "@cawco/providers/gitlab/writes";
import type {
  ForgeId,
  ItemRead,
  MirroredRef,
  PullDetails,
  WriteMade,
} from "@cawco/providers/provider";
import {
  failureWords,
  type ProviderFailure,
  ProviderUnanswered,
} from "@cawco/providers/read-stop";
import { itemOfUrlOn, repoAt } from "@cawco/providers/registry";
import { Effect, Result } from "effect";
import { runPromise } from "../daemon-runtime";
import type { ForgeLogin, ForgeSignIn } from "./forge-adapter";
import { giteaCaller, giteaLogin } from "./gitea-sign-in";
import { githubLogin } from "./github-sign-in";
import { gitlabLogin } from "./gitlab-sign-in";

/** Every forge's login. A host is the forge whose CLI alone signs in to it ({@link forgeOn}). */
const FORGE_LOGINS: readonly ForgeLogin[] = [
  githubLogin,
  gitlabLogin,
  giteaLogin,
];

/** How long one write may take here, all its requests together. Our choice. */
const CALL_MS = 60_000;

/** Each forge's CLI, as the person signs it in. */
const CLI_OF: Record<ForgeId, string> = {
  github: "gh",
  gitlab: "glab",
  gitea: "tea",
};

/**
 * The forge `host` is on, with the host's sign-in there; or why there is
 * none, in words. Every forge's CLI is asked: the host is a forge's when
 * that CLI alone keeps a login that could be it (a usable sign-in, or one
 * it names but cannot use). When more than one could be, which forge the
 * repository is on is not CawCo's to guess, and the session is asked for
 * the repository's URL, its port and all, which names one login.
 */
const forgeOn = async (
  host: string
): Promise<{ forge: ForgeId; signIn: ForgeSignIn } | string> => {
  const found = await Promise.all(
    FORGE_LOGINS.map(async (login) => ({
      forge: login.forge,
      signIn: await login.signIn(host),
    }))
  );
  const logins = found.filter(
    (each): each is { forge: ForgeId; signIn: ForgeSignIn | string } =>
      each.signIn !== undefined
  );
  const [only] = logins;
  if (logins.length > 1) {
    const named = logins
      .map(({ forge, signIn }) =>
        typeof signIn === "object"
          ? `${externalItemWords.source[forge]} through ${CLI_OF[forge]} at ${signIn.host}`
          : `${externalItemWords.source[forge]} through ${CLI_OF[forge]}`
      )
      .join(", ");
    const example =
      logins
        .map(({ signIn }) => (typeof signIn === "object" ? signIn.host : host))
        .find((each) => each !== host) ?? host;
    return `this machine signs in to ${host} as more than one forge (${named}), so which one the repository is on is not CawCo's to guess. Name the repository by its URL, its port included when its forge has one, with repo (for example repo: "https://${example}/owner/name"), and post again.`;
  }
  if (!only) {
    return `this machine has no sign-in on ${host}: neither gh, glab nor tea is signed in there (gh auth login --hostname ${host}, glab auth login --hostname ${host}, or tea login add --url https://${host}).`;
  }
  return typeof only.signIn === "object"
    ? { forge: only.forge, signIn: only.signIn }
    : only.signIn;
};

/** GitHub's client from the host's sign-in. */
const githubOn = (signIn: ForgeSignIn) =>
  githubTokenClient({
    api: signIn.api,
    token: signIn.token,
    userAgent: "CawCo",
    ...(signIn.socket ? { socket: signIn.socket } : {}),
  });

/** GitLab's client from the host's sign-in. */
const gitlabOn = (signIn: ForgeSignIn) =>
  gitlabClient({ api: signIn.api, token: signIn.token });

/** One write through the forge's provider, its client made from the host's sign-in. */
const written = (
  forge: ForgeId,
  signIn: ForgeSignIn,
  path: string,
  op: ForgeAsk["op"]
): Effect.Effect<WriteMade, ProviderFailure> => {
  switch (forge) {
    case "github":
      return githubWrites.run(githubOn(signIn), path, op);
    case "gitlab":
      return gitlabWrites.run(gitlabOn(signIn), path, op);
    case "gitea":
      return giteaWrites.run({ call: giteaCaller(signIn) }, path, op);
  }
};

/** Where a forge's pages stand: a Gitea's are under the address its API answers at, a path of its own included. */
const pagesOf = (forge: ForgeId, signIn: ForgeSignIn): string =>
  forge === "gitea" ? signIn.api : `https://${signIn.host}`;

/** What a made write hands back: what it made and the events it caused, no revision, which the hub reads off the item itself. */
const madeOf = (made: WriteMade): WriteMade => ({
  item: made.item,
  ...(made.comment ? { comment: made.comment } : {}),
  ...(made.existing === undefined ? {} : { existing: made.existing }),
  ...(made.events ? { events: made.events } : {}),
});

/**
 * A write the hub's write door sent: the repository's forge and the host's
 * sign-in there found by its host, then made once with that sign-in,
 * within {@link CALL_MS}.
 */
export const gitPost = async (ask: ForgeAsk): Promise<ForgeVerdict> => {
  const at = repoAt(ask.repo);
  if (!at) {
    return {
      kind: "refused",
      why: `cawco: ${ask.repo} names no repository on a forge: give its URL or host/owner/repo.`,
    };
  }
  const found = await forgeOn(at.host);
  if (typeof found === "string") {
    return { kind: "refused", why: `cawco: nothing was posted: ${found}` };
  }
  const { forge, signIn } = found;
  const what = `${externalItemWords.source[forge]} on ${signIn.host}`;
  const outcome = await runPromise(
    Effect.result(
      written(forge, signIn, at.path, ask.op).pipe(
        Effect.timeoutOrElse({
          duration: CALL_MS,
          orElse: () =>
            Effect.fail(
              new ProviderUnanswered({ service: what, after: CALL_MS })
            ),
        })
      )
    )
  );
  if (Result.isFailure(outcome)) {
    const { failure } = outcome;
    // The forge took it, or may have: its answer was lost or can't be read.
    const maybe =
      (failure._tag === "ProviderUnanswered" || failure.kind === "unsure") &&
      isMachineWrite(ask.op)
        ? mayBeMadeWords(forge, `${pagesOf(forge, signIn)}/${at.path}`, ask.op)
        : undefined;
    return maybe
      ? {
          kind: "unsure",
          why: `${what} did not say what it made. ${maybe} What came back: ${failureWords(failure)}`,
        }
      : { kind: "refused", why: `${what} failed: ${failureWords(failure)}` };
  }
  return {
    kind: "written",
    provider: forge,
    host: signIn.host,
    container: at.path.toLowerCase(),
    made: madeOf(outcome.success),
  };
};

/** One item read through the forge's provider, its client made from the host's sign-in. */
const itemRead = (
  forge: ForgeId,
  signIn: ForgeSignIn,
  item: MirroredRef
): Effect.Effect<ItemRead, ProviderFailure> => {
  switch (forge) {
    case "github":
      return githubItems.read(githubOn(signIn), item, null, CALL_MS);
    case "gitlab":
      return gitlabItems.read(gitlabOn(signIn), item, null, CALL_MS);
    case "gitea":
      return giteaItems.read(
        { call: giteaCaller(signIn) },
        item,
        null,
        CALL_MS
      );
  }
};

const DIGITS = /^\d+$/u;

/** A revision's version as the time the forge last changed it: its updated-at in ms, as GitHub, GitLab and Gitea give it. */
const changedAtOf = (version: string): number | null =>
  DIGITS.test(version) ? Number(version) : null;

/** A pull or merge request's checks and review decision through the forge's provider; none where the forge has no such read (Gitea, through gitea-mcp). */
const pullRead = (
  forge: ForgeId,
  signIn: ForgeSignIn,
  item: MirroredRef
): Effect.Effect<PullDetails | null, ProviderFailure> => {
  switch (forge) {
    case "github":
      return githubPullDetails(githubOn(signIn), item, CALL_MS);
    case "gitlab":
      return gitlabPullDetails(gitlabOn(signIn), item, CALL_MS);
    case "gitea":
      return Effect.succeed(null);
  }
};

/**
 * A read the hub asked of what finished work made (core linked.ts): the
 * forge the address's host is on, found by the host's sign-in as a write finds it
 * ({@link forgeOn}), and, when the address names a pull or merge request or
 * an issue there, that item as the forge says it now, read once with that
 * sign-in within {@link CALL_MS}. A repository's address answers its
 * forge alone.
 */
export const forgeRead = async (
  ask: ForgeReadAsk
): Promise<ForgeReadVerdict> => {
  const at = repoAt(ask.url);
  if (!at) {
    return {
      kind: "refused",
      why: `${ask.url} names nothing on a forge.`,
    };
  }
  const found = await forgeOn(at.host);
  if (typeof found === "string") {
    return { kind: "refused", why: found };
  }
  const { forge, signIn } = found;
  const item = itemOfUrlOn(forge, ask.url);
  if (!item || item.kind === "run") {
    return { kind: "read", forge, host: signIn.host, item: null };
  }
  const what = `${externalItemWords.source[forge]} on ${signIn.host}`;
  const outcome = await runPromise(
    Effect.result(
      Effect.all(
        [
          itemRead(forge, signIn, item),
          // Its checks and review: a refusal of them leaves the item's own
          // read standing.
          item.kind === "pr"
            ? pullRead(forge, signIn, item).pipe(
                Effect.catch(() => Effect.succeed(null))
              )
            : Effect.succeed(null),
        ],
        { concurrency: "unbounded" }
      ).pipe(
        Effect.timeoutOrElse({
          duration: CALL_MS,
          orElse: () =>
            Effect.fail(
              new ProviderUnanswered({ service: what, after: CALL_MS })
            ),
        })
      )
    )
  );
  if (Result.isFailure(outcome)) {
    return {
      kind: "refused",
      why: `${what} failed: ${failureWords(outcome.failure)}`,
    };
  }
  const [read, pull] = outcome.success;
  const said: ForgeItemSaid | null =
    read.kind === "read"
      ? {
          title: read.revision.snapshot.title,
          state: read.revision.snapshot.state,
          stateName: read.revision.snapshot.stateName,
          author: read.revision.snapshot.author?.login ?? null,
          changedAt: changedAtOf(read.revision.version),
          ref: item.ref,
          pull,
        }
      : null;
  return { kind: "read", forge, host: signIn.host, item: said };
};

/** The forges' own public hosts, which anyone reads a public repository on. */
const PUBLIC_HOSTS: ReadonlyMap<string, ForgeId> = new Map([
  ["codeberg.org", "gitea"],
  ["gitea.com", "gitea"],
  ["github.com", "github"],
  ["gitlab.com", "gitlab"],
]);

/** Where a forge's API answers, and what it is asked with, if anything. */
interface Readable {
  api: string;
  forge: ForgeId;
  token?: string;
}

/** The forge `host` is on, with the host's sign-in there or, on a public host or one `known` to be a forge's, none; undefined where this machine knows of none. */
const readableOn = async (
  host: string,
  known?: Readable
): Promise<Readable | undefined> => {
  const found = await forgeOn(host);
  if (typeof found !== "string") {
    const { api, token } = found.signIn;
    return { api, forge: found.forge, token };
  }
  const forge = PUBLIC_HOSTS.get(host);
  return forge === undefined
    ? known
    : {
        api: forge === "github" ? githubApiOf(host) : `https://${host}`,
        forge,
      };
};

/** `asked` of the forge at `host`, as {@link readableOn} finds it; undefined where none is, or it does not say, which the log says. */
const askedOf = async <A>(
  host: string,
  what: string,
  asked: (on: Readable) => Effect.Effect<A, ProviderFailure>,
  known?: Readable
): Promise<A | undefined> => {
  const on = await readableOn(host, known);
  if (!on) {
    return;
  }
  const outcome = await runPromise(Effect.result(asked(on)));
  if (Result.isSuccess(outcome)) {
    return outcome.success;
  }
  console.warn(`[forge] ${host}/${what}: ${failureWords(outcome.failure)}`);
};

const githubReader = ({ api, token }: Readable) =>
  token === undefined
    ? githubAnonymousClient(api, "CawCo")
    : githubTokenClient({ api, token, userAgent: "CawCo" });

const gitlabReader = ({ api, token }: Readable) =>
  gitlabClient({ api, token: token ?? "" });

/** What the forge of the repository at git URL `url` knows it by, whatever it is called there (`github:123`); undefined where that can't be known. */
export const repositoryId = async (
  url: string
): Promise<string | undefined> => {
  const at = repoAt(url);
  return (
    at &&
    (await askedOf(at.host, at.path, (on) => {
      const id = {
        gitea: () => giteaRepositoryId(on, at.path, CALL_MS),
        github: () => githubRepositoryId(githubReader(on), at.path, CALL_MS),
        gitlab: () =>
          gitlabRepository(gitlabReader(on), at.path, CALL_MS).pipe(
            Effect.map((project) => project.id)
          ),
      }[on.forge]();
      return id.pipe(Effect.map((one) => `${on.forge}:${one}`));
    }))
  );
};

/** The path of the project that the GitLab at `origin` numbers `id`; undefined where it doesn't say. */
export const gitlabProjectPath = (
  origin: string,
  id: string
): Promise<string | undefined> =>
  askedOf(
    new URL(origin).host,
    `project ${id}`,
    (on) =>
      gitlabRepository(gitlabReader(on), id, CALL_MS).pipe(
        Effect.map(({ path }) => path)
      ),
    { api: origin, forge: "gitlab" }
  );

/** Whether pull or merge request `number` of repository `path` on `forge`, a GitLab or a Gitea at `origin`, brings a branch of that repository itself; undefined where that can't be known. */
export const pullIsOwn = (
  forge: "gitea" | "gitlab",
  origin: string,
  path: string,
  number: number
): Promise<boolean | undefined> =>
  askedOf(
    new URL(origin).host,
    `${path} ${number}`,
    (on) =>
      forge === "gitlab"
        ? gitlabPullIsOwn(gitlabReader(on), path, number, CALL_MS)
        : giteaPullIsOwn(on, path, number, CALL_MS),
    { api: origin, forge }
  );

/** The host's sign-in to the GitHub at `origin`: where its API answers, and the token it is asked with; undefined where gh has none there. */
export const githubSignIn = async (
  origin: string
): Promise<{ api: string; token: string } | undefined> => {
  const signIn = await githubLogin.signIn(new URL(origin).host);
  return typeof signIn === "object" ? signIn : undefined;
};
