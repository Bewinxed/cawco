// Two shapes the dashboard never writes (its former ESLint
// no-restricted-syntax entries):
//
// - house/no-raw-duration-read: a duration token is read in its unit,
//   through motion `dur()`, never as a bare number: the built stylesheet's
//   minifier (Lightning CSS) writes `1000ms` as `1s`, so `parseFloat` of what
//   `getPropertyValue("--dur-…")` returns reads it 1000× short (Preview's wait
//   grace stood at 1ms so). motion/curves is where `dur()` reads them.
// - house/no-dimension-binding: a Svelte dimension binding is a
//   ResizeObserver that writes its state inside the delivery: what that
//   state lays out resizes boxes the delivery has passed ("ResizeObserver
//   loop completed with undelivered notifications", PaneTabs on WebKit,
//   c4313c3d8). The markup half of biome.jsonc's ResizeObserver ban
//   (aca304eaf), which reads no Svelte markup. A site that must write inside
//   the delivery says why in a `golar-ignore-next-line` comment.
// - house/no-scroll-into-view: `scrollIntoView` moves every box round its
//   element on both axes, `overflow: hidden` ones too, a page's column off
//   the foot beside its scroller among them. core bring-into-view.ts moves the
//   one axis, through the boxes a person scrolls.
// - house/no-deferred-load: the dashboard loads its libraries and components
//   with the page, by static import. A module fetched later (`import()`, a
//   lazy `import.meta.glob`) is fetched from the hub, which serves the
//   page's files: when the hub has dropped, or an update has changed the
//   chunks' hashes under an open page, the fetch fails and what it carried
//   never draws (the lost-connection wave, 575b75d567). A worker started
//   from a URL is such a fetch too. index.mjs
//   `DEFERRED_LOADS` names the files where no static import can stand.
import { eachNode } from "./model.mjs";

const DURATION_TOKEN = /^--duration-/u;
const DIMENSIONS = new Set([
  "offsetHeight",
  "offsetWidth",
  "clientHeight",
  "clientWidth",
  "contentRect",
  "contentBoxSize",
  "borderBoxSize",
  "devicePixelContentBoxSize",
]);

export function rawDurationReads(model) {
  const findings = [];
  eachNode(model, (node) => {
    const callee = node.type === "CallExpression" ? node.callee : null;
    const first = node.arguments?.[0];
    if (
      callee?.type === "MemberExpression" &&
      !callee.computed &&
      callee.property.name === "getPropertyValue" &&
      first?.type === "Literal" &&
      typeof first.value === "string" &&
      DURATION_TOKEN.test(first.value)
    ) {
      findings.push({
        start: node.start,
        end: node.end,
        message:
          "Read a duration token with dur() (lib/platform/motion/curves.svelte.ts): the built stylesheet writes `1000ms` as `1s`, so its bare number isn't milliseconds.",
      });
    }
  });
  return findings;
}

export function dimensionBindings(model) {
  const findings = [];
  eachNode(model, (node) => {
    if (node.type === "BindDirective" && DIMENSIONS.has(node.name)) {
      findings.push({
        start: node.start,
        end: node.end,
        message:
          "A dimension binding writes inside its ResizeObserver's delivery. Measure with frameObserver ($lib/platform/frame-observer): `{@attach frameSize((node) => { … })}` reads the size as it mounts and a change in the next frame, as PaneTabs' details height and ModelSection's chosen row do.",
      });
    }
  });
  return findings;
}

export function scrollIntoViews(model) {
  const findings = [];
  eachNode(model, (node) => {
    const callee = node.type === "CallExpression" ? node.callee : null;
    if (
      callee?.type === "MemberExpression" &&
      !callee.computed &&
      callee.property.name === "scrollIntoView"
    ) {
      findings.push({
        start: node.start,
        end: node.end,
        message:
          "scrollIntoView moves every box round the element, sideways too. Use bringIntoView or bringIntoStrip (core bring-into-view.ts), which move one axis.",
      });
    }
  });
  return findings;
}

/** Whether a call is `import.meta.glob(…)`. */
const isMetaGlob = (callee) =>
  callee?.type === "MemberExpression" &&
  !callee.computed &&
  callee.property.name === "glob" &&
  callee.object.type === "MetaProperty" &&
  callee.object.meta.name === "import" &&
  callee.object.property.name === "meta";

/** Whether an `import.meta.glob` options object says `eager: true`. */
const eager = (options) =>
  options?.type === "ObjectExpression" &&
  options.properties.some(
    (property) =>
      property.type === "Property" &&
      !property.computed &&
      (property.key.name ?? property.key.value) === "eager" &&
      property.value.type === "Literal" &&
      property.value.value === true
  );

/** A worker's script fetched as it starts: `?worker` or `?sharedworker` without `inline`. */
const FETCHED_WORKER = /[?&](?:shared)?worker(?![^?]*inline)/u;
const WORKERS = new Set(["Worker", "SharedWorker"]);

export function deferredLoads(model) {
  const findings = [];
  eachNode(model, (node) => {
    const lazyGlob =
      node.type === "CallExpression" &&
      isMetaGlob(node.callee) &&
      !eager(node.arguments?.[1]);
    // A worker made from a URL fetches its script as it starts; Vite's
    // `?worker&inline` import makes it from a blob of the page's own.
    const workerByUrl =
      node.type === "NewExpression" &&
      node.callee.type === "Identifier" &&
      WORKERS.has(node.callee.name);
    const fetchedWorker =
      node.type === "ImportDeclaration" &&
      FETCHED_WORKER.test(String(node.source.value));
    if (
      node.type === "ImportExpression" ||
      lazyGlob ||
      workerByUrl ||
      fetchedWorker
    ) {
      findings.push({
        start: node.start,
        end: node.end,
        message:
          "Import it statically, at the top of the module (a worker as `?worker&inline`): a module fetched later is fetched from the hub, and fails when the hub has dropped or an update changed its chunk under the page. A library that touches the browser at import is imported in a .svelte file or a client-only module, or through its server-safe entry.",
      });
    }
  });
  return findings;
}
