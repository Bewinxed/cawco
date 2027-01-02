import {
  ERROR_REPORT_BYTES,
  type PageFaultReport,
} from "@cawco/core/page-faults";
import { Elysia, ElysiaStatus, ParseError, problem, status, t } from "elysia";
import { pressTimingsRoutes } from "./press-timings";

/** Where the dashboard sends its errors, on its own origin (dashboard lib/platform/error-report.ts). */
const DASHBOARD_ERRORS_PATH = "/api/dashboard-errors";

const faultText = t.String();
const faultPlace = t.Union([t.Integer({ minimum: 0 }), t.Null()]);

/** A page's fault (core page-faults.ts), as the preview overlay reports it. */
const faultBody = t.Object({
  artifact: t.String({ minLength: 1 }),
  build: t.Optional(t.String({ minLength: 1 })),
  revision: t.Integer({ minimum: 0 }),
  fault: t.Union([
    t.Object({
      kind: t.Literal("dial"),
      control: faultText,
      panel: faultText,
      path: faultText,
    }),
    t.Object({
      kind: t.Literal("error"),
      column: faultPlace,
      file: t.Union([faultText, t.Null()]),
      line: faultPlace,
      message: faultText,
      source: t.Union([faultText, t.Null()]),
      stories: t.Optional(t.Array(faultText)),
    }),
    t.Object({
      kind: t.Literal("asset"),
      element: faultText,
      url: faultText,
    }),
  ]),
});

/**
 * Who keeps the fault a request's report names, by the request the route
 * handles: a report on a preview origin ({@link takeErrorReport}) names one
 * of its artifacts; the dashboard's own names none, and nothing keeps it.
 */
const faultKeepers = new WeakMap<Request, (report: PageFaultReport) => void>();

/**
 * Bounded telemetry ingestion: the journal is the record of every report,
 * and a page's fault (`fault`, the preview overlay's) is also kept with its
 * artifact for `artifact_read` by whoever handed the request in. A press's
 * timing (press-timings.ts) goes to the journal the same way, taken here
 * with the errors: one more plugin in the server's list ran its type past
 * TypeScript's instantiation depth (TS2589).
 */
export const dashboardErrorsRoutes = () =>
  new Elysia().use(pressTimingsRoutes()).post(
    DASHBOARD_ERRORS_PATH,
    {
      error: ({ error }) => {
        // Elysia wraps custom-parser exceptions; retain our explicit refusal statuses.
        if (
          error instanceof ParseError &&
          error.cause instanceof ElysiaStatus
        ) {
          if (error.cause.status === 413) {
            return problem(413, {
              code: "dashboard-error-report-too",
              detail: "Dashboard error report is too large",
            });
          }
          if (error.cause.status === 415) {
            return problem(415, {
              code: "dashboard-errors-require-application",
              detail: "Dashboard errors require application/json",
            });
          }
        }
      },
      body: t.Object({
        message: t.String(),
        stack: t.String(),
        path: t.String({ minLength: 1, pattern: "^/" }),
        sessionId: t.Union([t.String(), t.Null()]),
        version: t.String({ minLength: 1 }),
        userAgent: t.String(),
        fault: t.Optional(faultBody),
      }),
      parse: [
        async ({ request }) => {
          if (
            request.headers.get("content-type")?.split(";")[0].trim() !==
            "application/json"
          ) {
            throw problem(415, {
              code: "dashboard-errors-require-application",
              detail: "Dashboard errors require application/json",
            });
          }
          if (
            Number(request.headers.get("content-length")) > ERROR_REPORT_BYTES
          ) {
            throw problem(413, {
              code: "dashboard-error-report-too",
              detail: "Dashboard error report is too large",
            });
          }
          const reader = request.body?.getReader();
          if (!reader) {
            return null;
          }
          let size = 0;
          let text = "";
          const decoder = new TextDecoder();
          try {
            for (;;) {
              const { done, value } = await reader.read();
              if (done) {
                break;
              }
              size += value.byteLength;
              if (size > ERROR_REPORT_BYTES) {
                await reader.cancel();
                throw problem(413, {
                  code: "dashboard-error-report-too",
                  detail: "Dashboard error report is too large",
                });
              }
              text += decoder.decode(value, { stream: true });
            }
          } finally {
            reader.releaseLock();
          }
          return JSON.parse(text + decoder.decode());
        },
        "json",
      ],
    },
    ({ body, request }) => {
      // JSON escaping keeps even multiline stacks and messages on one journal line.
      console.warn(`dashboard error: ${JSON.stringify(body)}`);
      if (body.fault) {
        faultKeepers.get(request)?.(body.fault);
      }
      return status(204);
    }
  );

const errorLog = dashboardErrorsRoutes();

/**
 * A page's error report on a preview origin (core `PREVIEW_ERRORS_PATH`: a
 * decision page's host, and the preview overlay in every page it runs in):
 * taken exactly as the dashboard's is, by the same route, so both land in
 * the journal alike. A report that names a fault of its artifact (core
 * page-faults.ts) goes to `keep` as well.
 */
export const takeErrorReport = (
  request: Request,
  keep: (report: PageFaultReport) => void
): Promise<Response> => {
  const taken = new Request(
    new URL(DASHBOARD_ERRORS_PATH, request.url),
    request
  );
  faultKeepers.set(taken, keep);
  return errorLog.handle(taken);
};
