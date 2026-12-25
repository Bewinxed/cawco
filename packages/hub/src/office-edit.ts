/**
 * An Office edit the file viewer asks for (core office-edit.ts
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
 *   module's own constant; the edit is a JSON file beside the copy, so
 *   nothing a person types is ever read as code.
 * - **It ends with the hub, or at its time.** Each run leads a process
 *   group of its own (core run-captured.ts `runLive`), so a file made to
 *   run for ever is stopped with everything it started.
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
import { fileExtension } from "@cawco/core/file-kinds";
import { makeFolder } from "@cawco/core/folders";
import {
  OFFICE_CELL,
  OFFICE_EDIT_EXTENSIONS,
  OFFICE_REVISION_TYPES,
  type OfficeEdit,
  type OfficeText,
} from "@cawco/core/office-edit";
import { cawcoDataDir } from "@cawco/core/paths/roots";
import { runLive } from "@cawco/core/run-captured";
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
  t.Object({
    kind: t.Literal("docx-text"),
    story: t.String({ minLength: 1 }),
    path: t.Array(t.Integer({ minimum: 0 }), { minItems: 1, maxItems: 4 }),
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
const officeFileUnfit = (
  rel: string,
  kind: OfficeEdit["kind"]
): OfficeEditRefused | undefined => {
  const kinds = OFFICE_EDIT_EXTENSIONS[kind];
  return kinds.includes(fileExtension(rel))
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
    paragraphs: Schema.optionalKey(
      Schema.Array(
        Schema.Struct({
          story: Schema.String,
          path: Schema.Array(Schema.Number),
          text: Schema.String,
        })
      )
    ),
  }),
  Schema.Struct({
    ok: Schema.Literal(false),
    why: Schema.Literals([
      "no-sheet",
      "merged",
      "bad-formula",
      "pivot",
      "no-comment",
      "no-revision",
      "stale",
      "no-slide",
      "no-text",
      "no-paragraph",
      "empty-text",
      "tangled",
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
  edit: OfficeEdit | TextRead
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
    case "pivot":
      return refuse(422, "office-edit-pivot", words.pivot);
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
    case "no-paragraph":
      return refuse(404, "office-edit-no-paragraph", words.noParagraph);
    case "empty-text":
      return refuse(422, "office-edit-empty-text", words.emptyText);
    case "tangled":
      return refuse(422, "office-edit-tangled", words.tangled);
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
    case "docx-text":
      return words.textSubject(name);
    default:
      return edit satisfies never;
  }
};

/** `run`'s promise as an Effect, its rejection a 422 in the words `say` gives what went wrong. */
const attempt = <A>(
  say: (why: string) => string,
  run: (signal: AbortSignal) => Promise<A>
): Effect.Effect<A, OfficeEditRefused> =>
  Effect.tryPromise({
    try: run,
    catch: (error) =>
      new OfficeEditRefused({
        status: 422,
        code: "office-edit-unrun",
        detail: say(error instanceof Error ? error.message : String(error)),
      }),
  });

/** `argv` run to its end, or stopped at {@link EDIT_TIMEOUT}, everything it started with it. */
const runOffice = (argv: readonly string[]) =>
  attempt(words.toolsUnstarted, async (signal) => {
    const ran = await runLive([...cawcoCommand("office"), ...argv], {
      env: hostEnvironment(),
      signal,
    });
    switch (ran.kind) {
      case "answered":
        return ran.value;
      case "unanswered":
        return unended(argv);
      default:
        return ran satisfies never;
    }
  }).pipe(
    Effect.timeoutOrElse({
      duration: EDIT_TIMEOUT,
      orElse: () => Effect.succeed(unended(argv)),
    })
  );

/** How a run stopped for never ending reads. */
const unended = (argv: readonly string[]) => ({
  code: -1,
  stdout: "",
  stderr: `cawco office ${argv[0]} did not end within ${Duration.format(EDIT_TIMEOUT)}`,
});

