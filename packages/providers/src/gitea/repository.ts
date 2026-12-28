/**
 * What a Gitea (or a Forgejo, whose API is the same here) knows a repository
 * by whatever it is called, its id, and whose branch a pull request is of.
 * Read from its REST API as it is, signed in or not: gitea-mcp, the client of
 * everything else here (client.ts), isn't on every machine that clones from a
 * Gitea, and answers no ids.
 */
import { Effect, Schema } from "effect";
import { type ProviderFailure, refusedWith, request } from "../read-stop";

/** Where a Gitea's API answers, and the token it is asked with, if any. */
export interface GiteaApi {
  api: string;
  token?: string;
}

const Known = Schema.Struct({ id: Schema.Number });
const Sides = Schema.Struct({
  base: Schema.Struct({ repo_id: Schema.Number }),
  head: Schema.Struct({ repo_id: Schema.Number }),
});

const giteaRead = <A, I>(
  { api, token }: GiteaApi,
  path: string,
  requestMs: number,
  schema: Schema.Codec<A, I>
): Effect.Effect<A, ProviderFailure> =>
  request(
    "Gitea",
    requestMs,
    async (signal): Promise<unknown> => {
      const answer = await fetch(`${api}/api/v1/repos/${path}`, {
        signal,
        ...(token === undefined
          ? {}
          : { headers: { authorization: `token ${token}` } }),
      });
      if (!answer.ok) {
        throw new Error(`it answered ${answer.status}`);
      }
      return await answer.json();
    },
    (error) =>
      refusedWith(
        `Gitea did not answer about ${path}: ${error instanceof Error ? error.message : String(error)}`
      )
  ).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(schema)),
    Effect.catchTag("SchemaError", () =>
      Effect.fail(refusedWith(`Gitea's answer about ${path} can't be read`))
    )
  );

const inUrl = (path: string): string =>
  path.split("/").map(encodeURIComponent).join("/");

export const giteaRepositoryId = (
  at: GiteaApi,
  path: string,
  requestMs: number
): Effect.Effect<number, ProviderFailure> =>
  giteaRead(at, inUrl(path), requestMs, Known).pipe(Effect.map(({ id }) => id));

/** Whether pull request `number` brings a branch of the repository itself; one whose own is gone brings none of it. */
export const giteaPullIsOwn = (
  at: GiteaApi,
  path: string,
  number: number,
  requestMs: number
): Effect.Effect<boolean, ProviderFailure> =>
  giteaRead(at, `${inUrl(path)}/pulls/${number}`, requestMs, Sides).pipe(
    Effect.map(({ base, head }) => base.repo_id === head.repo_id)
  );
