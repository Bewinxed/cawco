/**
 * The file card's mock store (FileViewer.stories.ts): a deal team's project
 * folder, its files' bytes answered from the fixtures beside this (a
 * services agreement with a reviewer's tracked changes and comment, an
 * operating model whose results are formulas, an investment committee deck
 * with a hidden backup slide and speaker notes, and its lines as Paper reads
 * them), a script, and a file of a
 * kind nothing draws; each file's copies as its folder's git would list
 * them; and the two copies kept of the deck.
 */

import { WORKBOOK_VALUES_HEADER } from "@cawco/core/file-kinds";
import type { OfficeEdit, OfficeSlideLine } from "@cawco/core/file-viewer";
import { DAY_MS, HOUR_MS, MINUTE_MS } from "@cawco/core/time";
import { officeEditWords } from "@cawco/core/words/file-viewer";
import type { HubFile } from "#lib/platform/hub-file.js";
import type { FileCopies, FileCopyRow } from "./file-viewer";
import deckUrl from "./fixtures/ic-deck.pptx?url";
import sheetUrl from "./fixtures/operating-model.xlsx?url";
import documentUrl from "./fixtures/services-agreement.docx?url";

/** The files the story opens, by what they are. */
export type FixtureFile = "document" | "sheet" | "deck" | "code" | "unknown";

/** A sentence's closing stop. */
const FINAL_STOP = /\.$/u;

/** A refusal as the card says it (hub-read.ts `refusalClause`): the hub's sentence, its status after it. */
const said = (detail: string, status: number) =>
  `${detail.replace(FINAL_STOP, "")} (${status}).`;

/**
 * What the hub says refusing an edit to each Office file (hub
 * office-edit.ts `refusalOf`), as the card shows it: the workbook's
 * protected sheet locks the cell, the reviewer's change was already
 * settled, and the slide's line changed since the deck was opened.
 */
export const EDIT_REFUSALS: Partial<Record<FixtureFile, string>> = {
  sheet: said(
    officeEditWords.refused(
      "cell B2 on sheet “Summary” is locked and the sheet is protected"
    ),
    422
  ),
  document: said(officeEditWords.noRevision, 404),
  deck: said(officeEditWords.stale, 409),
};

const CODE = `import { readModel } from "./model";

/** The returns each case gives at its exit multiple. */
export function returns(cases: { name: string; exit: number }[]) {
  const model = readModel("operating-model.xlsx");
  return cases.map((one) => ({
    name: one.name,
    moic: (model.ebitda2026 * one.exit) / model.equity,
  }));
}
`;

const now = Date.now();
const at = (ago: number) => new Date(now - ago).toISOString();

/** Each file: its path in the folder, where its bytes are, its words when it is text, and its copies. */
export const FILES: Record<
  FixtureFile,
  { path: string; url?: string; text?: string | null; copies: FileCopyRow[] }
> = {
  document: {
    path: "deal/northwind/services-agreement.docx",
    url: documentUrl,
    copies: [
      {
        sha: "8f3c2a91d4e07b6655f1a2c3d4e5f60718293a4b",
        at: at(12 * MINUTE_MS),
        by: "Contract review",
        subject: "Redline the term and the service credits",
      },
      {
        sha: "41b7e0c2a9f8d36e5b4c1a0f9e8d7c6b5a493827",
        at: at(26 * HOUR_MS),
        by: "you",
        subject: "Add Northwind's draft 2",
      },
    ],
  },
  sheet: {
    path: "deal/northwind/operating-model.xlsx",
    url: sheetUrl,
    copies: [
      {
        sha: "c90d1e2f3a4b5c6d7e8f90a1b2c3d4e5f6a7b8c9",
        at: at(40 * MINUTE_MS),
        by: "Model update",
        subject: "Roll FY2026 forward from the September actuals",
      },
      {
        sha: "0a1b2c3d4e5f60718293a4b5c6d7e8f9a0b1c2d3",
        at: at(3 * DAY_MS),
        by: "Dana Reyes",
        subject: "Add the returns sheet",
      },
      {
        sha: "fedcba9876543210fedcba9876543210fedcba98",
        at: at(9 * DAY_MS),
        by: "you",
        subject: "Add the operating model",
      },
    ],
  },
  deck: {
    path: "deal/northwind/ic-deck.pptx",
    url: deckUrl,
    copies: [
      {
        sha: "5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f",
        at: at(2 * HOUR_MS),
        by: "Deck pass",
        subject: "Keep both copies of ic-deck.pptx",
      },
      {
        sha: "9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2f1a0b",
        at: at(5 * HOUR_MS),
        by: "you",
        subject: "Tighten the returns slide",
      },
    ],
  },
  code: {
    path: "deal/northwind/scripts/returns.ts",
    text: CODE,
    copies: [
      {
        sha: "1122334455667788990011223344556677889900",
        at: at(4 * HOUR_MS),
        by: "Model update",
        subject: "Read the returns from the model",
      },
    ],
  },
  unknown: {
    path: "deal/northwind/site-survey.dwg",
    text: null,
    copies: [
      {
        sha: "aabbccddeeff00112233445566778899aabbccdd",
        at: at(6 * DAY_MS),
        by: "you",
        subject: "Add the depot survey",
      },
    ],
  },
};

