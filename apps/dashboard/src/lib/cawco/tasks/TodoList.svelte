<script lang="ts">
  import { bringIntoView } from "@cawco/core/bring-into-view";
  /**
   * A task's to-dos (to-do), nested as the file nests them. A tick
   * shows at once and is written behind it; a tick the hub refuses goes back
   * with its reason. A to-do's words edit in place, and any to-do can take
   * one under it. Ticking every to-do does not finish a task: checks and
   * landing do (§5.2), so nothing here moves a stage.
   */
  import { tick } from "svelte";
  import PathWords from "#lib/cawco/PathWords.svelte";
  import type { LinkedTodo, Todo } from "#lib/cawco/project-tasks.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import { Checkbox } from "#lib/components/ui/checkbox/index.js";
  import { EditTrigger } from "#lib/components/ui/edit-trigger/index.js";
  import { Input } from "#lib/components/ui/input/index.js";
  import { sectionHeadVariants } from "#lib/components/ui/section-header/index.js";
  import { IconPlus } from "#lib/icons.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import { motionOk } from "#lib/platform/motion/curves.svelte.js";
  import { scrollMotion } from "#lib/platform/motion/keyed.svelte.js";

  let {
    todos,
    ontick,
    onedit,
    onadd,
    linked = null,
  }: {
    todos: Todo[];
    /** The to-do a link named (`?todo=td-3` on the project page, a to-do's chip beside a conversation): brought into view once it is drawn, once per press, and marked until the person's next press, key or scroll. */
    linked?: LinkedTodo | null;
    ontick: (ref: string, done: boolean) => Promise<void>;
    onedit: (ref: string, text: string) => Promise<void>;
    onadd: (text: string, under?: string) => Promise<void>;
  } = $props();

  /** A to-do is named by its id, or by its place when it has none. */
  const refOf = (todo: Todo): string => todo.id ?? todo.path;

  let section = $state<HTMLElement>();
  let broughtFor: LinkedTodo | null = null;
  let marked = $state<string | null>(null);
  $effect(() => {
    if (
      !linked ||
      broughtFor === linked ||
      !todos.some((one) => refOf(one) === linked.id)
    ) {
      return;
    }
    broughtFor = linked;
    const ref = linked.id;
    tick().then(() => {
      const row = section?.querySelector(`[data-todo="${CSS.escape(ref)}"]`);
      if (row) {
        bringIntoView(row, {
          at: "third",
          behavior: scrollMotion(motionOk.current),
        });
      }
      marked = ref;
    });
  });
  // Marked until the person's next press, key or scroll, as a transcript's
  // row a search opened at is (record-seek `letGo`): timed from the press,
  // the mark was over by the time the sheet had risen and scrolled to it.
  $effect(() => {
    if (marked === null) {
      return;
    }
    const letGo = () => {
      marked = null;
    };
    const acts = ["pointerdown", "keydown", "wheel"] as const;
    for (const act of acts) {
      document.addEventListener(act, letGo, { capture: true, passive: true });
    }
    return () => {
      for (const act of acts) {
        document.removeEventListener(act, letGo, { capture: true });
      }
    };
  });

  /** Ticks shown before the hub has written them, by ref. */
  let ticking = $state<Record<string, boolean>>({});
  let editing = $state<string | null>(null);
  let editText = $state("");
  /** Where a new to-do goes: `""` at the foot, a ref under that to-do. */
  let addingUnder = $state<string | null>(null);
  let addText = $state("");
  let busy = $state(false);
  let problem = $state<string | null>(null);

  const done = $derived(
    todos.filter((todo) => ticking[refOf(todo)] ?? todo.done).length
  );

  const say = (error: unknown) => {
    problem = failureWords(error);
  };

  async function toggle(todo: Todo, next: boolean) {
    const ref = refOf(todo);
    ticking[ref] = next;
    problem = null;
    try {
      await ontick(ref, next);
    } catch (error) {
      say(error);
    } finally {
      delete ticking[ref];
    }
  }

  async function saveEdit(todo: Todo) {
    const text = editText.trim();
    if (!text || text === todo.text) {
      editing = null;
      return;
    }
    busy = true;
    problem = null;
    try {
      await onedit(refOf(todo), text);
      editing = null;
    } catch (error) {
      say(error);
    } finally {
      busy = false;
    }
  }

  async function add(event: SubmitEvent) {
    event.preventDefault();
    const text = addText.trim();
    if (!text || busy) {
      return;
    }
    busy = true;
    problem = null;
    try {
      await onadd(text, addingUnder || undefined);
      addText = "";
      if (addingUnder) {
        addingUnder = null;
      }
    } catch (error) {
      say(error);
    } finally {
      busy = false;
    }
  }

  /** The field a click just opened takes the keys at once. */
  function focusOnMount(node: HTMLElement) {
    const field = node.querySelector("input");
    if (field) {
      field.focus();
    } else {
      tick().then(() => node.querySelector("input")?.focus());
    }
  }
