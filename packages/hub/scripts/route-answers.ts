/**
 * Every hub route answers a value Eden can type. Eden types a route's answer
 * from its handler's return type, so a handler that returns a `Response` or
 * `unknown` reaches every caller untyped, as does a route Elysia keeps out of
 * the hub's type (`.all()`): the dashboard, the CLI and the agent all read
 * the hub through Eden.
 *
 * openapi.ts asks this of each route the built hub answers (`hub.routes`),
 * by the answer its type gives it (`~Routes`, a response a status). A route
 * answers a Blob or text with its headers set on Elysia's `set`, a JSON value
 * as the value, and a failure with `problem()`.
 *
 * What stays a `Response` is a protocol endpoint whose client is not one of
 * ours, so Eden never reads its body: {@link PROTOCOL}, each with its
 * reason. There is no baseline. An entry that matches no route which would
 * fail otherwise fails too, so the list cannot hold a route that has since
 * been typed.
 */
import type { ts } from "typescript-json-schema";
import type { HubRoute } from "./agent-calls";

/** Protocol endpoints whose client is not ours, by `METHOD path` (`*` for a route of every method), each with why it answers a `Response`. */
const PROTOCOL: Record<string, string> = {
  "GET /git/:repo/info/refs":
    "git smart-HTTP: git's own client reads the ref advertisement streamed from git http-backend",
  "POST /git/:repo/git-upload-pack":
    "git smart-HTTP: git's own client reads the pack stream",
  "POST /git/:repo/git-receive-pack":
    "git smart-HTTP: git's own client reads the receive-pack result stream",
  "POST /git/:repo/info/lfs/objects/batch":
    "git LFS: git-lfs reads the batch answer as application/vnd.git-lfs+json",
  "GET /git/:repo/info/lfs/objects/:oid":
    "git LFS: git-lfs downloads an object, ranged (200, 206, 416)",
  "PUT /git/:repo/info/lfs/objects/:oid":
    "git LFS: git-lfs uploads an object and reads an empty 200",
  "* /mcp/cawco":
    "MCP streamable HTTP: an MCP client reads the SDK transport's JSON or SSE stream",
  "* /mcp/fleet/:name":
    "MCP streamable HTTP: an MCP client reads a fleet server's answer, proxied through the relay",
  "* /ws/browser/:instance/:artifact/api/*":
    "the neko browser proxy: neko's own web client reads its REST answers, forwarded as they came",
  "GET /api/github-sign-in/app":
    "GitHub sign-in: a browser lands on this HTML page, which posts the app manifest to GitHub",
  "GET /api/github-sign-in/app/created":
    "GitHub sign-in: GitHub redirects the browser here, and it redirects on to the install page",
  "GET /api/github-sign-in/app/installed":
    "GitHub sign-in: GitHub redirects the browser here, and it reads one plain sentence",
  "GET /api/connections/oauth/callback":
    "OAuth sign-in: a provider redirects the browser here, and it reads one plain sentence",
  "* /__cawco-preview/origin/:key/*":
    "the preview server's relay of a browser's request on a preview origin that only the hub answers (an entry, a doc's Send, picture, pictures and canvas, a shape, a fault report): the browser reads it as the hub made it, through the server, which no Eden client is",
};

/** What in an answer's type Eden cannot type, or undefined: `Response`, `unknown` or `any`, through a union, a generator or an `ElysiaStatus`. */
const untyped = (
  checker: ts.TypeChecker,
  type: ts.Type,
  depth = 0
): string | undefined => {
  if (type === checker.getAnyType()) {
    return "any";
  }
  if (type === checker.getUnknownType()) {
    return "unknown";
  }
  if (type.isUnion()) {
    return type.types
      .map((member) => untyped(checker, member, depth))
      .find(Boolean);
  }
  const name = type.symbol?.name;
  if (name === "Response") {
    return "Response";
  }
  if (
    depth < 4 &&
    "target" in type &&
    (name === "Promise" ||
      name === "AsyncGenerator" ||
      name === "Generator" ||
      name === "ElysiaStatus")
  ) {
    return checker
      .getTypeArguments(type as ts.TypeReference)
      .map((argument) => untyped(checker, argument, depth + 1))
      .find(Boolean);
  }
};

/** What the hub's type `routes` (`~Routes`: a key a path segment, then the method) says `route` answers with, by status; undefined where it holds no such route. */
const answersOf = (
  checker: ts.TypeChecker,
  routes: ts.Type,
  { method, path }: HubRoute
): ts.Type[] | undefined => {
  let at: ts.Type | undefined = routes;
  for (const key of [
    ...path.split("/").filter(Boolean),
    method.toLowerCase(),
    "response",
  ]) {
    const property: ts.Symbol | undefined = at?.getProperty(key);
    at = property && checker.getTypeOfSymbol(property);
  }
  return at?.getProperties().map((status) => checker.getTypeOfSymbol(status));
};

/** What is wrong with the answers of the hub's `routes`, typed `types`: a line a route Eden cannot type that {@link PROTOCOL} does not list, and a line an entry of it that no such route needs. */
export const untypedAnswers = (
  checker: ts.TypeChecker,
  types: ts.Type,
  routes: readonly HubRoute[]
): string[] => {
  const found = new Set<string>();
  const problems: string[] = [];
  for (const route of routes) {
    // A socket answers nothing: its frames are core's own types.
    if (route.method === "WS") {
      continue;
    }
    const answers = answersOf(checker, types, route);
    const what = answers
      ? answers.map((answer) => untyped(checker, answer)).find(Boolean)
      : "nothing the hub's type holds";
    if (!what) {
      continue;
    }
    const key = `${route.method} ${route.path}`;
    found.add(key);
    if (!(key in PROTOCOL)) {
      problems.push(
        `${key}: its handler returns ${what}, which Eden cannot type; answer a Blob or text with its headers on \`set\`, a JSON value as the value, a failure with \`problem()\``
      );
    }
  }
  for (const key of Object.keys(PROTOCOL)) {
    if (!found.has(key)) {
      problems.push(
        `${key}: listed as a protocol endpoint, but no route of that method and path answers a Response, unknown or any now; remove it from PROTOCOL (packages/hub/scripts/route-answers.ts)`
      );
    }
  }
  return problems;
};