/** The commit an edit of file `name` lands as, worded as the hub words it (office-edit.ts), its comment by the person. */
export const editSubject = (edit: OfficeEdit, name: string): string => {
  switch (edit.kind) {
    case "excel-cell":
      return officeEditWords.cellSubject(edit.sheet, edit.cell, name);
    case "docx-comment":
      return officeEditWords.commentSubject("Sam Okafor", name);
    case "docx-revision":
      return officeEditWords.revisionSubject(
        edit.action,
        edit.revision.author ?? officeEditWords.someone,
        edit.revision.type,
        name
      );
    case "pptx-text":
      return officeEditWords.slideSubject(edit.slide + 1, name);
    default:
      return edit satisfies never;
  }
};

/** A file's bytes as the hub's `/folder/raw` answers them, a workbook's said to be `stored` or calculated. */
export const fixtureSource = (file: FixtureFile, stored = false): HubFile => {
  const { url, path } = FILES[file];
  const href =
    url ?? `data:application/octet-stream,${encodeURIComponent(path)}`;
  return {
    href,
    ask: async () => {
      const fetched = await fetch(href);
      const data = await fetched.blob();
      const response = new Response(data, {
        headers: {
          "content-type": "application/octet-stream",
          ...(file === "sheet"
            ? { [WORKBOOK_VALUES_HEADER]: stored ? "stored" : "calculated" }
            : {}),
        },
      });
      return { data, error: null, response, status: 200 };
    },
  };
};

/** A file's words, as `/folder/file` answers them: null for one that is not text. */
export const fixtureText = (file: FixtureFile) => async () =>
  FILES[file].text ?? null;

/** A file's copies, as `/folder/history` answers them. */
export const fixtureCopies = (file: FixtureFile): FileCopies => ({
  state: "read",
  copies: FILES[file].copies,
});

/** The deck's other copy, kept beside it when two sides changed it. */
export const KEPT_COPY = {
  copy: "deal/northwind/ic-deck (copy by Dana Reyes).pptx",
  by: "Dana Reyes",
};

/** The deck's editable lines, as the hub's `/folder/office-text` answers them: Paper's reading of the fixture deck. */
export const DECK_LINES: OfficeSlideLine[][] = [
  [
    { shape: 2, name: "Title", paragraph: 0, text: "Northwind Logistics" },
    {
      shape: 3,
      name: "Sub",
      paragraph: 0,
      text: "Investment committee, 2 December 2026",
    },
  ],
  [
    { shape: 2, name: "Title", paragraph: 0, text: "Why now" },
    {
      shape: 3,
      name: "Body",
      paragraph: 0,
      text: "Revenue up 13.5% to £468m with margin at 18.7%",
    },
    {
      shape: 3,
      name: "Body",
      paragraph: 1,
      text: "Two depot leases end in 2027, freeing £22m",
    },
    {
      shape: 3,
      name: "Body",
      paragraph: 2,
      text: "Founder wants a partner before the 2027 tender",
    },
  ],
  [
    { shape: 2, name: "Title", paragraph: 0, text: "Backup: depot map" },
    {
      shape: 3,
      name: "Body",
      paragraph: 0,
      text: "Kept for questions; not presented.",
    },
  ],
  [
    { shape: 2, name: "Title", paragraph: 0, text: "Returns" },
    {
      shape: 3,
      name: "Legend",
      paragraph: 0,
      text: "Downside 1.6×   Base 2.3×   Upside 3.0×",
    },
  ],
];
