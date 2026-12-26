/**
 * The note a session left the person while they were away, over its
 * composer (Component Story Format 3, live): the real card in the real pane
 * and composer, at the end of a conversation that went on without them
 * (away-note-live.svelte), on a hub met at the network's edge. Close puts it
 * away; its minimize and a message fold it to its bar on the pill, where a
 * folded question's stands beside it. A question parked in the composer stands in front of
 * it, and the offer to make the session a project behind it, "Create
 * project" joining a project that already was. With no note, no card.
 */
import { HttpResponse, http } from "msw";
import { standHub } from "#lib/cawco/hub/hub-fixture.js";
import { LONG, NIGHT, STAGES, TASKS } from "./away-note-fixtures";
import AwayNoteLive, { NOTE_PUT_AWAY } from "./away-note-live.svelte";

/** The card put away, as the hub takes it: the page hears that it is gone. */
const putAway = http.post(
  "*/api/instances/:id/away-note/put-away",
  ({ params }) => {
    dispatchEvent(
      new CustomEvent(NOTE_PUT_AWAY, { detail: { id: params.id } })
    );
    return HttpResponse.json({ putAway: true });
  }
);

export default {
  title: "Composer/While you were away",
  component: AwayNoteLive,
  parameters: { viewport: "desk" },
  args: { height: 800, note: NIGHT },
  async beforeEach() {
    await standHub({
      http: [
        putAway,
        http.post("*/api/project-offers/:id/dismiss", () =>
          HttpResponse.json({ ok: true })
        ),
        http.post("*/api/project-offers/:id/accept", ({ params }) =>
          HttpResponse.json({
            joined: true,
            project: { id: "proj-arabic-type", name: "Arabic type" },
            sessions: [String(params.id)],
          })
        ),
        http.get("*/api/instances/:id/questions", () =>
          HttpResponse.json({ questions: [] })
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
          const task = Object.entries(TASKS).find(
            ([id]) => id === params.task
          )?.[1];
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

/** What landed and what waits on you, in the session's words. */
export const Note = {};

/** A longer note than the card's room: it scrolls inside. */
export const Long = { args: { note: LONG } };

/** The session wrote no note: no card. */
export const NoNote = { args: { note: null } };

/** The agent's question stands open under the note. */
export const QuestionOpen = { args: { asked: true, unfolded: true } };

/** Folded to its bar on the pill, as a message sent under it leaves it. */
export const Folded = { args: { folded: true } };

/** The note and the agent's question both folded: one row on the pill. */
export const FoldedBesideAQuestion = { args: { asked: true, folded: true } };

/** The note folded, the agent's question up over it. */
export const FoldedUnderAQuestion = {
  args: { asked: true, folded: true, unfolded: true },
};

/** The offer to make the session a project, behind the note. */
export const Offer = { args: { offered: true } };

/** The offer alone: no note, no question. */
export const OfferAlone = { args: { note: null, offered: true } };

/** The question in front, the note and the offer behind it. */
export const AllThree = {
  args: { asked: true, offered: true, unfolded: true },
};
