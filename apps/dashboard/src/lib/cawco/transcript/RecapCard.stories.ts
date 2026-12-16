/**
 * The recap of the person's return over a session's composer (Component
 * Story Format 3, live): the real card in the real pane and composer, at
 * the end of a conversation that went on without them (recap-live.svelte),
 * on a hub met at the network's edge. Close and a message put it away; a
 * question parked in the composer stands under it.
 */
import { HttpResponse, http } from "msw";
import { standHub } from "#lib/cawco/hub/hub-fixture.js";
import { BOTH, QUESTIONS, STAGES, TASKS, WORKED } from "./recap-fixtures";
import RecapLive, { ASKS, RECAP_ACT } from "./recap-live.svelte";

/** The card put away, as the hub takes it: the page hears that it is gone. */
const putAway = http.post(
  "*/api/instances/:id/recaps/:line/put-away",
  ({ params }) => {
    dispatchEvent(new CustomEvent(RECAP_ACT, { detail: { id: params.id } }));
    return HttpResponse.json({});
  }
);

export default {
  title: "Composer/While you were away",
  component: RecapLive,
  parameters: { viewport: "desk" },
  args: { height: 800, recap: BOTH },
  async beforeEach() {
    await standHub({
      http: [
        putAway,
        http.get("*/api/instances/:id/questions", ({ params }) =>
          HttpResponse.json({
            questions: String(params.id).includes(ASKS) ? QUESTIONS : [],
          })
        ),
        http.get("*/api/instances/:id/parked", () =>
          HttpResponse.json({ items: [] })
        ),
        http.get("*/api/projects/:project/stages", () =>
          HttpResponse.json({
            source: "file",
            suggestions: [],
            template: null,
            stages: STAGES,
            moves: [],
            views: [],
            problems: [],
          })
        ),
        http.get("*/api/projects/:project/tasks/:task", ({ params }) => {
          const task = TASKS[String(params.task)];
          return task
            ? HttpResponse.json({
                ...task,
                id: params.task,
                description: "",
                todos: [],
                comments: [],
              })
            : new HttpResponse(null, { status: 404 });
        }),
        // Any other read stays in flight: what the pane shows is seeded.
        http.all("*/api/*", () => new Promise<never>(() => undefined)),
      ],
    });
  },
};

/** Two questions wait, two delegates landed, three tasks moved. */
export const Return = {};

/** It worked all night by itself and needs nothing from you. */
export const OnlyWorked = {
  args: { recap: WORKED },
};

/** Stopped to ask a question and waits on a push: the blocking question stands beside the others. */
export const WithQuestion = {
  args: { asked: true, pushAsked: true },
};

/** The agent's question stands open under the recap. */
export const QuestionOpen = {
  args: { asked: true, unfolded: true },
};

/** A question stands open under a night it only worked through. */
export const OnlyWorkedWithQuestion = {
  args: { asked: true, unfolded: true, recap: WORKED },
};
