/**
 * Project Kestrel's folder as the hub answers it, for its states files: the
 * page's own `fetch` answers the folder's routes for Kestrel alone, at the
 * paths the hub's client asks them, as a hub on a tailnet would after a
 * beat, and hands every other request on as it was. The rail's files, Home
 * and the file card beside it read it through the hub's client as the app
 * does:
 *
 * - its listing, a file's text (the IC memo's; any other is no text) and a
 *   file added;
 * - a file's bytes (`/folder/raw`): its workbooks, the redline and the
 *   market pages are the file card's Office fixtures (files/viewer/
 *   fixtures), a workbook said to be calculated; its PDFs a page each;
 * - a file's copies (`/folder/history`), a copy brought back
 *   (`/folder/restore`), a deck's lines (`/folder/office-text`) and an
 *   Office edit (`/folder/office-edit`), each landing as the newest copy,
 *   by you;
 * - a workstream's task read whole (`/tasks/:id`) and its history, which
 *   the task card beside Home reads (TaskPane).
 */

import { fileKind, WORKBOOK_VALUES_HEADER } from "@cawco/core/file-kinds";
import type { OfficeEdit } from "@cawco/core/file-viewer";
import { DAY_MS, HOUR_MS, MINUTE_MS } from "@cawco/core/time";
import { hub } from "#lib/platform/hub.js";
import {
  DECK_LINES,
  editSubject,
} from "../../files/viewer/file-viewer-fixture";
import deckUrl from "../../files/viewer/fixtures/ic-deck.pptx?url";
import sheetUrl from "../../files/viewer/fixtures/operating-model.xlsx?url";
import documentUrl from "../../files/viewer/fixtures/services-agreement.docx?url";
import {
  KESTREL_FOLDER,
  KESTREL_ID,
  kestrelTasks,
  kestrelTaskView,
  MEMO,
  MEMO_TEXT,
} from "./kestrel.fixtures";
import type { FolderEntry } from "./project-folder.svelte";

/** How long the stand-in takes to answer, as a hub on a tailnet does. */
const ANSWER_MS = 600;

const { folder, tasks } = hub.api.projects({ id: KESTREL_ID });
const LIST = folder["~path"];
const FILE = folder.file["~path"];
const RAW = folder.raw["~path"];
const HISTORY = folder.history["~path"];
const RESTORE = folder.restore["~path"];
const TEXT = folder["office-text"]["~path"];
const EDIT = folder["office-edit"]["~path"];
const TASKS = `${tasks["~path"]}/`;

/** The Office fixture each kind of Office file is drawn from. */
const OFFICE_BYTES: Partial<Record<ReturnType<typeof fileKind>, string>> = {
  sheet: sheetUrl,
  document: documentUrl,
  deck: deckUrl,
};

/** A folder commit as `/folder/history` lists it. */
interface Change {
  author: string;
  date: string;
  message: string;
  sha: string;
}

const now = Date.now();
let made = 0;
/** A commit's id, new each time, as git's would be. */
const nextSha = () => {
  made += 1;
  return `${made.toString(16).padStart(8, "0")}c0ffee`.padEnd(40, "0");
};
const change = (ago: number, author: string, message: string): Change => ({
  sha: nextSha(),
  date: new Date(now - ago).toISOString(),
  author,
  message,
});

