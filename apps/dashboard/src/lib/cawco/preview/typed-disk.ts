/** The dashboard's worker that writes what is typed on a page to this device's disk (typed-keepers.ts). */
import { type FromDisk, type ToDisk, typedKeepers } from "./typed-keepers";

/** What the worker says back: `up`, that it runs, before anything else. */
export type FromTypedDisk = FromDisk | { up: true };

const page = globalThis as unknown as {
  onmessage: ((event: MessageEvent<ToDisk>) => void) | null;
  postMessage: (message: FromTypedDisk) => void;
};

const told = typedKeepers((said) => page.postMessage(said));
page.onmessage = ({ data, ports: [port] }) => told(data, port);
page.postMessage({ up: true });
