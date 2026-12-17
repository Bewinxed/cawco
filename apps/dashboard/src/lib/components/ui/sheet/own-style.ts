/**
 * Writes a style string on `node` property by property, and takes away what
 * the last one had and this one does not: the rest of what the node wears
 * inline stays. bits-ui hands a dialog's `style` over whole, and it changes
 * as a dialog opens or closes inside it (`--bits-dialog-nested-count`):
 * written as the attribute, it wiped the transform a sheet is drawn by
 * (motion/drag), and the sheet jumped under the finger or off its stop.
 */
export function ownStyle(node: HTMLElement): (css: string) => void {
  const scratch = document.createElement("i").style;
  let had: string[] = [];
  return (css) => {
    scratch.cssText = css;
    const has = [...scratch];
    for (const name of had) {
      if (!has.includes(name)) {
        node.style.removeProperty(name);
      }
    }
    for (const name of has) {
      node.style.setProperty(
        name,
        scratch.getPropertyValue(name),
        scratch.getPropertyPriority(name)
      );
    }
    had = has;
  };
}