/** Each file's copies as the folder's git would list them, newest first, by the workstream that made each. */
const COPIES: Record<string, Change[]> = {
  "01 Model/Kestrel LBO.xlsx": [
    change(
      40 * MINUTE_MS,
      "LBO & IC memo",
      "Run the base case at 11.0x FY25 adjusted EBITDA"
    ),
    change(
      5 * HOUR_MS,
      "LBO & IC memo",
      "Add the downside and upside exit cases"
    ),
    change(2 * DAY_MS, "you", "Add the LBO from the bid model"),
  ],
  "01 Model/QoE tie-out.xlsx": [
    change(2 * HOUR_MS, "QoE tie-out", "Tie the Q4 add-backs to the QoE draft"),
    change(DAY_MS, "QoE tie-out", "Start the tie-out from the QoE draft"),
  ],
  "02 IC materials/Trask-MSA-redline.docx": [
    change(
      3 * HOUR_MS,
      "Trask MSA redline",
      "Redline the liability cap and the termination notice"
    ),
  ],
  "02 IC materials/Market pages.pptx": [
    change(
      50 * MINUTE_MS,
      "Market pages",
      "Set slide 2's horizon to 2028 and source every exhibit"
    ),
    change(
      6 * HOUR_MS,
      "Deck refresh from the Q2 board pack",
      "Rebuild the four market slides in the house deck"
    ),
  ],
  "02 IC materials/Market pages (your copy).pptx": [
    change(70 * MINUTE_MS, "you", "Keep your copy of Market pages.pptx"),
  ],
};

/** What the stand-in holds: the folder as listed (a file added since included), and each file's copies. */
const held: { entries: FolderEntry[]; copies: Record<string, Change[]> } = {
  entries: [...KESTREL_FOLDER],
  copies: COPIES,
};

const copiesOf = (path: string): Change[] =>
  held.copies[path] ?? [change(3 * DAY_MS, "you", `Add ${path}`)];

/** A copy landed on file `path` as the newest, by you. */
function land(path: string, message: string): Response {
  const sha = nextSha();
  held.copies[path] = [
    { sha, date: new Date().toISOString(), author: "you", message },
    ...copiesOf(path),
  ];
  return Response.json({ changed: true, path, sha });
}

