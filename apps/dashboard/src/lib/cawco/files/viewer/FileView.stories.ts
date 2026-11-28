/**
 * The one file view, as the project page opens a file beside the board
 * (file-view-live: the side card, its own page on a phone), drawing real
 * Office files (fixtures/README.md), design notes in markdown and a module
 * of code.
 * Each Office file is drawn by Silurus, the workbook under CawCo's formula
 * bar and the deck over its speaker notes; markdown drawn as the app draws
 * words, code in the house's code colours.
 */
import FileViewLive from "./file-view-live.svelte";

export default {
  title: "Files/File view",
  component: FileViewLive,
  args: { file: "Word" },
  parameters: { viewport: "desk" },
};

/** A contract with tracked changes and comment threads, open beside the project. */
export const Live = {};

/** A budget workbook with its chart, a cell's formula in the bar above the grid. */
export const Workbook = { args: { file: "Excel" } };

/** A deck, its hidden slide dimmed, the notes of the slide in view below. */
export const Deck = { args: { file: "PowerPoint" } };

/** Design notes in markdown, drawn as formatted text. */
export const Notes = { args: { file: "Markdown" } };

/** A module of code, its lines numbered in the code colours. */
export const Code = { args: { file: "Code" } };

/** The contract on my phone, its own page with Back. */
export const OnPhone = {
  args: { phone: true },
  parameters: { viewport: "phone" },
};
