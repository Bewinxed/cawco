/**
 * Connections (Projects spec §3, §5.5): a signed-in outside service the hub
 * holds the key for. Each is one named row; two accounts of one service are
 * two rows (`x-brand`, `x-founder`). A session never holds a connection's
 * key: a delegate type (or a project) lists the connections its sessions may
 * use, and the hub calls their tools for them (`conn__<name>__<tool>`).
 */
import { FORGE_IDS, type ForgeId } from "@cawco/providers/provider";
import type { RelayProvider } from "./relays";

/**
 * The services that push their events and are never polled for them (§5.5:
 * "Caw offers the relay when you connect a push-only service"), each with
 * the relay provider that checks its deliveries' signature (hub relay.ts).
 * A project that gets one of these signed in hears nothing from it until it
 * has a relay, so Caw is woken to offer one. Stripe is the one service the
 * relay verifies by its own scheme (`Stripe-Signature`); GitHub is polled.
 */
const PUSH_ONLY_SERVICES: Readonly<Record<string, RelayProvider>> = {
  stripe: "stripe",
};

/** The relay provider a connection's service needs, when it is push-only; the service as its row says it. */
export const pushOnlyProvider = (service: string): RelayProvider | undefined =>
  Object.hasOwn(PUSH_ONLY_SERVICES, service.trim().toLowerCase())
    ? PUSH_ONLY_SERVICES[service.trim().toLowerCase()]
    : undefined;

/**
 * How the hub reaches the service's MCP server: `http` (Streamable HTTP),
 * `sse` (the older HTTP+SSE transport), or `stdio` (a command the hub runs on
 * its own machine).
 */
export const CONNECTION_TRANSPORTS = ["http", "sse", "stdio"] as const;
export type ConnectionTransport = (typeof CONNECTION_TRANSPORTS)[number];

/**
 * How the hub signs in: `none`; `bearer` (`Authorization: Bearer <key>`);
 * `header` (the key as the value of the header `header` names, or for
 * `stdio` the environment variable it names); `oauth` (the MCP authorization
 * flow, run and refreshed by the hub); `app` (an app acting as itself: a
 * GitHub App the hub registered from a manifest and the person installed,
 * whose private key mints an hour's token, or a Linear OAuth app authorized
 * with `actor=app`, its 24-hour tokens refreshed by the hub); `gh` (GitHub as
 * the person, with the token a fleet machine's `gh` holds, read there each
 * time it is needed); `device` (GitHub as the person, signed in with a code
 * at github.com/login/device through CawCo's own OAuth app).
 */
export const CONNECTION_AUTHS = [
  "none",
  "bearer",
  "header",
  "oauth",
  "app",
  "gh",
  "device",
] as const;
export type ConnectionAuth = (typeof CONNECTION_AUTHS)[number];

/** The services whose API a connection is read with to follow a project's repositories: the forges' provider ids. */
export type ApiProvider = ForgeId;

/** Where a connection reads its service's API: its provider and the origin it answers at (`https://gitlab.example.com`). */
export type ConnectionApi =
  | { origin: string; provider: ApiProvider }
  /** A `gitea` connection over HTTP: the gitea-mcp server says which Gitea it serves (its `get_me`), not its own URL. */
  | { origin: null; provider: "gitea" };

/** What of a connection names its API. */
type ApiNamed = Pick<
  ConnectionView,
  "args" | "auth" | "service" | "transport" | "url"
>;

/** The sign-ins with which a `github` connection reads GitHub's REST API ({@link connectionApi}). */
const GITHUB_REST_SIGN_INS: ReadonlySet<ConnectionAuth> = new Set([
  "bearer",
  "app",
  "gh",
  "device",
]);

const HOST_FLAGS: ReadonlySet<string> = new Set(["-H", "-host", "--host"]);

/** A URL as the platform parses it; null for none. */
const urlOf = (text: string): URL | null => {
  try {
    return new URL(text);
  } catch {
    // The parser's TypeError says only that this is no URL, which null says.
    return null;
  }
};

/** An http(s) URL's origin; undefined for anything else. */
const originOf = (text: string | undefined): string | undefined => {
  const url = text ? urlOf(text) : null;
  return url && (url.protocol === "https:" || url.protocol === "http:")
    ? url.origin
    : undefined;
};

