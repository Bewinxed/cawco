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

const DESK = { args: { height: 820 }, parameters: { viewport: 1440 } };
const PHONE = { args: { height: 780 }, parameters: { viewport: 390 } };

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
  args: { recap: BOTH },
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

/** I'm back on my desk: two questions wait, two delegates landed, three tasks moved. */
export const Desk = { ...DESK };

/** The same night, opened on my phone. */
export const Phone = { ...PHONE };

/** It worked all night by itself and needs nothing from me. */
export const OnlyWorkedDesk = {
  ...DESK,
  args: { ...DESK.args, recap: WORKED },
};

/** It worked all night by itself, on my phone. */
export const OnlyWorkedPhone = {
  ...PHONE,
  args: { ...PHONE.args, recap: WORKED },
};

/** It also stopped to ask me something and waits on a push: the push stands under the recap, the question blocks in it beside two that don't. */
export const WithQuestionDesk = {
  ...DESK,
  args: { ...DESK.args, asked: true, pushAsked: true },
};

/** The recap on my phone, its question folded to its bar under it. */
export const WithQuestionPhone = {
  ...PHONE,
  args: { ...PHONE.args, asked: true },
};

/** I pressed that bar: the question opens under the recap. */
export const QuestionOpenPhone = {
  ...PHONE,
  args: { ...PHONE.args, asked: true, unfolded: true },
};

/** A question open under a night it only worked through. */
export const OnlyWorkedWithQuestion = {
  ...PHONE,
  args: { ...PHONE.args, asked: true, unfolded: true, recap: WORKED },
};
