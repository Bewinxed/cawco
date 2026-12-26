<!--
  Renders an OpenUI Lang program with a component library, running its
  Query() tools: a Svelte 5 binding over `@openuidev/lang-core`'s runtime,
  written to the behaviour of react-lang 1.0.0's Renderer
  (`useOpenUIState`): the streaming parser, the store holding `$bindings`,
  the query manager calling a tool provider, `evaluateRoot` resolving every
  prop to a value, then each element drawn by its library component inside
  its own error boundary (fault/FaultBoundary), which draws its fault face
  in its place: a line naming it, or a card's face where the host says it
  is a card (`cardOf`). `@openuidev/svelte-lang` 0.4.1's Renderer runs no Query() tools
  (it has no `toolProvider` and draws props unevaluated), which is why
  this exists; it depends on nothing but lang-core and Svelte, so it
  can be offered upstream as that package's tool support.

  Bare programs only: OpenUI Cloud's message framing and its scripts
  section (code the host would run) are not read. No actions or form state:
  a component reads its props and renders children through `renderNode`.
-->
<script lang="ts" module>
  import type {
    ElementNode,
    EvaluationContext,
    Library,
    OpenUIError,
    ParseResult,
    QueryManager,
    QuerySnapshot,
    ToolProvider,
  } from "@openuidev/lang-core";
  import type { Component, Snippet } from "svelte";

  /** What every component of the library is given. */
  export interface OpenUIRenderProps<P = Record<string, unknown>> {
    props: P;
    /** Draws any value a prop holds: an element, an array, a primitive. */
    renderNode: Snippet<[unknown]>;
    /** The statement the element came from (`header = …`); none for an inline one. */
    statementId?: string;
  }
  // biome-ignore lint/suspicious/noExplicitAny: a library holds components of every prop shape
  export type OpenUIComponent = Component<OpenUIRenderProps<any>>;
  type OpenUILibrary = Library<OpenUIComponent>;

  /** Query()'s tools: a plain object of async functions by tool name. */
  export type OpenUIToolProvider = Record<
    string,
    (args: Record<string, unknown>) => Promise<unknown>
  >;

  /** A form field's stored `{ value, componentType }`, read as its value. */
  const unwrap = (value: unknown): unknown =>
    value &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    "value" in value
      ? value.value
      : value;

  const isElement = (value: unknown): value is ElementNode =>
    typeof value === "object" &&
    value !== null &&
    "type" in value &&
    value.type === "element";

  /** Reads its arguments, and nothing more: what a derived or an effect also re-runs on. */
  const dependsOn = (..._values: unknown[]): void => undefined;

  const EMPTY_QUERIES: QuerySnapshot = {
    __openui_loading: [],
    __openui_refetching: [],
    __openui_errors: [],
  };
</script>

