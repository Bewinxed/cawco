/**
 * A page's document as the preview server serves it: the page's own HTML
 * file, its overlay tag carrying the doc's seed (core `injectOverlay`), a
 * decision page's media and pictures in its head, its own files at their
 * folder's key (core `versionAssets`), and its own sheets and scripts named
 * in a `Link` header so the browser asks for them with the document's
 * headers, before it parses a line of it. What the hub knows of it is the
 * document's row (db/artifact-documents.ts), built as the hub's state moves
 * (artifact-documents.ts); what changes with where the page was reached (an
 * embed's address, the framer an embed allows) is made here.
 */
import { PICTURES_TAG } from "@cawco/core/decisions-library";
import { CARDS_DATA, underLoad } from "@cawco/core/page-writes";
import type { PreviewUnavailable } from "@cawco/core/preview/protocol";
import { OVERLAY_PATH } from "@cawco/core/preview/routes";
import { scriptJson } from "@cawco/core/script-json";
import { builtFilesBase } from "@cawco/core/stage-build";
import {
  causeOf,
  injectOverlay,
  keptOverlay,
  pageHash,
  versionAssets,
} from "@cawco/preview/proxy";
import { z } from "zod";
import type { ServedMedia } from "../artifacts/shapes";
import type { ArtifactDocumentRow } from "../db/artifact-documents";
import { DECISION_ASSETS, PAGE_PRELOADS } from "../decision-program";

/**
 * A piece of a decision page's media as its document row keeps it (the
 * hub's `ServedMedia`): a machine-served one by its origin's key and its
 * start path (`embedKey`, `embedPath`), whose address is made where the page
 * is reached, or the hub's words for why no port opened for it
 * (`unopened`); null once the hub no longer holds it.
 */
export type StoredPiece =
  | (ServedMedia & {
      embedKey?: string;
      embedPath?: string;
      unavailable?: PreviewUnavailable;
      unopened?: string;
    })
  | null;

const StoredMediaSchema = z.record(
  z.string(),
  z
    .looseObject({
      build: z
        .looseObject({
          page: z
            .looseObject({
              anyOrigin: z.boolean().optional(),
              mount: z.string(),
            })
            .optional(),
        })
        .optional(),
      embedKey: z.string().optional(),
      embedPath: z.string().optional(),
      id: z.string().optional(),
      inPage: z.array(z.string()).optional(),
    })
    .nullable()
);

/** The address of embed `id` on its origin `key` where its page was reached, and that of its build's files, kept between loads (serve.ts `embedsAt`); or why it has none. */
export type EmbedAt = (
  key: string,
  path: string,
  id: string
) => { embed: string; files?: string | undefined } | { unopened: string };

/** A decision page's head: its faces' and its cards' sheet's preloads, the builds' files it mounts its options by, its media as the page reached at `embedAt` names them, and its pictures' sizes. */
const programHead = (
  row: ArtifactDocumentRow,
  embedAt: EmbedAt
): string | null => {
  if (row.media === null) {
    return null;
  }
  let stored: z.output<typeof StoredMediaSchema>;
  try {
    stored = StoredMediaSchema.parse(JSON.parse(row.media));
  } catch {
    stored = {};
  }
  const media: Record<string, unknown> = {};
  /** The build's file each design the page draws itself is mounted by: run as it comes, beside the cards' own, it brings the app's styles meanwhile. */
  const mounts: string[] = [];
  for (const [id, piece] of Object.entries(stored)) {
    const forPage = piece?.build?.page;
    let files: string | undefined;
    if (piece?.embedKey) {
      const { embedKey, embedPath, ...rest } = piece;
      const at = embedAt(embedKey, embedPath ?? "/", piece.id ?? id);
      if (forPage?.anyOrigin && "files" in at) {
        ({ files } = at);
      }
      media[id] = { ...rest, ...at, files };
    } else {
      media[id] = piece;
    }
    if (piece?.inPage && forPage) {
      mounts.push(
        `<script type="module" async src="${files ?? builtFilesBase(piece.id ?? id)}${forPage.mount}"></script>`
      );
    }
  }
  let pictures: unknown = {};
  try {
    pictures = row.pictures === null ? {} : JSON.parse(row.pictures);
  } catch (error) {
    // The page draws its pictures at their own sizes.
    console.warn(
      `[preview] ${row.artifactId}'s pictures don't read: ${causeOf(error)}`
    );
  }
  return `${PAGE_PRELOADS}${mounts.join("")}${scriptJson("cawco-media", media)}${scriptJson(PICTURES_TAG, pictures)}`;
};

