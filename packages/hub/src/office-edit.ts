/**
 * An Office edit the dashboard's file card asks for (core file-viewer.ts
 * `OfficeEdit`), made the one way an Office file in CawCo is ever changed:
 * by Paper's preserve-mode packages (`paper-xlsx`, `paper-docx`,
 * `paper-pptx`), in CawCo's Office tools (`cawco office python`, agent
 * office/tools.ts), which keep every part of the file they do not
 * understand and refuse an edit they cannot make safely. Nothing here reads
 * or writes the file's XML itself. The commit is the project folder's
 * (project-folder.ts `editOfficeFile`, `POST /folder/office-edit`).
 *
 * - **On a copy.** The file's bytes are written to a scratch folder in the
 *   data dir, which no workspace reads, and the edit saved beside them
 *   (`patch_save` for Word and PowerPoint, `save(receipt=True)` for Excel);
 *   the folder's file is touched only by the commit that follows.
 * - **What the person typed reaches Python as data.** The script is this
 *   module's own constant; the edit goes in on stdin as JSON, so nothing a
 *   person types is ever read as code.
 * - **A workbook is calculated after.** `cawco office calculate` works its
 *   formulas out again on the edited copy, behind its write gate (agent
 *   office/package-gate.ts), so the values the file stores match its
 *   inputs; where the gate keeps the copy as saved, or the engine cannot
 *   read it, the edit stands with its results as stored (`values:
 *   "stored"`), as Excel would show them until it recalculates.
 * - **A refusal is the person's to read.** Paper's refusal, a target that is
 *   not there, or a file changed since the card read it answers a problem
 *   whose words say which, and the file is as it was.
 */
import { mkdtemp, rm } from "node:fs/promises";
import { basename, join } from "node:path";
import { cawcoCommand } from "@cawco/core/cawco-command";
import {
  OFFICE_CELL,
  OFFICE_EDIT_EXTENSIONS,
  OFFICE_REVISION_TYPES,
  type OfficeEdit,
  type OfficeSlideLine,
} from "@cawco/core/file-viewer";
import { makeFolder } from "@cawco/core/folders";
import { cawcoDataDir } from "@cawco/core/paths/roots";
import { runCaptured } from "@cawco/core/run-captured";
import { hostEnvironment } from "@cawco/core/session-env";
import { writeStateFile } from "@cawco/core/state-file";
import { officeEditWords as words } from "@cawco/core/words/file-viewer";
import { Duration, Effect, Option, Schema } from "effect";
import { t } from "elysia";

// @limit measured: paper-xlsx compared the 2.8 MB excel-large workbook's parts in seconds in the D12 checks (project folder assets/4bf0781e/calc-checks/report.md), and the 300,000-formula workbook calculated in 5.2 s; five minutes is far past either
const EDIT_TIMEOUT = Duration.minutes(5);

/** The last column a sheet has (XFD) and its last row. */
const LAST_COLUMN = 16_384;
const LAST_ROW = 1_048_576;
/** Letters in the alphabet a column is counted in. */
const LETTERS = 26;
const LETTER_A = 64;
const COLUMN_LETTERS = /^[A-Z]+/u;
/** The prefix `cawco office python` puts before why it could not run. */
const PYTHON_REFUSED = /^cawco office python: /u;