/** A one-page PDF of `lines`, the first its title, in a face every PDF reader holds. */
function pdfOf(lines: string[]): string {
  const escaped = (line: string) => line.replace(/[()\\]/gu, "\\$&");
  const stream = lines
    .map(
      (line, at) =>
        `BT /F1 ${at === 0 ? 22 : 12} Tf 72 ${700 - at * 30} Td (${escaped(line)}) Tj ET`
    )
    .join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
  ];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (const [at, body] of objects.entries()) {
    offsets.push(out.length);
    out += `${at + 1} 0 obj\n${body}\nendobj\n`;
  }
  const xref = out.length;
  const rows = offsets
    .map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`)
    .join("");
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${rows}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return out;
}

/** The PDFs' pages: the seller's book, the market study and the QoE draft. */
const PDF_PAGES: Record<string, string[]> = {
  "CIM.pdf": [
    "Alder Drive Systems",
    "Confidential information memorandum",
    "Prepared for Project Kestrel bidders, November 2026",
    "FY25 revenue $612.4M; adjusted EBITDA $104.0M",
  ],
  "Market study.pdf": [
    "Motion control market study",
    "Industrial drives and controls, 2024 to 2030",
    "Serviceable market $10.4bn in 2028 and $15.2bn in 2030",
  ],
  "QoE draft.pdf": [
    "Quality of earnings, draft",
    "Alder Drive Systems, FY23 to FY25",
    "Adjusted EBITDA $104.0M after $6.1M of add-backs",
  ],
};

const refused = (status: number, code: string, detail: string) =>
  Response.json(
    { type: "about:blank", title: code, status, code, detail },
    { status, headers: { "content-type": "application/problem+json" } }
  );

/** A write's body as JSON; null when it holds none. */
function bodyOf(init?: RequestInit): Record<string, unknown> | null {
  if (typeof init?.body !== "string") {
    return null;
  }
  const read: unknown = JSON.parse(init.body);
  return read && typeof read === "object"
    ? (read as Record<string, unknown>)
    : null;
}

/** The path a write names, read off its body. */
function writtenPath(init?: RequestInit): string | null {
  const path = bodyOf(init)?.path;
  return typeof path === "string" && path ? path : null;
}

/** A file's bytes, as `/folder/raw` serves them. */
async function rawOf(path: string, passOn: typeof fetch): Promise<Response> {
  const kind = fileKind(path);
  const office = OFFICE_BYTES[kind];
  const pdf = PDF_PAGES[path];
  if (office) {
    const bytes = await (await passOn(office)).blob();
    return new Response(bytes, {
      headers: {
        "content-type": "application/octet-stream",
        ...(kind === "sheet" ? { [WORKBOOK_VALUES_HEADER]: "calculated" } : {}),
      },
    });
  }
  if (pdf) {
    return new Response(pdfOf(pdf), {
      headers: { "content-type": "application/pdf" },
    });
  }
  return path === MEMO
    ? new Response(MEMO_TEXT, { headers: { "content-type": "text/markdown" } })
    : refused(
        404,
        "folder-file-missing",
        `${path} isn’t in the project folder.`
      );
}

/** A file's words, or a write to the folder (`/folder/file`). */
function fileOf(url: URL, init?: RequestInit): Response {
  if (init?.method === "PUT") {
    const path = writtenPath(init);
    if (!path) {
      return refused(422, "folder-write-unread", "The write named no file.");
    }
    held.entries = [
      ...held.entries.filter((entry) => entry.path !== path),
      { kind: "file", path, size: 192_512 },
    ];
    return land(path, `Add ${path}`);
  }
  const path = url.searchParams.get("path") ?? "";
  return path === MEMO
    ? Response.json({
        content: MEMO_TEXT,
        path,
        sha256: "0".repeat(64),
        size: MEMO_TEXT.length,
      })
    : refused(
        415,
        "folder-file-binary",
        `${path} is a binary file, so it cannot be read as text.`
      );
}

/** The stand-in's answer at `url`; null for what is no route of Kestrel's folder. */
function answerOf(
  url: URL,
  init: RequestInit | undefined,
  passOn: typeof fetch
): (() => Promise<Response> | Response) | null {
  const path = url.searchParams.get("path") ?? "";
  switch (url.pathname) {
    case LIST:
      return () =>
        Response.json({ entries: held.entries, path: "", truncated: false });
    case FILE:
      return () => fileOf(url, init);
    case RAW:
      return () => rawOf(path, passOn);
    case HISTORY:
      return () =>
        Response.json({ commits: copiesOf(path), more: false, path });
    case TEXT:
      return () => Response.json({ path, slides: DECK_LINES });
    case RESTORE:
      return () => {
        const at = writtenPath(init) ?? "";
        const sha = String(bodyOf(init)?.sha ?? "");
        return land(at, `Bring back ${at} as it was in ${sha.slice(0, 8)}`);
      };
    case EDIT:
      return () => {
        const at = writtenPath(init) ?? "";
        const edit = bodyOf(init)?.edit as OfficeEdit;
        return land(at, editSubject(edit, at.split("/").at(-1) ?? at));
      };
    default:
      return url.pathname.startsWith(TASKS) ? taskOf(url) : null;
  }
}

/** A workstream's task read whole, or its history (`/tasks/:id`, `/tasks/:id/history`); null for any other task route. */
function taskOf(url: URL): (() => Response) | null {
  const [id, part, ...rest] = url.pathname.slice(TASKS.length).split("/");
  const summary = kestrelTasks(now).find((one) => one.id === id);
  if (!summary || rest.length > 0) {
    return null;
  }
  if (part === undefined) {
    return () => Response.json(kestrelTaskView(summary));
  }
  return part === "history" ? () => Response.json({ events: [] }) : null;
}

let stood = false;

/** The page's `fetch` answers Kestrel's folder from here on; once per page. */
export function standKestrelHub(): void {
  if (stood) {
    return;
  }
  stood = true;
  const passOn = globalThis.fetch;
  globalThis.fetch = Object.assign(
    (input: RequestInfo | URL, init?: RequestInit) => {
      const href = input instanceof Request ? input.url : String(input);
      const answer = answerOf(new URL(href, location.href), init, passOn);
      return answer
        ? new Promise<Response>((done) =>
            setTimeout(() => done(answer()), ANSWER_MS)
          )
        : passOn(input, init);
    },
    { preconnect: passOn.preconnect }
  );
}
