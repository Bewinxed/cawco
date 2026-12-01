/**
 * Configure's empties, each the Configure screen as an object: its rail of
 * sections down its left, the section the empty is in raised in it, and
 * that section's page in the state its words say. A phone lies beside it
 * where the empty is about one.
 */
import type { Plan } from "../../../../../vendor/anatomy/iso-kit.mjs";
import {
  boxCorners,
  insetPlan,
  slabOf,
} from "../../../../../vendor/anatomy/iso-kit.mjs";
import { type Face, type Glyph, lyingFace, type Rect, within } from "./parts";
import { onSheet, type Parts } from "./stage";

/** The sections down the rail, in Configure's order. */
const RAIL: Glyph[] = [
  "person",
  "key",
  "hook",
  "shield",
  "plug",
  "bolt",
  "layers",
  "doc",
  "phone",
  "terminal",
];
const RAIL_W = 22;

/** A button's look in a section's head. */
interface Act {
  label: number;
  lit: boolean;
  mark: Glyph;
}

/**
 * Configure, `section` chosen in its rail, its page's head with its glyph,
 * its title and its button (`act`); `draw` writes the page under the head.
 */
function section(
  label: string,
  mark: Glyph,
  draw: (k: Parts, page: Face) => string[],
  { act, round }: { act?: Act; round?: Parameters<typeof onSheet>[2] } = {}
) {
  return onSheet(
    label,
    (k, face) => {
      const out = [
        k.stroke(
          face,
          [
            [RAIL_W, 3],
            [RAIL_W, face.h - 3],
          ],
          "faint"
        ),
      ];
      const step = (face.h - 8) / RAIL.length;
      RAIL.forEach((glyph, index) => {
        const v = 4 + index * step;
        const chosen = glyph === mark;
        const lift = chosen ? 0.5 : 0;
        if (chosen) {
          out.push(
            k.raised(
              face,
              { u: 2, v: v - 0.4, w: RAIL_W - 4, h: step - 0.4 },
              lift,
              { radius: 1 }
            )
          );
        }
        out.push(
          k.glyph(
            face,
            glyph,
            5,
            v + step / 2 - 0.4,
            2.2,
            chosen ? "hi" : "lo",
            lift
          ),
          k.words(
            face,
            8,
            v + step / 2 - 0.4,
            9,
            chosen ? "mid" : "faint",
            lift
          )
        );
      });
      const page = within(face, {
        u: RAIL_W,
        v: 0,
        w: face.w - RAIL_W,
        h: face.h,
      });
      out.push(
        k.glyph(page, mark, 5.5, 5.5, 3.2, "mid"),
        k.words(page, 9, 4.7, 18, "mid"),
        k.words(page, 9, 6.5, 11, "lo")
      );
      if (act) {
        out.push(
          k.button(page, { u: page.w - 19, v: 3.2, w: 16, h: 4.6 }, act)
        );
      }
      return [...out, ...draw(k, page)];
    },
    round
  );
}

/** The page's list, an empty tray from under its head, `h` deep (to the page's foot when none). */
const emptyList = (k: Parts, page: Face, h = page.h - 14) =>
  k.tray(page, { u: 3, v: 11, w: page.w - 6, h });

/** Rows lying in a page, from `v`: what a list holds, or the starters it offers. */
function rows(k: Parts, page: Face, v: number, marks: Glyph[]) {
  return marks
    .map(
      (mark, index) =>
        k.row(page, 3, v + index * 5.4, page.w - 6, {
          mark,
          name: 0.45,
          meta: 0.7,
        }) + k.divider(page, 3, v + index * 5.4 + 5, page.w - 6)
    )
    .join("");
}

/** An empty section's buttons: Add, Ask, and the like, each the lit act. */
const ADD: Act = { mark: "plus", label: 7, lit: true };
const ASK: Act = { mark: "chat", label: 7, lit: true };

/** Nothing runs yet: the hooks page, its list empty, the starter hooks under it. */
export const hooks = () =>
  section(
    "Configure, with Hooks chosen in its rail: the hooks list is an empty tray, and under it lie the starter hooks the page offers. Its Add button is lit.",
    "hook",
    (k, page) => [
      emptyList(k, page, 14),
      rows(k, page, 29, ["hook", "hook", "hook", "hook"]),
    ],
    { act: ADD }
  );

/** Nothing is watching yet: the rules page, its list empty, the starter rules under it. */
export const rules = () =>
  section(
    "Configure, with Rules chosen in its rail: the rules list is an empty tray, and under it lie the starter rules the page offers. Its Add button is lit.",
    "shield",
    (k, page) => [
      emptyList(k, page, 14),
      rows(k, page, 29, ["shield", "shield", "shield", "shield"]),
    ],
    { act: ADD }
  );

/** No rule is waiting: the rules page filtered to those waiting, the filter lit, the list under it empty. */
export const rulesNoneWaiting = () =>
  section(
    "Configure's Rules page with its Waiting filter on, the filter lit, and the list under it empty: rules exist, and none is waiting on an answer.",
    "shield",
    (k, page) => [emptyList(k, page)],
    { act: { mark: "filter", label: 7, lit: true } }
  );

