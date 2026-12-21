import { heldFetch } from "#lib/platform/leaving.js";

/**
 * The first lines of a text file the hub serves (`/api/files/<sha256>`),
 * for its card in Files (AttachmentCards): its bytes read from the front
 * only until the card's preview is full, then the read is let go, so a long
 * log or a large JSON costs the lines a card shows. Read once per address
 * for the page's life (the address names its bytes by their hash, so they
 * never change); null when the hub doesn't answer with them.
 */

/** The lines a card's preview shows, and the most of one it shows before its edge clips it. */
const LINES = 8;
const COLUMNS = 120;

const heads = new Map<string, Promise<string | null>>();

async function readHead(href: string): Promise<string | null> {
  const response = await heldFetch(href);
  if (!(response.ok && response.body)) {
    return null;
  }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let text = "";
  while (text.split("\n").length <= LINES && text.length < LINES * COLUMNS) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    text += value;
  }
  await reader.cancel().catch(() => undefined);
  return text.split("\n").slice(0, LINES).join("\n");
}

/** `href`'s first lines, read once for the page's life. */
export function headOf(href: string): Promise<string | null> {
  let read = heads.get(href);
  if (!read) {
    read = readHead(href).catch(() => null);
    heads.set(href, read);
  }
  return read;
}