/** An edit as the route takes it: {@link OfficeEdit}, each target checked as far as its shape says. */
export const OFFICE_EDIT = t.Union([
  t.Object({
    kind: t.Literal("excel-cell"),
    sheet: t.String({ minLength: 1, maxLength: 31 }),
    cell: t.String({ pattern: OFFICE_CELL.source }),
    // Excel's most characters in one cell.
    value: t.String({ maxLength: 32_767 }),
  }),
  t.Object({
    kind: t.Literal("docx-comment"),
    action: t.Literal("resolve"),
    comment: t.String({ pattern: "^[0-9]{1,10}$" }),
  }),
  t.Object({
    kind: t.Literal("docx-revision"),
    action: t.UnionEnum(["accept", "reject"]),
    revision: t.Object({
      type: t.UnionEnum(OFFICE_REVISION_TYPES),
      author: t.Optional(t.String()),
      text: t.String({ minLength: 1 }),
      nth: t.Integer({ minimum: 1 }),
      of: t.Integer({ minimum: 1 }),
    }),
  }),
  t.Object({
    kind: t.Literal("pptx-text"),
    slide: t.Integer({ minimum: 0 }),
    shape: t.Integer({ minimum: 1 }),
    paragraph: t.Integer({ minimum: 0 }),
    was: t.String(),
    text: t.String(),
  }),
]);

/** Why an edit was not made: its status, a code, and the words the person reads. */
export class OfficeEditRefused extends Schema.TaggedError<OfficeEditRefused>()(
  "OfficeEditRefused",
  {
    status: Schema.Literals([400, 404, 409, 422, 503]),
    code: Schema.String,
    detail: Schema.String,
  }
) {}

/** The edit made: the edited copy's bytes and, for a workbook, whether its results were worked out again. */
export interface OfficeEditMade {
  readonly bytes: Uint8Array;
  readonly subject: string;
  readonly values?: "calculated" | "stored";
}

/** A column's number from its letters: A is 1, XFD 16,384. */
const columnNumber = (letters: string): number =>
  [...letters].reduce(
    (sum, letter) => sum * LETTERS + letter.charCodeAt(0) - LETTER_A,
    0
  );

/** Refuses a file of another kind than an edit of `kind` is made in (a cell edit in a deck). */
export const officeFileUnfit = (
  rel: string,
  kind: OfficeEdit["kind"]
): OfficeEditRefused | undefined => {
  const kinds = OFFICE_EDIT_EXTENSIONS[kind];
  const dot = rel.lastIndexOf(".");
  const extension = dot >= 0 ? rel.slice(dot + 1).toLowerCase() : "";
  return kinds.includes(extension)
    ? undefined
    : new OfficeEditRefused({
        status: 400,
        code: "office-edit-wrong-file",
        detail: words.notOffice(
          rel,
          kinds.map((one) => `.${one}`).join(" or ")
        ),
      });
};

/**
 * Refuses `edit` before anything runs: a file of another kind than the
 * edit's ({@link officeFileUnfit}), or a cell past a sheet's last.
 */
export const officeEditUnfit = (
  rel: string,
  edit: OfficeEdit
): OfficeEditRefused | undefined => {
  const wrongFile = officeFileUnfit(rel, edit.kind);
  if (wrongFile) {
    return wrongFile;
  }
  if (edit.kind === "excel-cell") {
    const letters = COLUMN_LETTERS.exec(edit.cell)?.[0] ?? "";
    const row = Number(edit.cell.slice(letters.length));
    if (columnNumber(letters) > LAST_COLUMN || row > LAST_ROW) {
      return new OfficeEditRefused({
        status: 400,
        code: "office-edit-past-sheet",
        detail: words.pastLastCell(edit.cell),
      });
    }
  }
};

/** What the edit's script answers on stdout. */
const ScriptAnswer = Schema.Union([
  Schema.Struct({
    ok: Schema.Literal(true),
    author: Schema.optionalKey(Schema.String),
    unchanged: Schema.optionalKey(Schema.Boolean),
    slides: Schema.optionalKey(
      Schema.Array(
        Schema.Array(
          Schema.Struct({
            shape: Schema.Number,
            name: Schema.String,
            paragraph: Schema.Number,
            text: Schema.String,
          })
        )
      )
    ),
  }),
  Schema.Struct({
    ok: Schema.Literal(false),
    why: Schema.Literals([
      "no-sheet",
      "merged",
      "bad-formula",
      "no-comment",
      "no-revision",
      "stale",
      "no-slide",
      "no-text",
      "empty-text",
      "refused",
      "failed",
      "unready",
    ]),
    detail: Schema.String,
    refusal: Schema.String,
  }),
]);
type ScriptAnswer = typeof ScriptAnswer.Type;
const readAnswer = Schema.decodeUnknownOption(
  Schema.fromJsonString(ScriptAnswer)
);