/** What the browser is told to fetch with the document: each of its own sheets and scripts, as `Link` header values. */
const LINKS: [selector: string, attribute: string, link: string][] = [
  ['link[rel="stylesheet"][href]', "href", "rel=preload; as=style"],
  ['script[type="module"][src]', "src", "rel=modulepreload"],
  ["script[src]:not([type])", "src", "rel=preload; as=script"],
];

/** The `Link` header naming `html`'s own sheets and scripts (same origin, not the overlay's), so they load beside the document. */
const preloads = (html: string): string => {
  const found: string[] = [];
  let rewriter = new HTMLRewriter();
  for (const [selector, attribute, link] of LINKS) {
    rewriter = rewriter.on(selector, {
      element(element) {
        const at = element.getAttribute(attribute) ?? "";
        if (at.startsWith("/") && !at.startsWith("//")) {
          found.push(`<${at}>; ${link}`);
        }
      },
    });
  }
  rewriter.transform(html);
  return [...new Set(found)].join(", ");
};

/**
 * Page `artifactId`'s document from its own HTML `html`, served at
 * `pathname` under `mount` (`/`, or `/__cawco/page/<id>/`), with its row's
 * state and its overlay's tag at the overlay's key now (`overlayAt`, core
 * `keyedScriptPath`): the body, and the `Link` header naming the overlay
 * and the page's own sheets and scripts. `writeTicket`: the load's one-time
 * ticket for the page's write key (core page-writes.ts), whose key script
 * follows the overlay's tag.
 */
export const composePage = (
  artifactId: string,
  html: string,
  row: ArtifactDocumentRow,
  at: {
    embedAt: EmbedAt;
    /** Where CawCo's own files are loaded from (serve.ts `keptAt`), for `DECISION_ASSETS`. */
    hostAt: string;
    mount: string;
    overlayAt: string;
    pathname: string;
    /** The page is only shown in another's frame (core `FRAMED_PARAM`): `overlayAt` is a framed preview's script, which joins no doc, and hears the revision its faults are of. */
    framed: { revision: number } | null;
    versioned: boolean;
    writeTicket: string | null;
    /** The overlay's hash, where the page takes answers: it runs only that one (preview proxy.ts `keptOverlay`). Null for any other load. */
    integrity: string | null;
    /** Its key script stands at the ticket's own path (preview proxy.ts `InjectedAs`), as its overlay does where the one at `overlayAt` isn't CawCo's. */
    unseen: boolean;
  }
): { body: string; links: string } => {
  const written = injectOverlay(
    html,
    {
      artifact: artifactId,
      maps: row.seedMaps,
      // A program's page: its cards are the house's own (preview overlay witness.ts).
      ...(row.programHash === null ? {} : { [CARDS_DATA]: "" }),
      ...(at.framed
        ? { revision: String(at.framed.revision) }
        : { state: row.seedState }),
    },
    row.programHash ?? pageHash(html),
    { ticket: at.writeTicket ?? undefined, unseen: at.unseen }
  );
  const injected =
    at.writeTicket !== null && at.integrity !== null
      ? keptOverlay(
          written,
          at.unseen ? underLoad(at.writeTicket, OVERLAY_PATH) : OVERLAY_PATH,
          at.overlayAt,
          at.integrity
        )
      : written.replace(
          `<script src="${OVERLAY_PATH}"`,
          `<script crossorigin src="${at.overlayAt}"`
        );
  const head = programHead(row, at.embedAt);
  const page = (
    head ? injected.replace("</head>", `${head}</head>`) : injected
  ).replaceAll(`"${DECISION_ASSETS}`, `"${at.hostAt}`);
  const body =
    at.versioned || row.folderKey === null
      ? page
      : versionAssets(page, row.folderKey, at.mount, at.pathname);
  return { body, links: preloads(body) };
};