/**
 * The origin a command's arguments name: the value of a host flag
 * (gitea-mcp's `-H`, `-host`, `--host`, as `--host <url>` or
 * `--host=<url>`), else the first argument that is an http(s) URL.
 */
const argsOrigin = (args: readonly string[]): string | undefined => {
  for (const [at, arg] of args.entries()) {
    const equals = arg.indexOf("=");
    const flag = equals < 0 ? arg : arg.slice(0, equals);
    if (HOST_FLAGS.has(flag)) {
      return originOf(equals < 0 ? args[at + 1] : arg.slice(equals + 1));
    }
  }
  return args.map(originOf).find((one) => one !== undefined);
};

/**
 * Where a connection reads its service's API, so a project it names
 * follows that service's repositories it links (hub db/watches.ts): undefined
 * for a connection that reads none.
 * - **GitHub**: a `github` connection that reads GitHub's REST API with its
 *   own token, on github.com: a token (`bearer`), a GitHub App's
 *   installation, a machine's gh, or a code sign-in (`device`). An MCP
 *   OAuth sign-in's token is for GitHub's MCP server alone.
 * - **GitLab**: a `gitlab` connection with a key (`bearer`: a personal,
 *   project or group access token, which "you can use … to authenticate
 *   with the API", docs.gitlab.com/api/rest/authentication; one with the
 *   `api` and `mcp` scopes serves both), on the host its server URL names
 *   (GitLab's MCP server is served by GitLab itself,
 *   `https://<host>/api/v4/mcp`), or a command's URL argument, else
 *   gitlab.com. An MCP OAuth sign-in's token is for GitLab's MCP server
 *   alone ("`/api/v4/mcp` lists only `mcp`, the one scope that it
 *   accepts", same page).
 * - **Gitea**: a `gitea` connection, read through its own gitea-mcp tools,
 *   whatever its sign-in: a command names its Gitea by gitea-mcp's host
 *   flag, else gitea-mcp's own default, gitea.com ("Gitea host URL
 *   (default: https://gitea.com)"); one over HTTP is asked
 *   (`origin: null`).
 */
export const connectionApi = (
  connection: ApiNamed
): ConnectionApi | undefined => {
  const service = connection.service.trim().toLowerCase();
  const args = connection.args ?? [];
  const command = connection.transport === "stdio";
  switch (service) {
    case "github":
      return GITHUB_REST_SIGN_INS.has(connection.auth)
        ? { provider: "github", origin: "https://github.com" }
        : undefined;
    case "gitlab":
      return connection.auth === "bearer"
        ? {
            provider: "gitlab",
            origin:
              (command ? argsOrigin(args) : originOf(connection.url)) ??
              "https://gitlab.com",
          }
        : undefined;
    case "gitea":
      return command
        ? { provider: "gitea", origin: argsOrigin(args) ?? "https://gitea.com" }
        : { provider: "gitea", origin: null };
    default:
      return;
  }
};

/** What of a connection says whose its server is. */
type ServerNamed = Pick<
  ConnectionView,
  "args" | "command" | "service" | "transport" | "url"
>;

/** What a word of a command says of where its program comes from, which is nothing of what it is: a URL, or a repository on GitHub (`npx github:owner/slack-mcp`). */
const FETCHED_FROM = /^\S*:\/\/\S*$|^github:/u;

/** What a connection says of whose its server is: its service, its URL's host, its command's words. */
const serverWords = ({ args, command, service, url }: ServerNamed): string =>
  [
    service,
    urlOf(url ?? "")?.hostname,
    ...[command, ...(args ?? [])].filter(
      (word) => word && !FETCHED_FROM.test(word)
    ),
  ]
    .filter(Boolean)
    .join(" ");

/** A forge that has no provider here, or git itself, as a server is named for it. */
const OTHER_FORGES =
  /azure.?devops|dev\.azure|visualstudio|bitbucket|codeberg|codecommit|forgejo|gerrit|gitee\b|gogs|sourcehut|\bsr\.ht\b|\bgit\b/iu;

/**
 * The forge whose server a connection is, by what it is named, however it
 * signs in: one CawCo has a provider of; `other` for one it has none of;
 * undefined for a connection named for none.
 */
export const connectionForge = (
  connection: ServerNamed
): ForgeId | "other" | undefined => {
  const words = serverWords(connection);
  return (
    FORGE_IDS.find((forge) => words.toLowerCase().includes(forge)) ??
    (OTHER_FORGES.test(words) ? "other" : undefined)
  );
};

