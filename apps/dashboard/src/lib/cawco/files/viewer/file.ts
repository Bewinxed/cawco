/**
 * The one file view standing alone on a preview's origin: the decision
 * host's `file.js` entry (hub decision-host.ts bundles it beside
 * `host.js`; core file-viewer.ts serves the page around it, linking the
 * house faces and host.css). The file rides on the mount's data: its name,
 * address, size and media type, and where the readers stand on this origin
 * (`/__cawco/file/`, their folders at their versions). The root's loading
 * mark (`FILE_LOADING_ATTR`) stands until the view says every spot a mark
 * can stand on stands, or the file could not be read: until then a mark is
 * waiting, not gone (preview overlay page.ts `waiting`). The page follows
 * the host's scheme, as a decision page does. Its errors go to the hub's
 * error log through its preview origin.
 */
import { FILE_LOADING_ATTR } from "@cawco/core/file-spot-marks";
import { FILE_VIEW_MOUNT_ID } from "@cawco/core/file-view-wire";
import { mount } from "svelte";
import { darkOn } from "../../decisions/host/scheme.svelte.js";
import { reportErrorsTo } from "../../error-report.js";
import FileHost from "./FileHost.svelte";
import { ReaderFoldersShape, readersAt } from "./libraries";
import { fileAt } from "./viewed-file";

/** The commit the host was built from (hub decision-host.ts `define`): its reports name it. */
declare const CAWCO_HOST_BUILD: string;

reportErrorsTo("preview", CAWCO_HOST_BUILD);
darkOn(document.documentElement);

const target = document.getElementById(FILE_VIEW_MOUNT_ID);
if (target) {
  const { name = "", src = "", size, type, base, readers } = target.dataset;
  if (base && readers) {
    readersAt(base, ReaderFoldersShape.parse(JSON.parse(readers)));
  }
  const bytes = Number(size);
  // The view fills the page: the mount stands the viewport's height.
  target.classList.add("h-dvh");
  mount(FileHost, {
    target,
    props: {
      file: fileAt(
        name,
        src,
        size && Number.isFinite(bytes) ? bytes : null,
        type || null
      ),
      named: true,
      onready: () =>
        document.documentElement.removeAttribute(FILE_LOADING_ATTR),
    },
  });
}
