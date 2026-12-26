/**
 * A file the reader attached that is neither a picture nor text goes to the
 * hub's file store as soon as it is attached (`POST /api/files`), and the
 * send carries the reference the hub answers. An XHR rather than `fetch`,
 * because only it says how far an upload has gone.
 */

import type { FileAttachment } from "@cawco/core/attachments";
import { PAGE_KEY_HEADER } from "@cawco/core/page-key";
import { HUB_WIRE_HEADER } from "@cawco/core/stream";
import { hubPath } from "@cawco/hub/client";
import { z } from "zod";
import { hub } from "#lib/platform/hub.js";
import {
  answerOf,
  fromHub,
  HUB_UNREACHABLE,
  HUB_UNREACHABLE_HEADER,
  HubUnreachable,
  hubData,
  refusedOrUnreached,
} from "#lib/platform/hub-read.js";
import { pageKey } from "#lib/platform/page-key.js";

export function uploadFile(
  blob: Blob,
  name: string,
  onprogress: (fraction: number) => void
): Promise<FileAttachment> {
  return new Promise((resolve, reject) => {
    // Its bytes as they are, which no JSON body holds: the route reads the
    // request whole (hub server.ts `POST /api/files`).
    const request = new XMLHttpRequest();
    request.open("POST", hubPath(hub.api.files));
    request.setRequestHeader(
      "Content-Type",
      blob.type || "application/octet-stream"
    );
    request.setRequestHeader("X-File-Name", encodeURIComponent(name));
    const key = pageKey();
    if (key !== null) {
      request.setRequestHeader(PAGE_KEY_HEADER, key);
    }
    // Text, so a refusal keeps the hub's own words ("Files up to 100 MB.").
    request.responseType = "text";
    request.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onprogress(event.loaded / event.total);
      }
    };
    request.onload = () => {
      // The answer read as every other is (hub-read `answerOf`): a refusal
      // in the hub's words with their status, never its body as it came.
      const answer = new Response(request.responseText, {
        status: request.status,
        headers: {
          "content-type": request.getResponseHeader("content-type") ?? "",
          ...Object.fromEntries(
            [HUB_UNREACHABLE_HEADER, HUB_WIRE_HEADER].flatMap((header) => {
              const said = request.getResponseHeader(header);
              return said === null ? [] : [[header, said]];
            })
          ),
        },
      });
      hubData(answerOf(fromHub(answer)), refusedOrUnreached)
        .then((stored) => {
          const { ref, size, mediaType } = z
            .object({
              ref: z.string(),
              size: z.number(),
              mediaType: z.string(),
            })
            .parse(stored);
          resolve({ kind: "file", name, ref, size, mediaType });
        })
        .catch(reject);
    };
    request.onerror = () => reject(new HubUnreachable(HUB_UNREACHABLE));
    request.send(blob);
  });
}