const GITLAB_MCP_PATH = /\/api\/v4\/mcp\/?$/u;
/** The hosts of GitHub's own MCP server (`api.githubcopilot.com`) and of github.com. */
const GITHUB_HOSTS = /(?:^|\.)github(?:copilot)?\.com$/u;
/** How github-mcp-server is told of a GitHub Enterprise. */
const GITHUB_HOST_FLAG = /^--?gh-host\b/u;

/**
 * The address of the GitHub or GitLab a connection's server is of. GitLab
 * serves its MCP server itself, under its own address
 * (`https://<host>/api/v4/mcp`); a command names a GitLab by a URL argument,
 * else it is gitlab.com. Undefined for a server that may be of another GitHub
 * than github.com, which nothing it holds says.
 */
export const forgeAddress = (
  forge: "github" | "gitlab",
  { args = [], transport, url }: ServerNamed
): string | undefined => {
  const isCommand = transport === "stdio";
  if (forge === "gitlab") {
    return (
      (isCommand ? argsOrigin(args) : url?.replace(GITLAB_MCP_PATH, "")) ??
      "https://gitlab.com"
    );
  }
  const isGitHubs = isCommand
    ? !args.some((arg) => GITHUB_HOST_FLAG.test(arg))
    : GITHUB_HOSTS.test(urlOf(url ?? "")?.hostname ?? "");
  return isGitHubs ? "https://github.com" : undefined;
};

/** The services an `app` connection is built for. */
export const APP_SERVICES = ["github", "linear"] as const;
export type AppService = (typeof APP_SERVICES)[number];

/**
 * An `app` connection's registration, as every route answers it: what names
 * the app, never its private key or client secret.
 * - GitHub: the app the manifest made ("The manifest flow creates the GitHub
 *   App registration and generates the app's webhook secret, private key
 *   (PEM file), client secret, and GitHub App ID", docs.github.com,
 *   registering a GitHub App from a manifest), named here once it is
 *   installed: its ID, its installation, and its slug.
 * - Linear: the OAuth app's client ID; "Resources are created as the
 *   application" with `actor=app` (linear.app/developers/oauth-2-0-authentication).
 */
export type ConnectionApp =
  | { appId: string; installationId: string; service: "github"; slug?: string }
  | { clientId: string; service: "linear" };

/**
 * One account a machine's `gh` is signed in to, as `gh auth status --json
 * hosts` lists it (cli/cli pkg/cmd/auth/status: `host`, `login`, `active`,
 * `scopes` "repo, read:org" as GitHub's `X-OAuth-Scopes` header gives them).
 */
export interface GhAccount {
  active: boolean;
  host: string;
  login: string;
  scopes: string[];
}

/** A machine's gh account the hub can make a connection from: Sign in to GitHub lists each. */
export interface GhSignIn extends GhAccount {
  /** The machine as a sentence names it. */
  machine: string;
  machineId: string;
}

/**
 * The machine control that lists its gh's signed-in accounts (agent
 * host-gh.ts `ghAccounts`): no args; answers {@link GhAccount}[], empty when
 * gh is not there or signed in to nothing.
 */
export const CONTROL_GH_ACCOUNTS = "ghAccounts";

/**
 * The machine control that reads its gh's token for one account (`gh auth
 * token --hostname <host> --user <login>`): args `[host, login]`; answers
 * {@link GhToken}, refused when gh has none for it. Only the hub asks it, and
 * only for a `gh` connection.
 */
export const CONTROL_GH_TOKEN = "ghToken";

/** What {@link CONTROL_GH_TOKEN} answers. */
export interface GhToken {
  token: string;
}

/** A {@link GhRepo}'s owner: a person's account or an organization. */
export interface GhRepoOwner {
  avatarUrl: string;
  kind: "user" | "org";
  login: string;
}

/**
 * One GitHub repository a machine's gh sees, as GitHub's `GET /user/repos`
 * lists it (`full_name`, `owner`, `clone_url`, `ssh_url`,
 * `updated_at`, `description`, `private`), named as `gh repo list --json` names the same
 * fields.
 */