<script lang="ts">
  import { regionFaultWords } from "@cawco/core/words/region-fault";
  import {
    createQueryManager,
    createStore,
    createStreamingParser,
    evaluate,
    evaluateRoot,
    ToolNotFoundError,
  } from "@openuidev/lang-core";
  import { untrack } from "svelte";
  import { reportError } from "#lib/platform/error-report.js";
  import type { FaultCaw } from "../../fault/caw";
  import FaultBoundary from "../../fault/FaultBoundary.svelte";

  let {
    response,
    library,
    label,
    isStreaming = false,
    toolProvider = null,
    class: className,
    waiting = $bindable(false),
    caw,
    cardOf = () => null,
    onParseResult,
    onError,
  }: {
    /** The program: openui-lang text. */
    response: string | null;
    library: OpenUILibrary;
    /** What it draws, as its console names it when something throws: `decision page "…" (/__cawco/page/<id>/)`, `view "…"`. */
    label: string;
    /** The text is still arriving: queries wait for it to end. */
    isStreaming?: boolean;
    toolProvider?: OpenUIToolProvider | null;
    class?: string;
    /**
     * A Query has not answered once yet, so what the program draws holds its
     * defaults, never its data: a host that must not show them binds it and
     * stands its skeleton over the program while it is true.
     */
    waiting?: boolean;
    /** Caw as the host's bundle draws him, on an element's fault face (fault/caw.ts). */
    caw: FaultCaw;
    /**
     * An element that fails as a card (a decision page's Decision): what its
     * face calls it and the question it names. Every other element fails as
     * a line naming its component.
     */
    cardOf?: (node: ElementNode) => { what: string; question: string } | null;
    /** The raw parse (props still as AST), each time it changes. */
    onParseResult?: (result: ParseResult | null) => void;
    /** Every error the parser, the evaluation, a render or a tool reported; [] once all are gone. */
    onError?: (errors: OpenUIError[]) => void;
  } = $props();

  // ─── The tool provider: one identity, reading the latest prop per call ───
  const provider: ToolProvider = {
    async callTool(toolName, args) {
      const current = toolProvider;
      if (current === null || current === undefined) {
        throw new Error("[openui] toolProvider is null");
      }
      const fn = current[toolName];
      if (!fn) {
        throw new ToolNotFoundError(toolName, Object.keys(current));
      }
      return await fn(args);
    },
  };
  const hasProvider = $derived(
    toolProvider !== null && toolProvider !== undefined
  );

  // ─── What throws: logged whole, once, naming where ───
  /** What a throw says in one line. */
  const said = (error: unknown) =>
    error instanceof Error ? error.message : String(error);
  /** The errors made from a throw: each was logged whole, so the reporter's one-line warning leaves it out. */
  const thrownErrors = new WeakSet<OpenUIError>();
  /** Each throw logged so far, by where and its message: a throw a re-run repeats is logged once. */
  const loggedThrows = new Set<string>();
  /**
   * A throw at `where` ("Decision bar", "the parser"), logged with its own
   * stack, the throw site, and the program's name, and sent to the hub's
   * error log (error-report.ts). Under SvelteKit a boundary is handed the
   * error its `handleError` made of the throw (hooks.client.ts), which has
   * logged and sent the throw whole just before: that line is pointed to
   * instead of logging the stand-in.
   */
  function logThrown(where: string, error: unknown) {
    const key = `${where}\n${said(error)}`;
    if (loggedThrows.has(key)) {
      return;
    }
    // @kept said once, whoever asks again: no answer is made of it
    loggedThrows.add(key);
    if (error instanceof Error) {
      console.error(`[openui] ${where} in ${label} threw:`, error);
      reportError(error, { about: `${where} in ${label}` });
    } else {
      console.error(`[openui] ${where} in ${label} threw the error above`);
    }
  }
  /** An error the renderer made from a throw at `where`: the throw logged whole, the error kept out of the one-line warnings. */
  function fromThrow(
    where: string,
    thrown: unknown,
    error: OpenUIError
  ): OpenUIError {
    logThrown(where, thrown);
    // @kept a mark on this one error, which no answer reads
    thrownErrors.add(error);
    return error;
  }

  // ─── Parser ───
  const schema = $derived(library.toJSONSchema());
  const parser = $derived(createStreamingParser(schema, library.root));
  const functions = $derived(
    Object.fromEntries(
      Object.entries(schema.functions ?? {}).flatMap(([name, spec]) => {
        const fn = library.functions?.[name]?.fn;
        return fn ? [[name, { ...spec, fn }]] : [];
      })
    )
  );

  /** The program as read, or the throw that stopped the read. */
  interface Reading {
    crash: OpenUIError | null;
    result: ParseResult | null;
  }
  // @kept the parser holds the text it was last given: the same text reads the same
  const reading = $derived.by((): Reading => {
    if (!response) {
      return { crash: null, result: null };
    }
    try {
      return { crash: null, result: parser.set(response, !isStreaming) };
    } catch (error) {
      const crash = fromThrow("the parser", error, {
        source: "parser",
        code: "parse-exception",
        message: `Parser crashed: ${said(error)}`,
        hint: "The response may contain syntax the parser cannot handle",
      });
      return { crash, result: null };
    }
  });
  const result = $derived(reading.result);
  $effect(() => {
    onParseResult?.(result);
  });

  // ─── Store and query manager ───
  const store = createStore();
  $effect(() => () => store.dispose());
  const queries = $derived<QueryManager>(
    createQueryManager(hasProvider ? provider : null)
  );
  $effect(() => {
    const manager = queries;
    manager.activate();
    return () => manager.dispose();
  });

  let storeSnapshot = $state.raw(store.getSnapshot());
  $effect(() =>
    store.subscribe(() => {
      storeSnapshot = store.getSnapshot();
    })
  );
  let querySnapshot = $state.raw<QuerySnapshot>(EMPTY_QUERIES);
  $effect(() => {
    const manager = queries;
    querySnapshot = manager.getSnapshot();
    return manager.subscribe(() => {
      querySnapshot = manager.getSnapshot();
    });
  });

  // `$state` defaults the program declares, set once per declaration set.
  let declared = "";
  $effect(() => {
    const declarations = result?.stateDeclarations;
    if (!declarations) {
      return;
    }
    const key = JSON.stringify(declarations);
    if (key !== declared) {
      declared = key;
      untrack(() => store.initialize(declarations, {}));
    }
  });

  const context = $derived<EvaluationContext>({
    getState: (name) => unwrap(store.get(name)),
    resolveRef: (name) =>
      queries.getMutationResult(name) ?? queries.getResult(name),
    functions,
    actions: schema.actions,
  });

  // ─── Queries and mutations, once the program has arrived ───
  $effect(() => {
    if (isStreaming) {
      return;
    }
    const statements = result?.queryStatements ?? [];
    const ctx = context;
    const snapshot = storeSnapshot;
    const manager = queries;
    untrack(() => {
      manager.evaluateQueries(
        statements.map((statement) => {
          const deps = Object.fromEntries(
            (statement.deps ?? []).map((ref) => [ref, snapshot[ref]])
          );
          const tool = statement.toolAST && evaluate(statement.toolAST, ctx);
          const refresh =
            statement.refreshAST && evaluate(statement.refreshAST, ctx);
          return {
            statementId: statement.statementId,
            toolName: typeof tool === "string" ? tool : "",
            args: statement.argsAST ? evaluate(statement.argsAST, ctx) : null,
            defaults: statement.defaultsAST
              ? evaluate(statement.defaultsAST, ctx)
              : null,
            refreshInterval: typeof refresh === "number" ? refresh : undefined,
            deps: Object.keys(deps).length > 0 ? deps : undefined,
            complete: statement.complete,
          };
        })
      );
    });
  });
  $effect(() => {
    if (isStreaming) {
      return;
    }
    const statements = result?.mutationStatements ?? [];
    const ctx = context;
    const manager = queries;
    untrack(() =>
      manager.registerMutations(
        statements.map((statement) => {
          const tool = statement.toolAST && evaluate(statement.toolAST, ctx);
          return {
            statementId: statement.statementId,
            toolName: typeof tool === "string" ? tool : "",
          };
        })
      )
    );
  });

  // ─── Every prop evaluated, again whenever the store or a query moves ───
  /** The program's root with its props evaluated, and what went wrong on the way. */
  interface Evaluation {
    errors: OpenUIError[];
    root: ElementNode | null;
  }
  const evaluation = $derived.by((): Evaluation => {
    dependsOn(storeSnapshot, querySnapshot);
    if (!(result?.root || result?.rootExpression)) {
      return { errors: [], root: result?.root ?? null };
    }
    const errors: OpenUIError[] = [];
    try {
      const root = evaluateRoot(result, {
        ctx: context,
        library,
        store,
        errors,
      });
      return { errors, root };
    } catch (error) {
      const thrown = fromThrow("the props' evaluation", error, {
        source: "runtime",
        code: "runtime-error",
        message: `Prop evaluation failed: ${said(error)}`,
      });
      return { errors: [...errors, thrown], root: result.root };
    }
  });
  const evaluated = $derived(evaluation.root);

  // ─── A component that throws: reported, and tried again with the next props ───
  /**
   * Each element's nearest named statement, itself where it has one
   * ("Decision bad"): an inline element that throws (a Badge in a card's
   * media) is named by the card it stands in.
   */
  const owners = $derived.by(() => {
    const named = new WeakMap<ElementNode, string>();
    const walk = (value: unknown, owner: string) => {
      if (Array.isArray(value)) {
        for (const item of value) {
          walk(item, owner);
        }
        return;
      }
      if (!isElement(value)) {
        return;
      }
      const own = value.statementId
        ? `${value.typeName} ${value.statementId}`
        : owner;
      named.set(value, own);
      for (const prop of Object.values(value.props)) {
        walk(prop, own);
      }
    };
    walk(evaluated, "");
    return named;
  });
  /** Where an element stands, as its throw is logged: its own statement, else the inline piece in its nearest named one. */
  const placeOf = (node: ElementNode): string => {
    if (node.statementId) {
      return `${node.typeName} ${node.statementId}`;
    }
    const owner = owners.get(node);
    return owner
      ? `an inline ${node.typeName} in ${owner}`
      : `an inline ${node.typeName}`;
  };
  let renderErrors: OpenUIError[] = [];
  let renderFailures = $state(0);
  let retries: (() => void)[] = [];
  function renderFailed(node: ElementNode, error: unknown, reset: () => void) {
    retries.push(reset);
    if (isStreaming) {
      return;
    }
    const component = node.typeName;
    renderErrors.push(
      fromThrow(placeOf(node), error, {
        source: "runtime",
        code: "render-error",
        component,
        statementId: node.statementId,
        message: `Component ${component} render failed: ${said(error)}`,
      })
    );
    renderFailures += 1;
  }
  $effect(() => {
    dependsOn(evaluated);
    untrack(() => {
      const again = retries;
      retries = [];
      for (const reset of again) {
        reset();
      }
    });
  });

  // ─── Errors: the parser's, the evaluation's, the renders' and the tools' ───
  let reported = "";
  $effect(() => {
    dependsOn(renderFailures, evaluation);
    const { crash, result: parsed } = reading;
    const tools = querySnapshot.__openui_errors ?? [];
    if (isStreaming) {
      if (reported !== "") {
        reported = "";
        untrack(() => onError?.([]));
      }
      return;
    }
    const errors: OpenUIError[] = [];
    if (crash) {
      errors.push(crash);
    }
    if (response && !parsed?.meta.statementCount && !crash) {
      errors.push({
        source: "parser",
        code: "parse-failed",
        message: "Response could not be parsed as valid openui-lang",
        hint: `The entire response must be valid openui-lang code starting with root = ${library.root ?? "Root"}(...)`,
      });
    }
    for (const error of parsed?.meta.errors ?? []) {
      errors.push({ source: "parser", ...error });
    }
    errors.push(...evaluation.errors, ...renderErrors, ...tools);
    renderErrors = [];
    const key = JSON.stringify(errors);
    if (key === reported) {
      return;
    }
    reported = key;
    untrack(() => {
      if (onError) {
        onError(errors);
      } else {
        for (const error of errors.filter((one) => !thrownErrors.has(one))) {
          console.warn(
            `[openui] ${error.source}/${error.code}: ${error.message}`
          );
        }
      }
    });
  });

  const loading = $derived(querySnapshot.__openui_loading.length > 0);
  /**
   * A Query has not answered once yet: the manager has no entry for it, or
   * it is loading for the first time (loading, and not a refetch).
   */
  const unanswered = $derived(
    (result?.queryStatements ?? []).some(
      ({ statementId }) =>
        !(statementId in querySnapshot) ||
        (querySnapshot.__openui_loading.includes(statementId) &&
          !querySnapshot.__openui_refetching.includes(statementId))
    )
  );
  $effect.pre(() => {
    waiting = unanswered;
  });
