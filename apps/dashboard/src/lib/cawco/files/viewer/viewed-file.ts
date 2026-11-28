/**
 * A file as the one file view (FileView.svelte) takes it, wherever it
 * opens: its name, where its bytes are served, and what its server or its
 * list already said of it. Its bytes are read here, as its kind needs them:
 * a workbook asked for its calculated copy (core file-view-wire.ts), text
 * up to {@link TEXT_MOST}.
 */
import {
  CALCULATED,
  CALCULATED_HEADER,
  UNCALCULATED_HEADER,
} from "@cawco/core/file-view-wire";
import { fileViewerWords as words } from "@cawco/core/words/file-viewer";
import { z } from "zod";
import type { ServedFile } from "#lib/platform/hub-file.js";

/** One file to show. */
export interface ViewedFile {
  /** What it is called: its kind is read off it (core file-kinds.ts). */
  name: string;
  /** Its size in bytes, when its list said. */
  size?: number | null;
  /** Where its bytes are, and the ask that says why they are not. */
  source: ServedFile;
  /** The media type it was served as, when its list said: a file whose name says no kind is read by it. */
  type?: string | null;
}

/** The most of a text file the view draws, bytes. Our call: a long log reads, and the page stays a few MB. */
const TEXT_MOST = 2 * 1024 * 1024;

/** A refusal's problem document (RFC 9457): its words. */
const ProblemShape = z.object({
  detail: z.string().min(1).optional(),
  title: z.string().min(1).optional(),
});

/** `text` as JSON, unknown for a schema to narrow; undefined when it is none. */
const jsonOf = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    // Not JSON: the schema reads nothing.
  }
};

/** The server's answer to an ask that failed, in words: its problem's detail, else its status. */
async function refusalOf(answer: Response): Promise<string> {
  const text = await answer.text().catch(() => "");
  const problem = ProblemShape.safeParse(jsonOf(text));
  const said = problem.success
    ? (problem.data.detail ?? problem.data.title)
    : undefined;
  if (said) {
    return said;
  }
  // @limit external: a refusal line a person reads in place; a page of HTML is no reason
  return text && text.length < 200 ? text : `HTTP ${answer.status}`;
}

/** `href` fetched, or why not in words. */
async function fetched(href: string, init?: RequestInit): Promise<Response> {
  let answer: Response;
  try {
    answer = await fetch(href, init);
  } catch (error) {
    throw new Error(
      words.notFetched(error instanceof Error ? error.message : String(error)),
      { cause: error }
    );
  }
  if (!answer.ok) {
    throw new Error(words.notFetched(await refusalOf(answer)));
  }
  return answer;
}

/** A file's bytes whole. */
export const bytesOf = async (file: ViewedFile): Promise<ArrayBuffer> =>
  (await fetched(file.source.href)).arrayBuffer();

/** A workbook's bytes as calculated, and the cells its calculation could not work out (`Sheet1!B4`). */
export async function calculatedBytesOf(
  file: ViewedFile
): Promise<{ bytes: ArrayBuffer; uncalculated: ReadonlySet<string> }> {
  const answer = await fetched(file.source.href, {
    headers: { [CALCULATED_HEADER]: CALCULATED },
  });
  const cells = z
    .array(z.string())
    .safeParse(jsonOf(answer.headers.get(UNCALCULATED_HEADER) ?? "[]"));
  return {
    bytes: await answer.arrayBuffer(),
    uncalculated: new Set(cells.success ? cells.data : []),
  };
}

/** A text file's words, at most {@link TEXT_MOST} bytes of them, cut at a line's end, and whether it held more. */
export async function textOf(
  file: ViewedFile
): Promise<{ cut: boolean; text: string }> {
  const answer = await fetched(file.source.href);
  const reader = answer.body?.getReader();
  if (!reader) {
    return { text: "", cut: false };
  }
  const parts: Uint8Array[] = [];
  let length = 0;
  let cut = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    parts.push(value);
    length += value.length;
    if (length > TEXT_MOST) {
      cut = true;
      break;
    }
  }
  await reader.cancel().catch(() => undefined);
  const bytes = new Uint8Array(length);
  let at = 0;
  for (const part of parts) {
    bytes.set(part, at);
    at += part.length;
  }
  const decoded = new TextDecoder("utf-8").decode(
    bytes.subarray(0, Math.min(length, TEXT_MOST))
  );
  const end = cut ? decoded.lastIndexOf("\n") : -1;
  return { text: end > 0 ? decoded.slice(0, end) : decoded, cut };
}

/** A file whose words are already in hand (a pasted text, an attachment's), served from this tab. */
export function wordsFile(name: string, text: string): ViewedFile {
  const href = URL.createObjectURL(
    new Blob([text], { type: "text/plain;charset=utf-8" })
  );
  return {
    name,
    size: new TextEncoder().encode(text).length,
    type: "text/plain",
    source: {
      href,
      ask: async () => {
        const response = await fetch(href);
        return {
          data: await response.blob(),
          error: null,
          response,
          status: response.status,
        };
      },
    },
  };
}

/** A file at `href` on this origin, with no hub route behind it: the view alone on a preview's origin. */
export function fileAt(
  name: string,
  href: string,
  size: number | null,
  type: string | null
): ViewedFile {
  return {
    name,
    size,
    type,
    source: {
      href,
      ask: async () => {
        try {
          const response = await fetch(href);
          return response.ok
            ? {
                data: await response.blob(),
                error: null,
                response,
                status: response.status,
              }
            : {
                data: null,
                error: {
                  status: response.status,
                  value: await response.text(),
                },
                response,
                status: response.status,
              };
        } catch (error) {
          return {
            data: null,
            error: { status: 503, value: error },
            response: undefined,
            status: 503,
          };
        }
      },
    },
  };
}
