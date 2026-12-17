/**
 * A width's document's packs made its modules (packs.ts), in a worker of
 * the document's own: each pack fetched, each module's slice of it given a
 * `blob:` address, and the import map that says which is whose. Off the
 * page's thread, for each address is a wait on the browser in Chromium
 * (`createObjectURL` is a synchronous call to its main process there,
 * 0.17 ms each, 1,644 of them for a dashboard graph; WebKit's are free).
 *
 * The addresses live as long as this worker does: the document ends it once
 * it has loaded all of them (packs.ts `lettingGo`), and the packs' text goes
 * with it.
 */
import { PACKED_NAME, type PackPlan } from "@cawco/core/stage";

/** Where a module's source map is asked for under the page's key (host.ts `MAP_AT`). */
const MAP_AT = "/@cawco-map";

/** The import map for `plan`, its document at `origin`, once every pack is in. */
async function importsOf(
  plan: PackPlan,
  origin: string
): Promise<Record<string, string>> {
  const imports: Record<string, string> = {};
  const addressOf = (address: string) => `${origin}${plan.at}${address}`;
  for (const address of plan.outside) {
    imports[`${PACKED_NAME}${address}`] = addressOf(address);
  }
  await Promise.all(
    plan.packs.map(async (pack) => {
      // A pack the stage holds no more (an edit since the document was served), or that never came: its modules are asked for one by one.
      const body = await fetch(`${origin}${pack.at}`).then(
        (answer) => (answer.ok ? answer.blob() : null),
        () => null
      );
      let from = 0;
      for (const [address, bytes, readsUrl] of pack.modules) {
        const own = addressOf(address);
        const code = body?.slice(from, from + bytes);
        from += bytes;
        const at = code
          ? URL.createObjectURL(
              new Blob(
                [
                  readsUrl ? `import.meta.url=${JSON.stringify(own)};` : "",
                  code,
                  // Its place in a stack, and in DevTools, is its own address.
                  `//# sourceURL=${own}\n//# sourceMappingURL=${origin}${plan.at}${MAP_AT}${address}`,
                ],
                { type: "text/javascript" }
              )
            )
          : own;
        imports[own] = at;
        imports[`${PACKED_NAME}${address}`] = at;
      }
    })
  );
  return imports;
}

addEventListener("message", (event: MessageEvent<[string, string]>) => {
  const [plan, origin] = event.data;
  importsOf(JSON.parse(plan), origin).then(
    (imports) => postMessage(JSON.stringify({ imports })),
    (error: unknown) => {
      // The document hears it as the worker's own error.
      setTimeout(() => {
        throw error;
      });
    }
  );
});
