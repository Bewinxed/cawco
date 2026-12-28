/**
 * What GitHub knows a repository by whatever it is called: its id, which
 * stays through a rename and a transfer. A name it had answers with where the
 * repository is now, until another takes the name.
 */
import { Effect, Schema } from "effect";
import { type ProviderFailure, refusedWith, request } from "../read-stop";
import { refusalWords } from "./answer";
import type { GitHubClient } from "./client";

const Known = Schema.Struct({ id: Schema.Number });

export const githubRepositoryId = (
  client: GitHubClient,
  path: string,
  requestMs: number
): Effect.Effect<number, ProviderFailure> => {
  const [owner = "", repo = ""] = path.split("/");
  return request(
    "GitHub",
    requestMs,
    async (signal): Promise<unknown> =>
      (await client.repos.get({ owner, repo, request: { signal } })).data,
    (error) => {
      const { code, resumeAt, words } = refusalWords(
        error,
        "read the repository",
        path
      );
      return refusedWith(words, code, resumeAt);
    }
  ).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(Known)),
    Effect.map(({ id }) => id),
    Effect.catchTag("SchemaError", () =>
      Effect.fail(refusedWith(`GitHub gave no id for ${path}`))
    )
  );
};