/** The script's refusal as the route says it. */
const refusalOf = (
  answer: Extract<ScriptAnswer, { ok: false }>,
  edit: OfficeEdit | SlideTextRead
): OfficeEditRefused => {
  const refuse = (
    status: OfficeEditRefused["status"],
    code: string,
    detail: string
  ) => new OfficeEditRefused({ status, code, detail });
  switch (answer.why) {
    case "no-sheet":
      return refuse(
        404,
        "office-edit-no-sheet",
        words.noSheet(edit.kind === "excel-cell" ? edit.sheet : "")
      );
    case "merged":
      return refuse(
        422,
        "office-edit-merged",
        words.merged(edit.kind === "excel-cell" ? edit.cell : "")
      );
    case "bad-formula":
      return refuse(422, "office-edit-bad-formula", words.badFormula);
    case "no-comment":
      return refuse(404, "office-edit-no-comment", words.noComment);
    case "no-revision":
      return refuse(404, "office-edit-no-revision", words.noRevision);
    case "stale":
      return refuse(409, "office-edit-stale", words.stale);
    case "no-slide":
      return refuse(
        404,
        "office-edit-no-slide",
        words.noSlide(edit.kind === "pptx-text" ? edit.slide + 1 : 0)
      );
    case "no-text":
      return refuse(404, "office-edit-no-text", words.noText);
    case "empty-text":
      return refuse(422, "office-edit-empty-text", words.emptyText);
    case "refused":
      return refuse(
        422,
        `office-edit-refused-${answer.refusal}`,
        words.refused(answer.detail)
      );
    case "failed":
      return refuse(
        422,
        `office-edit-failed-${answer.refusal}`,
        words.failed(answer.detail)
      );
    case "unready":
      return refuse(503, "office-tools-unready", words.unready(answer.detail));
    default:
      return answer.why satisfies never;
  }
};

/** The commit's subject for `edit` of the file named `name`. */
const subjectOf = (
  edit: OfficeEdit,
  name: string,
  author: string | undefined
): string => {
  switch (edit.kind) {
    case "excel-cell":
      return words.cellSubject(edit.sheet, edit.cell, name);
    case "docx-comment":
      return words.commentSubject(author || words.someone, name);
    case "docx-revision":
      return words.revisionSubject(
        edit.action,
        edit.revision.author || words.someone,
        edit.revision.type,
        name
      );
    case "pptx-text":
      return words.slideSubject(edit.slide + 1, name);
    default:
      return edit satisfies never;
  }
};

/** `run`'s promise as an Effect, its rejection a 422 that says `what` could not be done, and why. */
const attempt = <A>(
  what: string,
  run: (signal: AbortSignal) => Promise<A>
): Effect.Effect<A, OfficeEditRefused> =>
  Effect.tryPromise({
    try: run,
    catch: (error) =>
      new OfficeEditRefused({
        status: 422,
        code: "office-edit-unrun",
        detail: words.uncalculated(
          `${what}: ${error instanceof Error ? error.message : String(error)}`
        ),
      }),
  });

/** `argv` run to its end with `input` on stdin, or stopped at {@link EDIT_TIMEOUT}. */
const runOffice = (argv: readonly string[], input?: string) =>
  attempt("cawco office could not be run", (signal) =>
    runCaptured([...cawcoCommand("office"), ...argv], {
      env: hostEnvironment(),
      signal,
      ...(input === undefined ? {} : { input }),
    })
  ).pipe(
    Effect.timeoutOrElse({
      duration: EDIT_TIMEOUT,
      orElse: () =>
        Effect.succeed({
          code: -1,
          signalCode: null,
          stdout: "",
          stderr: `cawco office ${argv[0]} did not end within ${Duration.format(EDIT_TIMEOUT)}`,
        }),
    })
  );

