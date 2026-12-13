/**
 * A session's Files (FilesList) in the states the person meets its
 * artifacts, through its frame (files-list-live), each story's session's
 * reads answered by files-fixture on the hub the page stands on.
 */
import { standHub } from "#lib/cawco/hub/hub-fixture.js";
import { FILES_HUB, NOTES, SESSIONS } from "./files-fixture";
import FilesListLive from "./files-list-live.svelte";

export default {
  title: "Files/Files",
  component: FilesListLive,
  args: { session: SESSIONS.one },
  parameters: { viewport: 400 },
  // The hub reached (hub/hub-fixture.ts), its routes Files reads answered.
  async beforeEach() {
    await standHub({ http: [...FILES_HUB, NOTES.handler] });
  },
};

/** The session made one preview two hours ago, and nothing was attached. */
export const OnePreview = {};

/** The same one preview, as a list. */
export const OnePreviewList = { args: { view: "list" } };

/** Several things made, one waiting on my answers. */
export const Several = {
  args: { session: SESSIONS.mixed },
};

/** Several things made, as a list, one waiting on my answers. */
export const SeveralList = {
  args: { session: SESSIONS.mixed, view: "list" },
};

/** On my phone, the drawer's one list at a time. */
export const OnPhone = {
  args: { session: SESSIONS.mixed, segmented: true },
  parameters: { viewport: "phone" },
};

/** What the conversation carried, every card in sight: a picture, a pasted text, a notes file's first lines, and a long-named audit with nothing to preview. */
export const Carried = {
  args: { session: SESSIONS.carried, whole: true },
};

/** The same, in Files' usual height: the attachments scroll, the sign under them saying how many more. */
export const CarriedScrolling = {
  args: { session: SESSIONS.carried },
};
