/**
 * Which forge, on which host, each hub connection reads (core
 * `connectionApi`): what the follow rule (db/watches.ts) and the poll
 * (clock.ts) read a connection by, and what makes a self-managed host's
 * URLs read as its provider's items (providers registry.ts `nameHosts`).
 *
 * Most connections name their host in what they hold (a GitLab server's URL,
 * gitea-mcp's `--host` argument). A `gitea` connection over HTTP does not:
 * its server says which Gitea it serves when asked (`get_me`, whose
 * `html_url` is on that Gitea), and the hub keeps what it said here,
 * learned by the poll loop ({@link learnHost}) at start, whenever the
 * connection's projects are written, and each time it comes to answer signed
 * in. Until then it follows nothing.
 */

import type { ConnectionView } from "@cawco/core/connections";
import {
  type ApiProvider,
  type ConnectionApi,
  connectionApi,
} from "@cawco/core/connections";
import { nameHosts } from "@cawco/providers/registry";
import { z } from "zod";

/** A forge a connection reads: its provider, its host as its URLs write it (port and all), and the origin its API answers at. */
export interface Forge {
  host: string;
  origin: string;
  provider: ApiProvider;
}

/** What of a connection names its forge. */
export type ForgeNamed = Pick<
  ConnectionView,
  "args" | "auth" | "name" | "service" | "transport" | "url"
>;

/** The origins `gitea` connections over HTTP said they serve, by connection name. */
const learned = new Map<string, string>();

/** The origin a `gitea` connection over HTTP serves, as its server said (`undefined`: forgotten, it said none). */
export const learnHost = (name: string, origin: string | undefined): void => {
  if (origin === undefined) {
    learned.delete(name);
    return;
  }
  learned.set(name, origin);
};

/** The last name of a path, a slash after it or not. */
const LAST_NAME = /\/[^/]*\/?$/u;

/** The tools that say whom a forge's server is signed in as: GitHub's and gitea-mcp's, that of earlier ones and forgejo-mcp, and zereight/gitlab-mcp's. */
export const WHO_TOOLS = ["get_me", "get_my_user_info", "whoami"] as const;

/** What such a tool answered: the page of the person it is signed in as, by GitHub's name for it and by the others'; under `Result` in some. */
const WhoShape = z.object({
  html_url: z.string().optional(),
  profile_url: z.string().optional(),
  web_url: z.string().optional(),
});
const WhoAnswer = z.union([
  z.object({ Result: WhoShape }).transform(({ Result }) => Result),
  WhoShape,
]);

/** The address of the forge that an answer of {@link WHO_TOOLS} is from: what their page there stands at, a path of the forge's own included. Undefined where it names none. */
export const servedAddress = (answer: {
  content: readonly ({ text: string; type: "text" } | { type: string })[];
}): string | undefined => {
  const text = answer.content
    .map((part) => ("text" in part && part.type === "text" ? part.text : ""))
    .join("");
  let said: unknown;
  try {
    said = JSON.parse(text);
  } catch {
    // No JSON: it names no forge.
    return;
  }
  const { data } = WhoAnswer.safeParse(said);
  const page = URL.parse(
    data?.html_url ?? data?.profile_url ?? data?.web_url ?? ""
  );
  return (
    page?.origin && `${page.origin}${page.pathname.replace(LAST_NAME, "")}`
  );
};

/** Whether a connection's forge is its server's to say. */
export const servedByServer = (connection: ForgeNamed): boolean =>
  connectionApi(connection)?.origin === null;

/** Whether a connection's forge is asked of its server, and not yet known. */
export const unlearned = (connection: ForgeNamed): boolean =>
  servedByServer(connection) && !learned.has(connection.name);

/** The forge a connection reads; undefined for one that reads none, or a Gitea whose server has not said which. */
export const forgeOf = (connection: ForgeNamed): Forge | undefined => {
  const api: ConnectionApi | undefined = connectionApi(connection);
  if (!api) {
    return;
  }
  const origin = api.origin ?? learned.get(connection.name);
  if (!origin) {
    return;
  }
  return { provider: api.provider, origin, host: new URL(origin).host };
};

/** Two forges are one: one provider on one host. */
export const sameForge = (
  a: Pick<Forge, "host" | "provider">,
  b: Pick<Forge, "host" | "provider">
): boolean =>
  a.provider === b.provider && a.host.toLowerCase() === b.host.toLowerCase();

const PORT = /:\d+$/u;

/** A host without its port, lower case: what a project's link (`host/path`, core `repoIdentity`) names it by. */
export const hostnameOf = (host: string): string =>
  host.toLowerCase().replace(PORT, "");

/**
 * The self-managed hosts every connection names, and every GitLab or Gitea
 * watch is of, so their URLs read as their provider's items: a watch
 * carries a Gitea over HTTP's host across a restart, before its server is
 * asked again.
 */
export const nameConnectionHosts = (
  connections: readonly ForgeNamed[],
  watches: readonly { host: string; provider: string }[]
): void => {
  nameHosts([
    ...connections.flatMap((connection) => {
      const forge = forgeOf(connection);
      return forge && forge.provider !== "github"
        ? [{ host: forge.host, provider: forge.provider }]
        : [];
    }),
    ...watches.flatMap(({ host, provider }) => {
      if (provider === "gitlab" || provider === "gitea") {
        const named: { host: string; provider: "gitlab" | "gitea" } = {
          host,
          provider,
        };
        return [named];
      }
      return [];
    }),
  ]);
};
