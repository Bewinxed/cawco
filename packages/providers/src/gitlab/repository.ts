/** What GitLab knows a project by whatever it is called, its id, and whose branch a merge request is of. */
import { Effect, Schema } from "effect";
import { type ProviderFailure, refusedWith } from "../read-stop";
import { type GitLabClient, gitlabAsk } from "./client";

const Known = Schema.Struct({ id: Schema.Number });
const Sides = Schema.Struct({
  source_project_id: Schema.NullOr(Schema.Number),
  target_project_id: Schema.Number,
});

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

/** Whether merge request `number` brings a branch of the project itself; one whose source project is gone brings none of it. */
export const gitlabPullIsOwn = (
  { api }: GitLabClient,
  path: string,
  number: number,
  requestMs: number
): Effect.Effect<boolean, ProviderFailure> =>
  gitlabAsk(
    requestMs,
    `read !${number}`,
    path,
    async (): Promise<unknown> => await api.MergeRequests.show(path, number)
  ).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(Sides)),
    Effect.map((sides) => sides.source_project_id === sides.target_project_id),
    Effect.catchTag("SchemaError", () => Effect.fail(unread(path)))
  );