</script>

{#snippet row(todo: Todo)}
  {const ref = $derived(refOf(todo))}
  {const checked = $derived(ticking[ref] ?? todo.done)}
  <li
    data-slot="todo"
    data-todo={ref}
    data-linked={marked === ref || undefined}
    class="group flex items-center gap-items min-h-control-md row-inset row-steps-by-depth rounded-sm transition-[background-color] duration-(--duration-base) ease-out data-linked:bg-ui"
    style:--depth={todo.depth}
  >
    <Checkbox
      aria-label={todo.text}
      {checked}
      onCheckedChange={(next) => toggle(todo, next)}
    />
    {#if editing === ref}
      <form
        class="flex-auto"
        onsubmit={(event) => {
          event.preventDefault();
          saveEdit(todo);
        }}
        {@attach focusOnMount}
      >
        <Input
          aria-label="To-do"
          autocomplete="off"
          text="label"
          disabled={busy}
          onblur={() => saveEdit(todo)}
          onkeydown={(event) => {
            if (event.key === "Escape") {
              event.stopPropagation();
              editing = null;
            }
          }}
          bind:value={editText}
        />
      </form>
    {:else}
      <EditTrigger
        data-slot="text"
        look="todo"
        data-done={checked ? "" : undefined}
        onclick={() => {
          editing = ref;
          editText = todo.text;
        }}
        title="Edit this to-do"
      >
        <span><PathWords text={todo.text} /></span>
        {#if todo.promoted}
          <span class="flex-none type-code text-tx-2">→ {todo.promoted}</span>
        {/if}
      </EditTrigger>
      <Button
        aria-label="Add a to-do under “{todo.text}”"
        class="flex-none"
        reveal="row-hover"
        tone="muted"
        onclick={() => {
          addingUnder = ref;
          addText = "";
        }}
        size="icon-xs"
        variant="ghost"
      >
        <IconPlus />
      </Button>
    {/if}
  </li>
  {#if addingUnder === ref}
    <li class="px-inset">{@render addForm(ref, todo.depth + 1)}</li>
  {/if}
{/snippet}

{#snippet addForm(under: string, depth: number)}
  <form
    data-slot="add"
    class="flex items-center gap-items min-h-control-md ps-(--indent)"
    onsubmit={add}
    style:--depth={depth}
    style:--indent="calc(var(--depth, 0) * var(--spacing-icon-text))"
    {@attach under ? focusOnMount : undefined}
  >
    <Input
      aria-label={under ? `Add a to-do under ${under}` : "Add a to-do"}
      autocomplete="off"
      class="flex-auto"
      text="label"
      onfocus={() => {
        if (!under) {
          addingUnder = "";
        }
      }}
      oninput={(event) => {
        addingUnder = under;
        addText = event.currentTarget.value;
      }}
      onkeydown={(event) => {
        if (event.key === "Escape" && under) {
          event.stopPropagation();
          addingUnder = null;
          addText = "";
        }
      }}
      placeholder={under ? "A step of it" : "Add a to-do"}
      value={addingUnder === under ? addText : ""}
    />
    <Button
      aria-label="Add to-do"
      disabled={!(addingUnder === under && addText.trim())}
      size="icon"
      type="submit"
      variant="ghost"
    >
      <IconPlus />
    </Button>
  </form>
{/snippet}

<section class="flex flex-col gap-items" bind:this={section}>
  <h3 class={sectionHeadVariants({ inset: "flush" })}>
    To-dos
    {#if todos.length > 0}
      <span data-num data-slot="count" class="num ms-auto type-meta text-tx-2"
        >{done}/{todos.length}</span
      >
    {/if}
  </h3>
  {#if problem}
    <p class="type-meta text-danger" role="alert">{problem}</p>
  {/if}
  {#if todos.length > 0}
    <!-- Out to the surface's edges, so a lit row's fill has its room round the
         checkbox and the +, which stand on the pane's column. -->
    <ul class="-mx-inset my-0 flex list-none flex-col p-0">
      {#each todos as todo (todo.path)}
        {@render row(todo)}
      {/each}
    </ul>
  {:else}
    <p data-slot="todo-list-empty" class="type-body text-tx-2">
      Break the task into steps here; a session working on it ticks them as it
      goes.
    </p>
  {/if}
  {@render addForm("", 0)}
</section>
