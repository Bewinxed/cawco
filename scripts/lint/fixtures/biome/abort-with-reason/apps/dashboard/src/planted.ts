// Planted: a controller aborted with no reason, plainly and through an optional chain.
const LET_GO = new DOMException("Let go.", "AbortError");
const reading = new AbortController();
reading.abort();
(reading as AbortController | null)?.abort();
// Allowed: a reason made once.
reading.abort(LET_GO);
(reading as AbortController | null)?.abort(LET_GO);

export {};
