import { getContext, setContext } from "svelte";
import { SvelteSet } from "svelte/reactivity";

/** What a group is given by its root: its props, read live. */
export interface OptionGroupProps {
  disabled: () => boolean;
  /** How the options stand (option-group.svelte `optionGroupVariants`). */
  layout: () => "chips" | "grid" | "list" | "tiles";
  multiple: () => boolean;
  /** A record of a pick already made: no press changes it. */
  readonly: () => boolean;
  /** Writes the chosen set back to the root's `value`. */
  setValue: (value: string[]) => void;
  value: () => string[];
}

/**
 * One option group's shared state: what is chosen, and which option holds
 * the group's one tab stop. Roles and keys follow Base UI's Radio Group and
 * Checkbox Group and WAI-ARIA APG's radio pattern; option-group.svelte
 * names them.
 */
export class OptionGroupState {
  readonly #props: OptionGroupProps;
  /** The option focus last stood on, which keeps the tab stop. */
  active = $state<string | null>(null);
  /** The options drawn, each its own entry: one leaving never takes out another of the same value. */
  readonly #drawn = new SvelteSet<{ value: string }>();
  /** Every option's value, in the order the options were drawn. */
  readonly options = $derived(Array.from(this.#drawn, (one) => one.value));
  readonly multiple = $derived.by(() => this.#props.multiple());
  readonly disabled = $derived.by(() => this.#props.disabled());
  readonly readonly = $derived.by(() => this.#props.readonly());
  readonly layout = $derived.by(() => this.#props.layout());
  readonly value = $derived.by(() => this.#props.value());
  /** The tab stop: the option focus last stood on, else the first chosen, else the first. */
  readonly stop = $derived.by(() => {
    if (this.active !== null && this.options.includes(this.active)) {
      return this.active;
    }
    return (
      this.options.find((option) => this.value.includes(option)) ??
      this.options[0] ??
      null
    );
  });

  constructor(props: OptionGroupProps) {
    this.#props = props;
  }

  chosen(option: string): boolean {
    return this.value.includes(option);
  }

  /**
   * A pick: one choice takes the option, and pressing the chosen one keeps
   * it (it never toggles off); several toggle the option in or out.
   */
  pick(option: string): void {
    if (this.disabled || this.readonly) {
      return;
    }
    if (!this.multiple) {
      if (!this.chosen(option)) {
        this.#props.setValue([option]);
      }
      return;
    }
    this.#props.setValue(
      this.chosen(option)
        ? this.value.filter((v) => v !== option)
        : [...this.value, option]
    );
  }

  /** An option drawn: it joins the group's order; the returned function takes it out. */
  register(option: string): () => void {
    const drawn = { value: option };
    this.#drawn.add(drawn);
    return () => {
      this.#drawn.delete(drawn);
    };
  }
}

const KEY = Symbol("option-group");

export function setOptionGroup(props: OptionGroupProps): OptionGroupState {
  return setContext(KEY, new OptionGroupState(props));
}

export function useOptionGroup(): OptionGroupState {
  const group = getContext<OptionGroupState | undefined>(KEY);
  if (!group) {
    throw new Error("an OptionGroup.Item stands outside an OptionGroup.Root");
  }
  return group;
}
