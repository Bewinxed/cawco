/** What GitLab knows a project by whatever it is called: its id. */
import { Effect, Schema } from "effect";
import { type ProviderFailure, refusedWith } from "../read-stop";
import { type GitLabClient, gitlabAsk } from "./client";

const Known = Schema.Struct({ id: Schema.Number });
const unread = (path: string): ProviderFailure =>
  refusedWith(`GitLab's answer about ${path} can't be read`);

export const gitlabRepositoryId = (
  { api }: GitLabClient,
  path: string,
  requestMs: number
): Effect.Effect<number, ProviderFailure> =>
  gitlabAsk(
    requestMs,
    "read the project",
    path,
    async (): Promise<unknown> => await api.Projects.show(path)
  ).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(Known)),
    Effect.map(({ id }) => id),
    Effect.catchTag("SchemaError", () => Effect.fail(unread(path)))
  );
