/**
 * Whether a frame off the hub's dashboard socket refuses the one request sent
 * under `requestId`, and in what words: the refusal the hub answers a request
 * with carries its id (hub registry.ts `refusalFrame`), and so does a
 * machine's failed answer to it (`control_result`). Every other frame on the
 * socket, the board and its machines' own reports among them, says nothing
 * of the request, whatever words are in it.
 */
export function refusalOf(text: string, requestId: string): string | undefined {
  let frame: {
    payload?: { error?: string; kind?: string; message?: string; ok?: boolean };
    requestId?: string;
  };
  try {
    frame = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (frame.requestId !== requestId) {
    return undefined;
  }
  const { payload } = frame;
  if (payload?.kind === "error") {
    return payload.message ?? text;
  }
  return payload?.kind === "control_result" && payload.ok === false
    ? (payload.error ?? text)
    : undefined;
}