</script>

{#snippet renderNode(value: unknown)}
  {#if value === null || value === undefined}
    <!-- nothing -->
  {:else if typeof value === "string"}
    {value}
  {:else if typeof value === "number" || typeof value === "boolean"}
    {String(value)}
  {:else if Array.isArray(value)}
    {#each value as item, index (index)}
      {@render renderNode(item)}
    {/each}
  {:else if isElement(value)}
    {@render element(value)}
  {/if}
{/snippet}

{#snippet element(node: ElementNode)}
  {const Comp = $derived(library.components[node.typeName]?.component)}
  {#if Comp}
    {const card = $derived(cardOf(node))}
    <!-- Its throw is logged whole (`logThrown`) and reported; its fault face
         stands in its place, its error the element's, never the route's. -->
    <FaultBoundary
      {caw}
      face={card ? "card" : "line"}
      onerror={(error, reset) => renderFailed(node, error, reset)}
      question={card?.question}
      what={card?.what ?? regionFaultWords.element(node.typeName)}
    >
      <Comp props={node.props} {renderNode} statementId={node.statementId} />
    </FaultBoundary>
  {/if}
{/snippet}

{#if evaluated}
  <div
    data-open-ui-renderer-class={className}
    aria-busy={loading}
    class={className}
    data-query-loading={loading ? "" : undefined}
  >
    {@render element(evaluated)}
  </div>
{/if}
