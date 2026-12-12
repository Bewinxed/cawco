/**
 * The app's and a preview's failures, each with its figure and its
 * surface's own words (Component Story Format 3, live components): the
 * kit's EmptyState in a pane of its own (EmptyFigureFrame), each said as a
 * failure with its way back.
 */
import type { PreviewDown } from "@cawco/core/preview/protocol";
import { previewWords } from "@cawco/core/words/preview";
import { downState } from "@cawco/core/words/preview-down";
import { sheetWords } from "@cawco/core/words/sheet";
import EmptyFigureFrame from "./fixtures/EmptyFigureFrame.svelte";

/** A hop's title and line, as the frame says them for nixbox's port 5173. */
function down(hop: Extract<PreviewDown, "server" | "machine" | "hub">) {
  const { title, line } = downState(hop, null, {
    machine: { lead: "nixbox", mid: "nixbox" },
    port: 5173,
  });
  return { title, line };
}

export default {
  title: "Kit/Empty state figures/Failures",
  component: EmptyFigureFrame,
  args: {
    scene: "page-missing",
    title: "Page not found",
    line: "Nothing is at /project/launch/settings.",
    act: "Go to sessions",
  },
};

/** An address with nothing at it. */
export const PageMissing = {};

/** A page that broke. */
export const PageFailed = {
  args: {
    scene: "page-failed",
    title: "Something went wrong",
    line: "Cannot read properties of undefined (reading 'id')",
  },
};

/** An artifact the hub couldn't send. */
export const ArtifactFailed = {
  args: {
    scene: "artifact-failed",
    title: "This artifact didn't open",
    line: "The hub refused it: this link was made for another account.",
    act: "Back to the fleet",
  },
};

/** An MCP server's sign-in that didn't finish. */
export const SignInFailed = {
  args: {
    scene: "sign-in-failed",
    title: "Sign-in didn't finish",
    line: "Linear said the code had expired. Start the sign-in again from MCP servers.",
    act: "Back to MCP servers",
  },
};

/** A preview whose server stopped. */
export const PreviewServer = {
  args: {
    scene: "preview-server",
    ...down("server"),
    act: undefined,
    way: "retry",
  },
};

/** A preview whose machine isn't answering. */
export const PreviewMachine = {
  args: {
    scene: "preview-machine",
    ...down("machine"),
    act: undefined,
    way: "retry",
  },
};

/** A preview the hub can't reach. */
export const PreviewHub = {
  args: {
    scene: "preview-hub",
    ...down("hub"),
    act: undefined,
    way: "retry",
  },
};

/** A preview whose version is gone. */
export const PreviewGone = {
  args: {
    scene: "preview-gone",
    title: previewWords.goneTitle,
    line: previewWords.goneLine,
    act: "Ask the session to make it again",
  },
};

/** A canvas whose page never drew. */
export const PreviewStalled = {
  args: {
    scene: "preview-stalled",
    title: sheetWords.neverDrawnTitle,
    line: sheetWords.neverDrawnLine(30),
    act: undefined,
    way: "retry",
    second: sheetWords.remove,
  },
};
