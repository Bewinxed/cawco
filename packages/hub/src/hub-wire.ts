/** The hub's wire on every web answer it gives (core stream.ts `HUB_WIRE_HEADER`): server.ts's outermost wrap puts it there. */
import { HUB_WIRE_HEADER, WIRE_PROTOCOL } from "@cawco/core/stream";

/** `answer` with the hub's wire on it; made again where its headers can't be written (a redirect's, one another server gave). */
export const onOurWire = (answer: Response): Response => {
  try {
    answer.headers.set(HUB_WIRE_HEADER, String(WIRE_PROTOCOL));
    return answer;
  } catch (error) {
    if (!(error instanceof TypeError)) {
      throw error;
    }
    const headers = new Headers(answer.headers);
    headers.set(HUB_WIRE_HEADER, String(WIRE_PROTOCOL));
    return new Response(answer.body, {
      headers,
      status: answer.status,
      statusText: answer.statusText,
    });
  }
};