/** No MCP servers yet: the servers list empty, the ask for one the act. */
export const mcp = () =>
  section(
    "Configure, with MCP servers chosen in its rail: the servers list is an empty tray, no server connected. The button that asks a session to add one is lit.",
    "plug",
    (k, page) => [emptyList(k, page)],
    { act: ASK }
  );

/** No delegate types yet: the types list empty, the ask for one the act. */
export const delegateTypes = () =>
  section(
    "Configure, with Delegate types chosen in its rail: the types list is an empty tray, none defined. The button that asks a session to write one is lit.",
    "layers",
    (k, page) => [emptyList(k, page)],
    { act: ASK }
  );

/** No subagents yet: the fleet's list empty, the ones a machine already has listed under it to adopt. */
export const subagents = () =>
  section(
    "Configure, with Subagents chosen in its rail: the fleet's subagents list is an empty tray, and under it the ones a machine already has, ready to adopt. The Write button is lit.",
    "person",
    (k, page) => [
      emptyList(k, page, 18),
      k.words(page, 3, 33, 14, "lo"),
      rows(k, page, 35, ["person", "person"]),
    ],
    { act: ADD }
  );

/** No accounts yet: each provider's group an empty tray with its usage meter at nothing, Add the act. */
export const accounts = () =>
  section(
    "Configure, with Accounts chosen in its rail: each provider's group an empty tray with its usage meter standing at nothing, no account signed in. The Add button is lit.",
    "key",
    (k, page) => {
      const half = (page.w - 9) / 2;
      return [3, 6 + half].map(
        (u, index) =>
          k.L(k.circle(page, u + 2, 14, 1.4), "mid") +
          k.words(page, u + 5, 14, index === 0 ? 10 : 8, "lo") +
          k.tray(page, { u, v: 17, w: half, h: page.h - 20 }) +
          k.L(
            k.rect(page, { u: u + 3, v: page.h - 8, w: half - 6, h: 1.6 }, 0.8),
            "faint"
          )
      );
    },
    { act: ADD }
  );

/** No match: the memory page, its filter holding the words, its list of documents empty under it. */
export const memoryNoMatch = () =>
  section(
    "Configure's Memory page with words typed in its filter and the caret after them, and its list of documents empty under it: no document matches.",
    "doc",
    (k, page) => [
      k.field(
        page,
        { u: 3, v: 10.5, w: page.w - 6, h: 5 },
        { mark: "search", typed: 12, caret: true }
      ),
      k.tray(page, { u: 3, v: 18.5, w: page.w - 6, h: page.h - 21.5 }),
    ]
  );

/** The item an editor's address names, gone: its list with a gap where its row was, the gap lit. */
export const configMissing = () =>
  section(
    "A Configure list with a gap among its rows where the item the address names stood: it is gone. The gap is lit.",
    "bolt",
    (k, page) => {
      const gap: Rect = { u: 3, v: 22, w: page.w - 6, h: 4.6 };
      return [
        rows(k, page, 11, ["bolt", "bolt"]),
        `<path class="iso-line fig-lit-line" d="${k.rect(page, gap, 1)}"/>`,
        rows(k, page, 28, ["bolt", "bolt", "bolt"]),
      ];
    }
  );

/** The phone that lies beside the Phone page, face up, its screen dark: the app not yet paired. */
const PHONE: Plan = { x: 16, y: 56, w: 34, d: 17, r: 3.5 };

/** No phones yet: the phone page empty, a phone lying beside it with its screen dark, Open Devices the act. */
export const phones = () =>
  section(
    "Configure's Phone page with its list of phones empty, and beside it a phone lying face up, its screen dark: no phone has registered. The button that opens Devices is lit.",
    "phone",
    (k, page) => [emptyList(k, page)],
    {
      act: { mark: "phone", label: 7, lit: true },
      round: {
        points: boxCorners(PHONE, 0, 2),
        round: (k) => {
          const screen = lyingFace(insetPlan(PHONE, 1.2), 1.6);
          return {
            front:
              k.halo(insetPlan(PHONE, 1), 0, 1.6) +
              k.S(slabOf(PHONE, 0, 1.6, k.P, 8, 0.6), { tone: "mid" }) +
              k.glass(screen, { u: 0, v: 0, w: screen.w, h: screen.h }, 2.4) +
              k.L(
                k.rect(
                  screen,
                  { u: screen.w / 2 - 3, v: 1, w: 6, h: 1.4 },
                  0.7
                ),
                "lo"
              ),
          };
        },
      },
    }
  );

/** Nothing to install: the CLI tools page, its catalog four empty trays, Open Updates the act. */
export const tools = () =>
  section(
    "Configure's CLI tools page: its catalog of tools, four empty trays, nothing this hub's build offers to install. The button that opens Updates is lit.",
    "terminal",
    (k, page) => {
      const half = (page.w - 9) / 2;
      const tall = (page.h - 14) / 2 - 1.5;
      return [3, 6 + half].flatMap((u) =>
        [11, 11 + tall + 3].map((v) => k.tray(page, { u, v, w: half, h: tall }))
      );
    },
    { act: { mark: "bolt", label: 7, lit: true } }
  );