/** A read of the words an edit can change, as the script takes it beside the edits. */
interface TextRead {
  readonly kind: "docx-lines" | "pptx-lines";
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
  job: OfficeEdit | TextRead,
  then: (
    answer: Extract<ScriptAnswer, { ok: true }>,
    output: string
  ) => Effect.Effect<A, OfficeEditRefused>
) =>
  Effect.gen(function* () {
    const extension = fileExtension(rel);
    const parent = join(cawcoDataDir(), "office-edits");
    const scratch = yield* attempt(words.uncopied, async () => {
      await makeFolder(parent);
      return await mkdtemp(join(parent, "edit-"));
    });
    return yield* Effect.gen(function* () {
      const input = join(scratch, `source.${extension}`);
      const output = join(scratch, `edited.${extension}`);
      yield* attempt(words.uncopied, () => writeStateFile(input, source));
      const asked = join(scratch, "asked.json");
      yield* attempt(words.uncopied, () =>
        writeStateFile(asked, JSON.stringify({ edit: job, input, output }))
      );
      const ran = yield* runOffice(["python", "-I", "-c", EDIT_SCRIPT, asked]);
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
        attempt(words.uncopied, () =>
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
      const bytes = yield* attempt(words.unreadBack, () =>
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
 * The words an edit can change in the document or deck `source`, as Paper
 * reads them, the very reading the edit finds its paragraph by: a deck's
 * lines slide by slide (`inspect_text`: each paragraph of a shape the slide
 * holds, by the shape's id and the paragraph's index), a document's
 * paragraphs in its order (`iter_blocks`: each by its part and its place in
 * it, a table's by row, cell and place in the cell). One with no words, or in a region Paper cannot
 * read, is left out. None for a file of another kind.
 */
export const officeText = Effect.fn("officeText")(function* (
  rel: string,
  source: Uint8Array
): Effect.fn.Return<OfficeText, OfficeEditRefused> {
  const deck = fileExtension(rel) === "pptx";
  const unfit = deck ? undefined : officeFileUnfit(rel, "docx-text");
  if (unfit) {
    return yield* unfit;
  }
  return yield* onScratchCopy(
    rel,
    source,
    { kind: deck ? "pptx-lines" : "docx-lines" },
    (answer) =>
      Effect.succeed<OfficeText>(
        deck
          ? {
              kind: "deck",
              slides: (answer.slides ?? []).map((lines) =>
                lines.map((line) => ({ ...line }))
              ),
            }
          : {
              kind: "document",
              paragraphs: (answer.paragraphs ?? []).map((one) => ({
                ...one,
                path: [...one.path],
              })),
            }
      )
  );
});

/**
 * The edit's Python, run by `cawco office python -I -c`: reads `{ edit,
 * input, output }` from the file its argument names, makes the edit to `input` through Paper's
 * packages in preserve mode, saves it to `output`, and prints one JSON
 * answer (`{"ok": true}`, or `{"ok": false, "why", "detail", "refusal"}`).
 * A cell's value is read as Excel reads what is typed (a number with its
 * thousands parted, a percentage, a date, words after an apostrophe or in a
 * cell set as text); a formula is
 * refused unless openpyxl's tokenizer reads it whole with its brackets
 * closed; a protected sheet's locked cell refuses (`strict_protection`). A
 * slide's line and a document's paragraph are changed at the narrowest
 * stretch that occurs once in them, so the runs either side keep their
 * formatting and a link or a field beside the change is not in its way. A
 * document that records its changes (Word's Track Changes) records this one,
 * by the name git commits by on this machine.
 */
const EDIT_SCRIPT = String.raw`
import datetime
import json
import math
import re
import sys
import warnings


# Paper declines a change it could not make without touching what the words
# stand in: a link's edge, a field Word fills in, another person's tracked change.
TANGLED = ("UnsupportedStructureError", "BoundaryViolationError")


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
GROUPED = re.compile(r"[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?")
MOMENT = re.compile(r"\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2}(?::\d{2})?)?")


CURRENCIES = "$€£¥₹ \u00a0\u202f"


def number_of(text):
    plain = text.replace(",", "") if GROUPED.fullmatch(text) else text
    if not NUMBER.fullmatch(plain):
        return None
    number = float(plain)
    if not math.isfinite(number):
        return None
    # Excel keeps fifteen digits of a number, so a longer one is no integer it can hold.
    if re.fullmatch(r"[+-]?\d{1,15}", plain):
        return int(plain)
    return number


def cell_value(text, cell):
    if text == "":
        return None
    if cell.number_format == "@":
        return text
    if text.startswith("="):
        return text
    if text.startswith("'"):
        return text[1:]
    number = number_of(text)
    if number is not None:
        # In a percentage's cell 10 and 0.1 both mean 10%, as Excel takes them.
        if "%" in cell.number_format and abs(number) >= 1:
            return round(number / 100, 15)
        return number
    if cell.number_format != "General":
        # A price typed as the cell shows it.
        amount = number_of(text.strip(CURRENCIES))
        if amount is not None:
            return amount
    if text.endswith("%"):
        share = number_of(text[:-1].strip())
        if share is not None:
            if cell.number_format == "General":
                cell.number_format = "0.00%" if "." in text else "0%"
            return round(share / 100, 15)
    if MOMENT.fullmatch(text):
        try:
            moment = datetime.datetime.fromisoformat(text)
        except ValueError:
            return text
        return moment if len(text) > 10 or cell.is_date else moment.date()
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
    from openpyxl.workbook.properties import CalcProperties

    edit = job["edit"]
    workbook = load_workbook(job["input"], keep_vba=job["input"].lower().endswith(".xlsm"))
    if workbook.calculation is None:
        # The file leaves its calculation settings out, as the format lets it, and
        # Paper's save reads them (paper-xlsx#50): the ones their absence means.
        workbook.calculation = CalcProperties(fullCalcOnLoad=False)
    workbook.strict_protection = True
    if edit["sheet"] not in workbook.sheetnames:
        refused("no-sheet")
    sheet = workbook[edit["sheet"]]
    cell = sheet[edit["cell"]]
    if isinstance(cell, MergedCell):
        refused("merged")
    held = cell.value
    shown = cell.number_format
    value = cell_value(edit["value"], cell)
    # Digits kept as words (an account number, 00123) stay words.
    if cell.data_type == "s" and isinstance(held, str) and not isinstance(cell_value(held, cell), str):
        cell.number_format = shown
        value = edit["value"] or None
    typed = edit["value"]
    formula = isinstance(value, str) and typed.startswith("=") and shown != "@"
    if formula and not formula_reads(value):
        refused("bad-formula")
    if type(held) is type(value) and held == value:
        answer({"ok": True, "unchanged": True})
    cell.value = value
    if isinstance(value, str) and not formula:
        # Words that start with "=" stay words: openpyxl reads them as a formula.
        cell.data_type = "s"
    if cell.number_format != shown and shown != "General":
        cell.number_format = shown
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


def git_name():
    import subprocess

    try:
        said = subprocess.run(
            ["git", "config", "--global", "user.name"], capture_output=True, text=True, timeout=5
        )
    except Exception:
        return ""
    return said.stdout.strip()


# Comments are the review pane's to settle, never words of the document.
BODY_STORY = re.compile(r"/?word/document[^/]*\.xml")
COMMENT_STORIES = re.compile(r"/?word/comments[^/]*\.xml")


# One character no document holds, standing in for a stretch while it is rewritten.
STAND_IN = "\ue000"


def rewrite(replace, find, replacement, declined_as):
    """Changes one stretch through Paper's replace, which declines a change it
    could place two ways: "the cat" made "the big cat" adds "big " or " big".
    Either is the same words, so that stretch is rewritten whole, in two
    steps that share no letter: to the stand-in, then to its words."""
    try:
        replace(find, replacement)
    except declined_as:
        replace(find, STAND_IN)
        replace(STAND_IN, replacement)


def document_paragraphs(document):
    """Every paragraph with words, in order: its part, its path there (its
    block, and in a table its row, cell and place in the cell), its words."""
    from docx.oxml.ns import qn
    from docx.story import iter_blocks
    from docx.text.paragraph import Paragraph

    tables = iter(document.tables)
    found = []
    for block in iter_blocks(document):
        if COMMENT_STORIES.fullmatch(block.story) or block.in_text_box:
            continue
        if block.kind == "paragraph":
            found.append((block.story, [block.index], block.text))
            continue
        if not BODY_STORY.fullmatch(block.story):
            continue
        table = next(tables, None)
        if table is None:
            continue
        for row, tr in enumerate(table._tbl.findall(qn("w:tr"))):
            for cell, tc in enumerate(tr.findall(qn("w:tc"))):
                held = [one for one in tc if one.tag in (qn("w:p"), qn("w:tbl"))]
                for at, one in enumerate(held):
                    if one.tag == qn("w:p"):
                        words = Paragraph(one, document).text
                        found.append((block.story, [block.index, row, cell, at], words))
    return [one for one in found if one[2].strip()]


def read_document_lines(job):
    from docx import Document

    answer({
        "ok": True,
        "paragraphs": [
            {"story": story, "path": path, "text": text}
            for story, path, text in document_paragraphs(Document(job["input"]))
        ],
    })


def edit_document_text(job):
    from docx import Document
    from docx.errors import UnsupportedStructureError
    from docx.oxml.ns import qn
    from docx.package import patch_save
    from docx.search import find_text

    edit = job["edit"]
    document = Document(job["input"])
    before = document_paragraphs(document)
    at = next(
        (n for n, one in enumerate(before) if one[0] == edit["story"] and one[1] == edit["path"]),
        None,
    )
    if at is None:
        refused("no-paragraph")
    story, path, held = before[at]
    if held != edit["was"]:
        refused("stale")
    if edit["text"] == held:
        answer({"ok": True, "unchanged": True})
    recording = document.settings.element.find(qn("w:trackRevisions"))
    tracked = recording is not None and recording.get(qn("w:val")) not in ("0", "false", "off")
    author = git_name() or "CawCo"
    # The paragraphs of the same block before this one: a table's cells.
    earlier = [one[2] for one in before[:at] if one[0] == story and one[1][0] == path[0]]

    def replace(find, words):
        spans = [
            span
            for span in find_text(document, find, story=story)
            if span.anchor.index == path[0] and not span.crosses_paragraphs
        ]
        nth = sum(text.count(find) for text in earlier)
        if nth >= len(spans):
            refused("no-paragraph")
        # The stand-in is this change's own insertion: its words go in it.
        if tracked and find != STAND_IN:
            spans[nth].replace(words, tracked=True, author=author)
        else:
            spans[nth].replace(words, preserve_revision=True)

    find, replacement = changed_span(held, edit["text"])
    rewrite(replace, find, replacement, UnsupportedStructureError)
    # Nothing is saved unless this paragraph, and only this one, now reads as typed.
    wanted = [one if n != at else (story, path, edit["text"]) for n, one in enumerate(before)]
    if document_paragraphs(document) != [one for one in wanted if one[2].strip()]:
        refused("tangled")
    patch_save(job["input"], document, job["output"])
    answer({"ok": True})


def edit_slide_text(job):
    from pptx import Presentation
    from pptx.edit import replace_text_at
    from pptx.errors import UnsupportedStructureError
    from pptx.inspect import inspect_text
    from pptx.package import patch_save

    edit = job["edit"]
    deck = Presentation(job["input"])
    if edit["slide"] >= len(deck.slides):
        refused("no-slide")

    def lines():
        return [
            block
            for block in inspect_text(deck.slides[edit["slide"]]).blocks
            if not block.blind and (block.anchor.locator or {}).get("kind") == "shape"
        ]

    blocks = [
        block
        for block in lines()
        if block.anchor.locator.get("shape_id") == edit["shape"]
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

        def replace(find, words):
            held = [one for one in lines() if one.anchor.locator == block.anchor.locator]
            replace_text_at(deck, held[0].anchor, find, words)

        rewrite(replace, find, replacement, UnsupportedStructureError)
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
    "docx-lines": read_document_lines,
    "docx-text": edit_document_text,
    "excel-cell": edit_sheet,
    "docx-comment": edit_comment,
    "docx-revision": edit_revision,
    "pptx-text": edit_slide_text,
}


def main():
    with open(sys.argv[1], encoding="utf-8") as asked:
        job = json.load(asked)
    warnings.simplefilter("ignore")
    try:
        EDITS[job["edit"]["kind"]](job)
    except ImportError as error:
        answer({"ok": False, "why": "unready", "detail": str(error), "refusal": ""})
    except Exception as error:
        if getattr(error, "kind", None) == "stale-pivot-cache":
            refused("pivot")
        refusal = any(base.__name__ == "PaperRefusal" for base in type(error).__mro__)
        if job["edit"]["kind"] in ("docx-text", "pptx-text") and type(error).__name__ in TANGLED:
            refused("tangled")
        refused("refused" if refusal else "failed", first_clause(error), type(error).__name__)


main()
`;