/** A read of a deck's lines, as the script takes it beside the edits. */
interface SlideTextRead {
  readonly kind: "pptx-lines";
}

/**
 * The script run on a scratch copy of `source`, the bytes of the file at
 * `rel`, for `job` (an edit, or a read), and `then` given its answer and
 * where its output is, before the copy is let go. Refused with the words of
 * why when Paper declines it, its target is not there, or the Office tools
 * cannot run.
 */
const onScratchCopy = <A>(
  rel: string,
  source: Uint8Array,
  job: OfficeEdit | SlideTextRead,
  then: (
    answer: Extract<ScriptAnswer, { ok: true }>,
    output: string
  ) => Effect.Effect<A, OfficeEditRefused>
) =>
  Effect.gen(function* () {
    const name = basename(rel);
    const dot = name.lastIndexOf(".");
    const extension = dot >= 0 ? name.slice(dot).toLowerCase() : "";
    const parent = join(cawcoDataDir(), "office-edits");
    const scratch = yield* attempt(
      "its scratch folder could not be made",
      async () => {
        await makeFolder(parent);
        return await mkdtemp(join(parent, "edit-"));
      }
    );
    return yield* Effect.gen(function* () {
      const input = join(scratch, `source${extension}`);
      const output = join(scratch, `edited${extension}`);
      yield* attempt("the file could not be copied to edit", () =>
        writeStateFile(input, source)
      );
      const ran = yield* runOffice(
        ["python", "-I", "-c", EDIT_SCRIPT],
        JSON.stringify({ edit: job, input, output })
      );
      const answer = Option.getOrUndefined(readAnswer(ran.stdout));
      if (!answer) {
        // The script never ran: the Office tools' own words say why.
        return yield* new OfficeEditRefused({
          status: 503,
          code: "office-tools-unready",
          detail: words.unready(
            (ran.stderr || ran.stdout).trim().replace(PYTHON_REFUSED, "")
          ),
        });
      }
      if (!answer.ok) {
        return yield* refusalOf(answer, job);
      }
      return yield* then(answer, output);
    }).pipe(
      Effect.ensuring(
        attempt("its scratch folder could not be let go", () =>
          rm(scratch, { recursive: true, force: true })
        ).pipe(Effect.ignore)
      )
    );
  });

/**
 * `edit` made to `source`, the bytes of the file at `rel`, on a scratch copy
 * ({@link onScratchCopy}): the edited bytes, the commit's subject, and for a
 * workbook whether its results were calculated.
 */
export const officeEdited = Effect.fn("officeEdited")(function* (
  rel: string,
  source: Uint8Array,
  edit: OfficeEdit
): Effect.fn.Return<OfficeEditMade, OfficeEditRefused> {
  const name = basename(rel);
  return yield* onScratchCopy(rel, source, edit, (answer, output) =>
    Effect.gen(function* () {
      if (answer.unchanged) {
        // The cell already holds what was typed: the file stays as it is.
        return { bytes: source, subject: subjectOf(edit, name, answer.author) };
      }
      const workbook = edit.kind === "excel-cell";
      const calculated = workbook
        ? (yield* runOffice(["calculate", output])).code === 0
        : false;
      const bytes = yield* attempt("the edited file could not be read", () =>
        Bun.file(output).bytes()
      );
      return {
        bytes,
        subject: subjectOf(edit, name, answer.author),
        ...(workbook
          ? {
              values: calculated
                ? ("calculated" as const)
                : ("stored" as const),
            }
          : {}),
      };
    })
  );
});

/**
 * Each slide's editable lines in the deck `source`, as Paper's
 * `inspect_text` reads them, the very reading a `pptx-text` edit finds its
 * paragraph by: each paragraph of a shape the slide holds, by the shape's
 * id and the paragraph's index, with the shape's name and its words. A
 * paragraph inside a table, a chart or another region Paper cannot read
 * (`blind`), or with no words, is left out.
 */
