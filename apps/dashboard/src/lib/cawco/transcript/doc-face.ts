/**
 * What an attached file looks like wherever it is drawn: the sent turn's
 * tile (DocThumb) and the composer's chip (AttachmentChips) read the same
 * glyph, the same size line and the same kept tail of its name.
 */
import { humanSize } from "@cawco/core/attachments";
import { fileExtension } from "@cawco/core/file-kinds";
import type { Component } from "svelte";
import {
  IconAudio,
  IconDocument,
  IconFileCode,
  IconFileLog,
  IconFileMarkdown,
  IconFileTable,
  IconImage,
  IconVideo,
} from "#lib/icons.js";

/** "12 lines · 2.3 KB": what a text says under its name. */
export function sizeLine(content: string): string {
  const lines = content.split("\n").length;
  const bytes = new TextEncoder().encode(content).length;
  return `${lines} ${lines === 1 ? "line" : "lines"}, ${humanSize(bytes)}`;
}

/** "12 lines": what a text's chip says after its name, where a tile says its size too. */
export function linesLine(content: string): string {
  const lines = content.split("\n").length;
  return `${lines} ${lines === 1 ? "line" : "lines"}`;
}

/** The tail of a name that always stays in view: its last characters and extension. */
const TAIL = 8;

/** A name as a head that gives way inside and the tail that always shows. */
export function nameParts(name: string): { head: string; tail: string } {
  const cut = Math.max(0, name.length - TAIL);
  return { head: name.slice(0, cut), tail: name.slice(cut) };
}

const GLYPHS: Record<string, Component> = {
  md: IconFileMarkdown,
  markdown: IconFileMarkdown,
  json: IconFileCode,
  csv: IconFileTable,
  tsv: IconFileTable,
  xlsx: IconFileTable,
  xlsm: IconFileTable,
  xls: IconFileTable,
  ods: IconFileTable,
  numbers: IconFileTable,
  log: IconFileLog,
  png: IconImage,
  jpg: IconImage,
  jpeg: IconImage,
  gif: IconImage,
  webp: IconImage,
  svg: IconImage,
  mp4: IconVideo,
  mov: IconVideo,
  webm: IconVideo,
  mp3: IconAudio,
  wav: IconAudio,
  m4a: IconAudio,
};

/** The kind's glyph, by the file's extension; a document for any other. */
export function glyphOf(name: string): Component {
  return GLYPHS[fileExtension(name)] ?? IconDocument;
}