export interface GhRepo {
  /** None when the repository has no description. */
  description: string | null;
  isPrivate: boolean;
  /** `owner/name`. */
  nameWithOwner: string;
  /** Who owns it: GitHub's `owner.login`, `owner.avatar_url`, and `owner.type` ("Organization" an `org`, any other a `user`). */
  owner: GhRepoOwner;
  /** `git@github.com:owner/name.git`. */
  sshUrl: string;
  /** ISO 8601, when GitHub last updated the repository. */
  updatedAt: string;
  /** `https://github.com/owner/name.git`: what the clone takes. */
  url: string;
}

/**
 * What {@link CONTROL_GH_REPOS} answers: the repositories, latest updated
 * first; or that the machine has no gh (`no-gh`), or a gh signed in to
 * nothing GitHub accepts (`signed-out`).
 */
export type GhRepoList =
  | { kind: "listed"; repos: GhRepo[] }
  | { kind: "no-gh" }
  | { kind: "signed-out" };

/**
 * The machine control that lists the GitHub repositories its gh sees, the
 * person's own, the ones they collaborate on and their organizations'
 * (agent host-gh.ts `ghRepos`): no args; answers {@link GhRepoList}. The
 * New session form's repository picker asks it of the selected machine.
 */
export const CONTROL_GH_REPOS = "ghRepos";

/**
 * What {@link CONTROL_GH_REPO} answers for one git URL. On GitHub: `found`,
 * the repository as GitHub's GraphQL `repository` reads it, with its social
 * image only where its owner set one (`usesCustomOpenGraphImage`: GitHub's
 * generated card repeats the row's own words); `not-found` where gh sees
 * none there (none stands there, or gh's account may not read it); `no-gh`
 * or `signed-out` as {@link GhRepoList} says them. On any other host,
 * `other-host`: what the repository's web page says of itself (its
 * `og:description` and `og:image`), each none where there is no page to
 * read (an ssh URL) or it said nothing in time.
 */
export type GhRepoLookup =
  | { kind: "found"; repo: GhRepo; socialImageUrl: string | null }
  | {
      kind: "other-host";
      description: string | null;
      socialImageUrl: string | null;
    }
  | { kind: "not-found" }
  | { kind: "no-gh" }
  | { kind: "signed-out" };

/**
 * The machine control that looks up the repository at one git URL (agent
 * host-gh.ts `ghRepo`): args `[url]`; answers {@link GhRepoLookup}. The New
 * session form's repository picker asks it of the selected machine for a
 * pasted URL its list does not hold.
 */
export const CONTROL_GH_REPO = "ghRepo";

/** `signed-in`: its tools answer. `needs-sign-in`: a key or a sign-in is owed. `error`: `reason` says what failed. */
export type ConnectionState = "signed-in" | "needs-sign-in" | "error";

/** A connection as every route and tool answers it: never its key. */
export interface ConnectionView {
  /** Which account of the service it is, in the owner's words (`@brand`). */
  account: string;
  /** For `app` auth, once its registration is held: what names the app. */
  app?: ConnectionApp;
  /** Areas whose every project's sessions may use it, read as each area's projects now (core areas.ts). */
  areas: string[];
  args?: string[];
  auth: ConnectionAuth;
  /** For `stdio`: the command the hub runs. */
  command?: string;
  createdAt: number;
  /**
   * For `device` auth, while its code sign-in can still finish: the code the
   * person enters, where, and when it lapses, epoch ms.
   */
  device?: { expiresAt: number; userCode: string; verificationUri: string };
  /** For `gh` auth: the machine whose gh it reads, and the account there. */
  gh?: { host: string; login: string; machine: string; machineId: string };
  /** Whether a key or OAuth tokens are held for it. */
  hasSecret: boolean;
  /** For `header` auth: the header (or, for `stdio`, the environment variable) the key goes in. */
  header?: string;
  id: string;
  name: string;
  /** Projects whose every session may use it, beside the delegate types that list it. */
  projects: string[];
  /** Why it is in `error` or `needs-sign-in`; absent when signed in. */
  reason?: string;
  /** Free text: github, x, linear… */
  service: string;
  /**
   * The sign-in under way, while it can still finish: the page it was sent
   * to and when it lapses, epoch ms. A press on the row opens that same
   * page again rather than starting another.
   */
  signIn?: { expiresAt: number; url: string };
  state: ConnectionState;
  /** Its tools' names, as the hub last listed them; absent before a first listing. */
  tools?: string[];
  transport: ConnectionTransport;
  updatedAt: number;
  /** For `http` and `sse`: the server's URL. */
  url?: string;
}