export const officeSlideText = Effect.fn("officeSlideText")(function* (
  rel: string,
  source: Uint8Array
): Effect.fn.Return<OfficeSlideLine[][], OfficeEditRefused> {
  return yield* onScratchCopy(rel, source, { kind: "pptx-lines" }, (answer) =>
    Effect.succeed(
      (answer.slides ?? []).map((lines) => lines.map((line) => ({ ...line })))
    )
  );
});

/**
 * The edit's Python, run by `cawco office python -I -c`: reads `{ edit,
 * input, output }` on stdin, makes the edit to `input` through Paper's
 * packages in preserve mode, saves it to `output`, and prints one JSON
 * answer (`{"ok": true}`, or `{"ok": false, "why", "detail", "refusal"}`).
 * A cell's value is read as Excel reads what is typed; a formula is
 * refused unless openpyxl's tokenizer reads it whole with its brackets
 * closed; a protected sheet's locked cell refuses (`strict_protection`). A
 * slide's line is changed at its narrowest stretch that occurs once in it,
 * so the runs either side keep their formatting.
 */
const EDIT_SCRIPT = String.raw`
import json
import math
import re
import sys
import warnings


def answer(result):
    sys.stdout.write(json.dumps(result))
    sys.stdout.flush()
    sys.exit(0)


def refused(why, detail="", refusal=""):
    answer({"ok": False, "why": why, "detail": detail, "refusal": refusal})


def first_clause(error):
    text = str(error).strip().split("\n")[0]
    return re.split(r"(?<=[^.])\. |; ", text, maxsplit=1)[0].rstrip(".")


NUMBER = re.compile(r"[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?")


def cell_value(text):
    if text == "":
        return None
    if text.startswith("="):
        return text
    if NUMBER.fullmatch(text):
        number = float(text)
        if math.isfinite(number):
            if re.fullmatch(r"[+-]?\d+", text):
                return int(text)
            return number
    if text.upper() in ("TRUE", "FALSE"):
        return text.upper() == "TRUE"
    return text


def formula_reads(formula):
    from openpyxl.formula import Tokenizer
    from openpyxl.formula.tokenizer import Token

    try:
        items = Tokenizer(formula).items
    except Exception:
        return False
    depth = 0
    for item in items:
        if item.type in (Token.FUNC, Token.PAREN):
            depth += 1 if item.subtype == Token.OPEN else -1
            if depth < 0:
                return False
    return depth == 0 and len(items) > 0


def edit_sheet(job):
    from openpyxl import load_workbook
    from openpyxl.cell.cell import MergedCell

    edit = job["edit"]
    workbook = load_workbook(job["input"], keep_vba=job["input"].lower().endswith(".xlsm"))
    workbook.strict_protection = True
    if edit["sheet"] not in workbook.sheetnames:
        refused("no-sheet")
    sheet = workbook[edit["sheet"]]
    value = cell_value(edit["value"])
    if isinstance(value, str) and value.startswith("=") and not formula_reads(value):
        refused("bad-formula")
    if isinstance(sheet[edit["cell"]], MergedCell):
        refused("merged")
    held = sheet[edit["cell"]].value
    if type(held) is type(value) and held == value:
        answer({"ok": True, "unchanged": True})
    sheet[edit["cell"]] = value
    workbook.save(job["output"], receipt=True)
    answer({"ok": True})


def edit_comment(job):
    from docx import Document
    from docx.commentops import resolve
    from docx.package import patch_save

    edit = job["edit"]
    document = Document(job["input"])
    found = [one for one in document.comments if str(one.comment_id) == edit["comment"]]
    if not found:
        refused("no-comment")
    resolve(document, found[0])
    patch_save(job["input"], document, job["output"])
    answer({"ok": True, "author": found[0].author or ""})


REVISION_TYPES = {
    "insertion": "insertion",
    "deletion": "deletion",
    "moveFrom": "move_from",
    "moveTo": "move_to",
}


def edit_revision(job):
    from docx import Document
    from docx.package import patch_save

    edit = job["edit"]
    change = edit["revision"]
    document = Document(job["input"])
    kind = REVISION_TYPES[change["type"]]
    author = change.get("author") or ""
    alike = [
        one
        for one in document.revisions
        if one.revision_type == kind
        and (one.author or "") == author
        and one.text == change["text"]
    ]
    if not alike:
        refused("no-revision")
    if len(alike) != change["of"]:
        refused("stale")
    target = alike[change["nth"] - 1]
    if edit["action"] == "accept":
        target.accept()
    else:
        target.reject()
    patch_save(job["input"], document, job["output"])
    answer({"ok": True})


def changed_span(old, new):
    start = 0
    while start < min(len(old), len(new)) and old[start] == new[start]:
        start += 1
    tail = 0
    while (
        tail < min(len(old), len(new)) - start
        and old[len(old) - 1 - tail] == new[len(new) - 1 - tail]
    ):
        tail += 1
    left, right = start, len(old) - tail

    def once(find):
        at = old.find(find)
        return find != "" and at >= 0 and old.find(find, at + 1) < 0

    while not once(old[left:right]) and (left > 0 or right < len(old)):
        if left > 0:
            left -= 1
        if right < len(old) and not once(old[left:right]):
            right += 1
    replacement = old[left:start] + new[start : len(new) - tail] + old[len(old) - tail : right]
    return old[left:right], replacement


def edit_slide_text(job):
    from pptx import Presentation
    from pptx.edit import replace_text_at
    from pptx.inspect import inspect_text
    from pptx.package import patch_save

    edit = job["edit"]
    deck = Presentation(job["input"])
    if edit["slide"] >= len(deck.slides):
        refused("no-slide")
    blocks = [
        block
        for block in inspect_text(deck.slides[edit["slide"]]).blocks
        if not block.blind
        and block.anchor.locator.get("kind") == "shape"
        and block.anchor.locator.get("shape_id") == edit["shape"]
        and block.anchor.locator.get("paragraph_index") == edit["paragraph"]
    ]
    if not blocks:
        refused("no-text")
    block = blocks[0]
    if block.text != edit["was"]:
        refused("stale")
    if edit["text"] != edit["was"]:
        if edit["was"] == "":
            refused("empty-text")
        find, replacement = changed_span(edit["was"], edit["text"])
        replace_text_at(deck, block.anchor, find, replacement)
    patch_save(job["input"], deck, job["output"])
    answer({"ok": True})


def read_slide_lines(job):
    from pptx import Presentation
    from pptx.inspect import inspect_text

    deck = Presentation(job["input"])
    slides = []
    for slide in deck.slides:
        lines = []
        for block in inspect_text(slide).blocks:
            locator = block.anchor.locator or {}
            if block.blind or locator.get("kind") != "shape" or not block.text.strip():
                continue
            lines.append({
                "shape": locator["shape_id"],
                "name": block.shape_name or "",
                "paragraph": locator["paragraph_index"],
                "text": block.text,
            })
        slides.append(lines)
    answer({"ok": True, "slides": slides})


EDITS = {
    "pptx-lines": read_slide_lines,
    "excel-cell": edit_sheet,
    "docx-comment": edit_comment,
    "docx-revision": edit_revision,
    "pptx-text": edit_slide_text,
}


def main():
    job = json.loads(sys.stdin.read())
    warnings.simplefilter("ignore")
    try:
        EDITS[job["edit"]["kind"]](job)
    except ImportError as error:
        answer({"ok": False, "why": "unready", "detail": str(error), "refusal": ""})
    except Exception as error:
        refusal = any(base.__name__ == "PaperRefusal" for base in type(error).__mro__)
        refused("refused" if refusal else "failed", first_clause(error), type(error).__name__)


main()
`;
