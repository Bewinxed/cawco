/** Inputs that raise no keyboard. */
const KEYLESS =
  /^(button|checkbox|color|file|hidden|image|radio|range|reset|submit)$/u;

/** A field a tap brings the software keyboard up for. */
export const raisesKeyboard = (node: Element | null): boolean =>
  node instanceof HTMLElement &&
  (node.isContentEditable ||
    node instanceof HTMLTextAreaElement ||
    (node instanceof HTMLInputElement && !KEYLESS.test(node.type))) &&
  node.inputMode !== "none" &&
  !(
    (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement) &&
    (node.readOnly || node.disabled)
  );
